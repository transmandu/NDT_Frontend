import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config";
import { createLogger } from "./logger";
import { createFrameCodec } from "./engine/codec";
import { FrameStream } from "./engine/frameStream";
import { normalizeMeasurement } from "./engine/normalizeMeasurement";
import { LocalWsServer } from "./ws-server";
import { SerialPortManager } from "./serial";
import { SerialCaptureSimulator } from "./simulator";

const SELECTED_PORT_FILE = path.resolve(process.cwd(), ".selected-port");

function readSavedPort(): string | null {
  try {
    const raw = fs.readFileSync(SELECTED_PORT_FILE, "utf8").trim();
    return raw || null;
  } catch {
    return null;
  }
}

function saveSelectedPort(port: string): void {
  try {
    fs.writeFileSync(SELECTED_PORT_FILE, `${port}\n`, "utf8");
  } catch {
    // No bloquear el cambio de puerto si el filesystem es de solo lectura
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const savedPort = readSavedPort();
  if (savedPort) {
    config.serial.port = savedPort;
  }
  const logger = createLogger({
    level: config.logging.level,
    toFile: config.logging.toFile,
    logDir: config.logging.dir,
  });

  logger.info("Iniciando NDT Serial Service para Orinoco Quality & Control", {
    profile: `${config.activeProfile.profile_id}@${config.activeProfile.profile_version}`,
    profileHash: config.profileHash.slice(0, 12),
    port: config.serial.port,
    baudRate: config.serial.baudRate,
    scaleFactor: config.metrology.scaleFactor,
    scaleFactorValidationId: config.metrology.scaleFactorValidationId,
    unit: config.metrology.unit,
    wsEndpoint: `ws://${config.ws.host}:${config.ws.port}`,
    simulationMode: config.simulation.enabled,
  });

  if (config.metrology.scaleFactorProvisional) {
    logger.warn(
      `AVISO METROLÓGICO: factor ${config.metrology.scaleFactor} marcado como PROVISIONAL (${config.metrology.scaleFactorValidationId}). El frontend exigirá confirmación del operador antes de registrar lecturas.`,
    );
  }
  for (const [prefixHex, entry] of Object.entries(
    config.activeProfile.metrology.frame_profiles,
  )) {
    if (
      entry.scale_factor_provisional ||
      /^provisional/i.test(entry.scale_factor_validation_id)
    ) {
      logger.warn("Perfil de trama con factor provisional", {
        profile: `${config.activeProfile.profile_id}@${config.activeProfile.profile_version}`,
        prefixHex,
        scaleFactor: entry.scale_factor,
        scaleFactorValidationId: entry.scale_factor_validation_id,
      });
    }
  }

  const frameStream = new FrameStream(createFrameCodec(config.activeProfile));

  let simulator: SerialCaptureSimulator | null = null;
  let serialManager: SerialPortManager | null = null;

  const wsServer = new LocalWsServer(config, logger, {
    onTriggerSimulation: () => {
      simulator?.triggerNext();
    },
    onListPorts: () => SerialPortManager.listPorts(),
    onSelectPort: (port) => {
      saveSelectedPort(port);
      wsServer.updateStatus({ port, last_error: null });
      if (serialManager) {
        serialManager.setPort(port);
      }
      void SerialPortManager.listPorts()
        .then((ports) => {
          // Re-broadcast status so all connected clients see the new port
          wsServer.updateStatus({ port });
          void ports;
        })
        .catch(() => {});
    },
  });

  const handleIncomingChunk = (
    chunk: Buffer,
    source: "serial_port" | "simulator",
  ): void => {
    logger.debug("Chunk serial recibido", {
      bytes: chunk.length,
      hex: chunk.toString("hex"),
      source,
    });
    const { frames, invalidFrames } = frameStream.push(chunk);

    for (const invalid of invalidFrames) {
      logger.warn("Trama serial inválida o residual descartada", {
        reason: invalid.reason,
        rawHex: invalid.rawHex,
      });
      wsServer.broadcastError(
        "INVALID_FRAME",
        `Trama descartada (${invalid.reason})`,
        invalid.rawHex,
      );
    }

    if (invalidFrames.length > 0) {
      wsServer.updateStatus(frameStream.getStats());
    }

    for (const frame of frames) {
      const normalized = normalizeMeasurement(frame, config.activeProfile, {
        unit: config.metrology.unit,
        deviceId: config.metrology.deviceId,
        defaultProfile: {
          scale_factor: config.metrology.scaleFactor,
          scale_factor_validation_id: config.metrology.scaleFactorValidationId,
          scale_factor_provisional: config.metrology.scaleFactorProvisional,
        },
        source,
      });

      logger.info("Medición recibida y normalizada", {
        profileId: normalized.profile_id,
        profileVersion: normalized.profile_version,
        schemaVersion: normalized.schema_version,
        readingId: normalized.reading_id,
        prefixHex: normalized.frame_prefix_hex,
        rawValue: normalized.raw_value,
        measuredValue: normalized.measured_value,
        unit: normalized.unit,
        scaleFactor: normalized.scale_factor,
        scaleFactorValidationId: normalized.scale_factor_validation_id,
        provisional: normalized.scale_factor_provisional,
        source: normalized.source,
      });

      wsServer.broadcastMeasurement(normalized);
    }
  };

  await wsServer.start();

  if (config.simulation.enabled) {
    simulator = new SerialCaptureSimulator(
      config.simulation.capturePath,
      config.simulation.intervalMs,
      config.serial.terminatorByte,
      logger,
      {
        onData: (chunk) => handleIncomingChunk(chunk, "simulator"),
        onStatusChange: (connected, lastError) => {
          wsServer.updateStatus({
            device_connected: connected,
            last_error: lastError,
          });
        },
      },
    );
    simulator.start(false); // Emite bajo demanda desde botón de simulación o script de prueba
  } else {
    serialManager = new SerialPortManager(config.serial, logger, {
      onData: (chunk) => handleIncomingChunk(chunk, "serial_port"),
      onStatusChange: (connected, lastError) => {
        wsServer.updateStatus({
          device_connected: connected,
          last_error: lastError,
        });
        if (lastError) {
          wsServer.broadcastError("SERIAL_PORT_ERROR", lastError);
        }
      },
    });
    serialManager.start();
  }

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Señal ${signal} recibida. Cerrando servicio serial...`);
    simulator?.stop();
    await serialManager?.stop();
    await wsServer.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Error fatal al iniciar NDT Serial Service:", err);
  process.exit(1);
});
