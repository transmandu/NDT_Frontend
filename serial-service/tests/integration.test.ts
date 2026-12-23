import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import { loadConfig } from "../src/config";
import { createLogger } from "../src/logger";
import { LocalWsServer } from "../src/ws-server";
import { createFrameCodec } from "../src/engine/codec";
import { FrameStream } from "../src/engine/frameStream";
import { normalizeMeasurement } from "../src/engine/normalizeMeasurement";
import { SerialCaptureSimulator } from "../src/simulator";

const CAPTURE_PATH = path.resolve(
  __dirname,
  "../fixtures/captura_serial_01.bin",
);

describe("Integración WebSocket + Seguridad + Simulador", () => {
  let wsServer: LocalWsServer | null = null;
  let simulator: SerialCaptureSimulator | null = null;

  afterEach(async () => {
    simulator?.stop();
    simulator = null;
    if (wsServer) {
      await wsServer.stop();
      wsServer = null;
    }
  });

  function createTestConfig() {
    return loadConfig(
      {
        DEVICE_PROFILE: "torque_comparator@1",
        SERIAL_PORT: "COM3",
        WS_PORT: "18765",
        ALLOWED_ORIGINS: "http://localhost:3000",
        WS_AUTH_TOKEN: "test-token-seguro-123456",
        SCALE_FACTOR: "0.1",
        SCALE_FACTOR_VALIDATION_ID: "VALID-TEST-2026-11-29",
        SCALE_FACTOR_PROVISIONAL: "false",
        SIMULATION_MODE: "true",
        SIMULATION_CAPTURE_PATH: CAPTURE_PATH,
        LOG_TO_FILE: "false",
        LOG_LEVEL: "error",
      },
      [],
    );
  }

  it("rechaza conexiones con Origin no autorizado (403)", async () => {
    const config = createTestConfig();
    const logger = createLogger({ level: "error", toFile: false });
    wsServer = new LocalWsServer(config, logger);
    const port = await wsServer.start();

    await expect(
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(
          `ws://127.0.0.1:${port}?token=${config.ws.authToken}`,
          {
            origin: "https://malicious-site.example",
          },
        );
        ws.on("open", () => {
          ws.close();
          resolve();
        });
        ws.on("unexpected-response", (_req, res) => {
          reject(new Error(`HTTP_${res.statusCode}`));
        });
        ws.on("error", reject);
      }),
    ).rejects.toThrow("HTTP_403");
  });

  it("rechaza conexiones sin token o con token inválido (401)", async () => {
    const config = createTestConfig();
    const logger = createLogger({ level: "error", toFile: false });
    wsServer = new LocalWsServer(config, logger);
    const port = await wsServer.start();

    await expect(
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(
          `ws://127.0.0.1:${port}?token=token-incorrecto`,
          {
            origin: "http://localhost:3000",
          },
        );
        ws.on("open", () => {
          ws.close();
          resolve();
        });
        ws.on("unexpected-response", (_req, res) => {
          reject(new Error(`HTTP_${res.statusCode}`));
        });
        ws.on("error", reject);
      }),
    ).rejects.toThrow("HTTP_401");
  });

  it("transmite las 3 lecturas reales del simulador al cliente WebSocket autorizado", async () => {
    const config = createTestConfig();
    const logger = createLogger({ level: "error", toFile: false });
    const frameStream = new FrameStream(createFrameCodec(config.activeProfile));

    wsServer = new LocalWsServer(config, logger, {
      onTriggerSimulation: () => simulator?.triggerNext(),
    });
    const port = await wsServer.start();

    simulator = new SerialCaptureSimulator(
      CAPTURE_PATH,
      100,
      config.serial.terminatorByte,
      logger,
      {
        onData: (chunk) => {
          const { frames } = frameStream.push(chunk);
          for (const frame of frames) {
            const normalized = normalizeMeasurement(
              frame,
              config.activeProfile,
              {
                unit: config.metrology.unit,
                deviceId: config.metrology.deviceId,
                defaultProfile: {
                  scale_factor: config.metrology.scaleFactor,
                  scale_factor_validation_id:
                    config.metrology.scaleFactorValidationId,
                  scale_factor_provisional:
                    config.metrology.scaleFactorProvisional,
                },
                source: "simulator",
              },
            );
            wsServer?.broadcastMeasurement(normalized);
          }
        },
        onStatusChange: (connected, lastError) => {
          wsServer?.updateStatus({
            device_connected: connected,
            last_error: lastError,
          });
        },
      },
    );
    simulator.start(false);

    const receivedValues: number[] = [];
    const receivedMeasurements: any[] = [];
    let statusPayload: any = null;
    let deviceConnectedSeen = false;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(
        `ws://127.0.0.1:${port}?token=${config.ws.authToken}`,
        {
          origin: "http://localhost:3000",
        },
      );

      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString("utf8"));
        if (msg.type === "status.update") {
          statusPayload = msg.payload;
          if (msg.payload.device_connected) {
            deviceConnectedSeen = true;
            // Disparar las 3 tramas de la captura
            ws.send(JSON.stringify({ type: "simulation.trigger" }));
            setTimeout(
              () => ws.send(JSON.stringify({ type: "simulation.trigger" })),
              160,
            );
            setTimeout(
              () => ws.send(JSON.stringify({ type: "simulation.trigger" })),
              320,
            );
          }
        } else if (msg.type === "measurement.received") {
          receivedMeasurements.push(msg.payload);
          receivedValues.push(msg.payload.measured_value);
          if (receivedValues.length === 3) {
            ws.close();
            resolve();
          }
        }
      });

      ws.on("error", reject);
      setTimeout(() => reject(new Error("Timeout esperando mediciones")), 3000);
    });

    expect(deviceConnectedSeen).toBe(true);
    expect(receivedValues).toEqual([259, 260.9, 265.2]);
    expect(statusPayload).toMatchObject({
      device_id: "torque_comparator",
      profile_id: "torque_comparator",
      profile_version: 1,
      profile_hash: config.profileHash,
      profile_provisional: true,
      registered_frames: 4,
    });
    for (const measurement of receivedMeasurements) {
      expect(measurement).toMatchObject({
        schema_version: 1,
        device_id: "torque_comparator",
        profile_id: "torque_comparator",
        profile_version: 1,
        codec_id: "delimited_ascii",
      });
    }
  });
});
