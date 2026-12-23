import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import type { LogLevel } from "./logger";
import { DEFAULT_DEVICE_PROFILE, loadActiveProfile } from "./profiles";
import type { DeviceProfile } from "./engine/validateProfile";
import { canonicalTorqueUnit, SUPPORTED_TORQUE_UNITS } from "./units";

export { canonicalTorqueUnit, SUPPORTED_TORQUE_UNITS };

export type SerialParity = "none" | "even" | "odd" | "mark" | "space";
export type SerialFlowControl = "none" | "rtscts" | "xonxoff";

export interface FrameMetrologyProfileConfig {
  scaleFactor: number;
  scaleFactorValidationId: string;
  scaleFactorProvisional: boolean;
}

export interface ServiceConfig {
  activeProfile: DeviceProfile;
  profileHash: string;
  serial: {
    port: string;
    baudRate: number;
    dataBits: 5 | 6 | 7 | 8;
    parity: SerialParity;
    stopBits: 1 | 1.5 | 2;
    flowControl: SerialFlowControl;
    terminatorByte: number;
  };
  metrology: {
    scaleFactor: number;
    scaleFactorValidationId: string;
    scaleFactorProvisional: boolean;
    frameProfiles: Record<string, FrameMetrologyProfileConfig>;
    unit: string;
    deviceId: string;
  };
  ws: {
    host: "127.0.0.1"; // D2: Exclusivamente loopback
    port: number;
    allowedOrigins: string[];
    authToken: string;
  };
  simulation: {
    enabled: boolean;
    capturePath: string;
    intervalMs: number;
  };
  logging: {
    level: LogLevel;
    toFile: boolean;
    dir: string;
  };
}

function parsePositiveNumber(
  raw: string | undefined,
  fallback: number,
  name: string,
): number {
  const val = raw !== undefined && raw.trim() !== "" ? Number(raw) : fallback;
  if (!Number.isFinite(val) || val <= 0) {
    throw new Error(
      `Configuración inválida para ${name}: "${raw}". Debe ser un número positivo finito.`,
    );
  }
  return val;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === "") return fallback;
  return raw.trim().toLowerCase() === "true";
}

export function loadConfig(
  envOverrides?: Record<string, string | undefined>,
  cliArgs: string[] = process.argv.slice(2),
): ServiceConfig {
  dotenv.config({ path: path.resolve(process.cwd(), ".env") });

  const env = { ...process.env, ...envOverrides };

  // Perfil activo: se carga y valida por completo antes de abrir cualquier puerto.
  const profileSelector =
    (env.DEVICE_PROFILE ?? DEFAULT_DEVICE_PROFILE).trim() ||
    DEFAULT_DEVICE_PROFILE;
  const loadedProfile = loadActiveProfile(profileSelector);
  const profile = loadedProfile.profile;

  const port = (env.SERIAL_PORT ?? "COM3").trim();
  if (!port) {
    throw new Error("SERIAL_PORT no puede estar vacío.");
  }

  const baudRate = parsePositiveNumber(
    env.SERIAL_BAUD_RATE,
    profile.serial.baud_rate,
    "SERIAL_BAUD_RATE",
  );

  const dataBitsRaw = Number(env.SERIAL_DATA_BITS ?? profile.serial.data_bits);
  if (![5, 6, 7, 8].includes(dataBitsRaw)) {
    throw new Error(
      `SERIAL_DATA_BITS inválido: "${env.SERIAL_DATA_BITS}". Valores permitidos: 5, 6, 7, 8.`,
    );
  }

  const parity = (
    env.SERIAL_PARITY ?? profile.serial.parity
  ).toLowerCase() as SerialParity;
  if (!["none", "even", "odd", "mark", "space"].includes(parity)) {
    throw new Error(`SERIAL_PARITY inválido: "${env.SERIAL_PARITY}".`);
  }

  const stopBitsRaw = Number(env.SERIAL_STOP_BITS ?? profile.serial.stop_bits);
  if (![1, 1.5, 2].includes(stopBitsRaw)) {
    throw new Error(
      `SERIAL_STOP_BITS inválido: "${env.SERIAL_STOP_BITS}". Valores permitidos: 1, 1.5, 2.`,
    );
  }

  const flowControl = (
    env.SERIAL_FLOW_CONTROL ?? profile.serial.flow_control
  ).toLowerCase() as SerialFlowControl;
  if (!["none", "rtscts", "xonxoff"].includes(flowControl)) {
    throw new Error(
      `SERIAL_FLOW_CONTROL inválido: "${env.SERIAL_FLOW_CONTROL}".`,
    );
  }

  const terminatorHex = (
    env.SERIAL_TERMINATOR_HEX ?? profile.serial.terminator_hex
  ).trim();
  const terminatorByte = parseInt(terminatorHex, 16);
  if (
    !Number.isInteger(terminatorByte) ||
    terminatorByte < 0 ||
    terminatorByte > 255
  ) {
    throw new Error(
      `SERIAL_TERMINATOR_HEX inválido: "${terminatorHex}". Debe ser un byte hexadecimal (ej. 0D).`,
    );
  }
  if (terminatorByte === 0x02) {
    throw new Error(
      "SERIAL_TERMINATOR_HEX no puede ser 0x02: colisiona con el byte de inicio de trama.",
    );
  }

  // El perfil activo aporta los valores metrológicos por defecto. Los env
  // SCALE_FACTOR* / MEASUREMENT_UNIT / DEVICE_ID siguen admitiéndose como
  // override operativo del perfil para no romper despliegues Windows existentes.
  if (env.SCALE_FACTOR !== undefined && env.SCALE_FACTOR.trim() === "") {
    throw new Error(
      "SCALE_FACTOR es obligatorio. Declare el coeficiente validado en el archivo .env.",
    );
  }
  const scaleFactor = parsePositiveNumber(
    env.SCALE_FACTOR,
    profile.metrology.default.scale_factor,
    "SCALE_FACTOR",
  );
  const unitRaw = env.MEASUREMENT_UNIT ?? profile.metrology.unit;
  const unit = canonicalTorqueUnit(unitRaw);
  if (!unit) {
    throw new Error(
      `MEASUREMENT_UNIT no soportado: "${unitRaw}". Unidades permitidas: ${SUPPORTED_TORQUE_UNITS.join(", ")}.`,
    );
  }
  const deviceId =
    (env.DEVICE_ID ?? profile.device_id).trim() || profile.device_id;

  // El factor de escala es una constante metrológica: debe estar asociada a un
  // acta documentada (docs/scale-factor-validation.md). Sin ese identificador el
  // servicio no emite lecturas.
  const scaleFactorValidationId =
    env.SCALE_FACTOR_VALIDATION_ID !== undefined
      ? env.SCALE_FACTOR_VALIDATION_ID.trim()
      : profile.metrology.default.scale_factor_validation_id;
  if (scaleFactorValidationId.length < 6) {
    throw new Error(
      "SCALE_FACTOR_VALIDATION_ID es obligatorio (mínimo 6 caracteres) e identifica la validación documentada del factor de escala.",
    );
  }
  const scaleFactorProvisional =
    (env.SCALE_FACTOR_PROVISIONAL !== undefined
      ? parseBoolean(
          env.SCALE_FACTOR_PROVISIONAL,
          profile.metrology.default.scale_factor_provisional,
        )
      : profile.metrology.default.scale_factor_provisional) ||
    /^provisional/i.test(scaleFactorValidationId);

  const wsPort = parsePositiveNumber(env.WS_PORT, 8765, "WS_PORT");
  const allowedOriginsRaw =
    env.ALLOWED_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000";
  const allowedOrigins = allowedOriginsRaw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowedOrigins.length === 0) {
    throw new Error(
      "ALLOWED_ORIGINS debe contener al menos un origen permitido (ej. http://localhost:3000).",
    );
  }

  const authToken = (env.WS_AUTH_TOKEN ?? "").trim();
  if (authToken.length < 16) {
    throw new Error(
      "WS_AUTH_TOKEN es obligatorio y debe tener al menos 16 caracteres. Configúrelo en el archivo .env.",
    );
  }

  const simFlag = cliArgs.includes("--simulate");
  const simulationEnabled = simFlag || parseBoolean(env.SIMULATION_MODE, false);

  // El fixture vive dentro del paquete: __dirname es `src/` con tsx y `dist/`
  // compilado, así que `../fixtures` resuelve igual en ambos casos.
  const defaultCapturePath = path.resolve(
    __dirname,
    "..",
    profile.simulation?.fixture ?? "fixtures/captura_serial_01.bin",
  );
  const capturePath = path.resolve(
    process.cwd(),
    env.SIMULATION_CAPTURE_PATH ?? defaultCapturePath,
  );
  if (!fs.existsSync(capturePath)) {
    throw new Error(
      `Archivo de captura de simulación no encontrado: ${capturePath}. Ajuste SIMULATION_CAPTURE_PATH (ruta absoluta o relativa al directorio de trabajo).`,
    );
  }
  const intervalMs = parsePositiveNumber(
    env.SIMULATION_INTERVAL_MS,
    3000,
    "SIMULATION_INTERVAL_MS",
  );

  const logLevel = (env.LOG_LEVEL ?? "info").toLowerCase() as LogLevel;

  // Los perfiles por prefijo provienen exclusivamente del catálogo versionado;
  // los env SCALE_FACTOR* solo afectan al fallback global y al estado del WS.
  const frameProfiles: Record<string, FrameMetrologyProfileConfig> = {};
  for (const [prefixHex, entry] of Object.entries(
    profile.metrology.frame_profiles,
  )) {
    frameProfiles[prefixHex] = {
      scaleFactor: entry.scale_factor,
      scaleFactorValidationId: entry.scale_factor_validation_id,
      scaleFactorProvisional:
        entry.scale_factor_provisional ||
        /^provisional/i.test(entry.scale_factor_validation_id),
    };
  }

  return {
    activeProfile: profile,
    profileHash: loadedProfile.hash,
    serial: {
      port,
      baudRate,
      dataBits: dataBitsRaw as 5 | 6 | 7 | 8,
      parity,
      stopBits: stopBitsRaw as 1 | 1.5 | 2,
      flowControl,
      terminatorByte,
    },
    metrology: {
      scaleFactor,
      scaleFactorValidationId,
      scaleFactorProvisional,
      frameProfiles,
      unit,
      deviceId,
    },
    ws: {
      host: "127.0.0.1",
      port: wsPort,
      allowedOrigins,
      authToken,
    },
    simulation: {
      enabled: simulationEnabled,
      capturePath,
      intervalMs,
    },
    logging: {
      level: ["debug", "info", "warn", "error"].includes(logLevel)
        ? logLevel
        : "info",
      toFile: parseBoolean(env.LOG_TO_FILE, true),
      dir: env.LOG_DIR ?? "./logs",
    },
  };
}
