import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import type { LogLevel } from './logger';

export type SerialParity = 'none' | 'even' | 'odd' | 'mark' | 'space';
export type SerialFlowControl = 'none' | 'rtscts' | 'xonxoff';

/** Unidades de torque admitidas. Espejo de `src/lib/torqueUnits.ts` del frontend. */
export const SUPPORTED_TORQUE_UNITS = [
  'N·m',
  'kN·m',
  'kgf·cm',
  'lbf·ft',
  'lbf·in',
] as const;

export interface FrameMetrologyProfileConfig {
  scaleFactor: number;
  scaleFactorValidationId: string;
  scaleFactorProvisional: boolean;
}

/** Acepta variantes de escritura y devuelve la etiqueta canónica del catálogo. */
export function canonicalTorqueUnit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/[\s.·⋅×]/g, '');
  switch (key) {
    case 'nm':
      return 'N·m';
    case 'knm':
      return 'kN·m';
    case 'kgfcm':
    case 'kgcm':
      return 'kgf·cm';
    case 'lbfft':
      return 'lbf·ft';
    case 'lbfin':
      return 'lbf·in';
    default:
      return null;
  }
}

export interface ServiceConfig {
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
    host: '127.0.0.1'; // D2: Exclusivamente loopback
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

function parsePositiveNumber(raw: string | undefined, fallback: number, name: string): number {
  const val = raw !== undefined && raw.trim() !== '' ? Number(raw) : fallback;
  if (!Number.isFinite(val) || val <= 0) {
    throw new Error(`Configuración inválida para ${name}: "${raw}". Debe ser un número positivo finito.`);
  }
  return val;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  return raw.trim().toLowerCase() === 'true';
}

export function loadConfig(
  envOverrides?: Record<string, string | undefined>,
  cliArgs: string[] = process.argv.slice(2)
): ServiceConfig {
  dotenv.config({ path: path.resolve(process.cwd(), '.env') });

  const env = { ...process.env, ...envOverrides };

  const port = (env.SERIAL_PORT ?? 'COM3').trim();
  if (!port) {
    throw new Error('SERIAL_PORT no puede estar vacío.');
  }

  const baudRate = parsePositiveNumber(env.SERIAL_BAUD_RATE, 9600, 'SERIAL_BAUD_RATE');

  const dataBitsRaw = Number(env.SERIAL_DATA_BITS ?? '8');
  if (![5, 6, 7, 8].includes(dataBitsRaw)) {
    throw new Error(`SERIAL_DATA_BITS inválido: "${env.SERIAL_DATA_BITS}". Valores permitidos: 5, 6, 7, 8.`);
  }

  const parity = (env.SERIAL_PARITY ?? 'none').toLowerCase() as SerialParity;
  if (!['none', 'even', 'odd', 'mark', 'space'].includes(parity)) {
    throw new Error(`SERIAL_PARITY inválido: "${env.SERIAL_PARITY}".`);
  }

  const stopBitsRaw = Number(env.SERIAL_STOP_BITS ?? '1');
  if (![1, 1.5, 2].includes(stopBitsRaw)) {
    throw new Error(`SERIAL_STOP_BITS inválido: "${env.SERIAL_STOP_BITS}". Valores permitidos: 1, 1.5, 2.`);
  }

  const flowControl = (env.SERIAL_FLOW_CONTROL ?? 'none').toLowerCase() as SerialFlowControl;
  if (!['none', 'rtscts', 'xonxoff'].includes(flowControl)) {
    throw new Error(`SERIAL_FLOW_CONTROL inválido: "${env.SERIAL_FLOW_CONTROL}".`);
  }

  const terminatorHex = (env.SERIAL_TERMINATOR_HEX ?? '0D').trim();
  const terminatorByte = parseInt(terminatorHex, 16);
  if (!Number.isInteger(terminatorByte) || terminatorByte < 0 || terminatorByte > 255) {
    throw new Error(`SERIAL_TERMINATOR_HEX inválido: "${terminatorHex}". Debe ser un byte hexadecimal (ej. 0D).`);
  }
  if (terminatorByte === 0x02) {
    throw new Error('SERIAL_TERMINATOR_HEX no puede ser 0x02: colisiona con el byte de inicio de trama.');
  }

  // El coeficiente nunca se asume por defecto: debe declararse explícitamente
  // y estar asociado a una validación documentada (ver más abajo).
  if (env.SCALE_FACTOR === undefined || env.SCALE_FACTOR.trim() === '') {
    throw new Error('SCALE_FACTOR es obligatorio. Declare el coeficiente validado en el archivo .env.');
  }
  const scaleFactor = parsePositiveNumber(env.SCALE_FACTOR, 0.1, 'SCALE_FACTOR');
  const unitRaw = env.MEASUREMENT_UNIT ?? 'N·m';
  const unit = canonicalTorqueUnit(unitRaw);
  if (!unit) {
    throw new Error(
      `MEASUREMENT_UNIT no soportado: "${unitRaw}". Unidades permitidas: ${SUPPORTED_TORQUE_UNITS.join(', ')}.`
    );
  }
  const deviceId = (env.DEVICE_ID ?? 'torque_comparator').trim() || 'torque_comparator';

  // El factor de escala es una constante metrológica: debe estar asociada a un
  // acta documentada (docs/scale-factor-validation.md). Sin ese identificador el
  // servicio no emite lecturas.
  const scaleFactorValidationId = (env.SCALE_FACTOR_VALIDATION_ID ?? '').trim();
  if (scaleFactorValidationId.length < 6) {
    throw new Error(
      'SCALE_FACTOR_VALIDATION_ID es obligatorio (mínimo 6 caracteres) e identifica la validación documentada del factor de escala.'
    );
  }
  const scaleFactorProvisional =
    parseBoolean(env.SCALE_FACTOR_PROVISIONAL, true) ||
    /^provisional/i.test(scaleFactorValidationId);

  const wsPort = parsePositiveNumber(env.WS_PORT, 8765, 'WS_PORT');
  const allowedOriginsRaw = env.ALLOWED_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000';
  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowedOrigins.length === 0) {
    throw new Error('ALLOWED_ORIGINS debe contener al menos un origen permitido (ej. http://localhost:3000).');
  }

  const authToken = (env.WS_AUTH_TOKEN ?? '').trim();
  if (authToken.length < 16) {
    throw new Error(
      'WS_AUTH_TOKEN es obligatorio y debe tener al menos 16 caracteres. Configúrelo en el archivo .env.'
    );
  }

  const simFlag = cliArgs.includes('--simulate');
  const simulationEnabled = simFlag || parseBoolean(env.SIMULATION_MODE, false);

  // El fixture vive dentro del paquete: __dirname es `src/` con tsx y `dist/`
  // compilado, así que `../fixtures` resuelve igual en ambos casos.
  const defaultCapturePath = path.resolve(__dirname, '..', 'fixtures', 'captura_serial_01.bin');
  const capturePath = path.resolve(process.cwd(), env.SIMULATION_CAPTURE_PATH ?? defaultCapturePath);
  if (!fs.existsSync(capturePath)) {
    throw new Error(
      `Archivo de captura de simulación no encontrado: ${capturePath}. Ajuste SIMULATION_CAPTURE_PATH (ruta absoluta o relativa al directorio de trabajo).`
    );
  }
  const intervalMs = parsePositiveNumber(env.SIMULATION_INTERVAL_MS, 3000, 'SIMULATION_INTERVAL_MS');

  const logLevel = ((env.LOG_LEVEL ?? 'info').toLowerCase()) as LogLevel;

  // El factor global aplica al prefijo histórico (02 91 42 20).
  // - 02 92 D0: observado en equipo real (rango 300 N·m, raw 28540 => 285.40 N·m, factor 0.01).
  // - 02 91 C2 20: observado en equipo real (rango 3000 N·m, raw 3231 => 323.1 N·m, factor 0.1).
  // Se marcan provisionales hasta documentar un acta específica para cada modo/rango.
  const frameProfiles: Record<string, FrameMetrologyProfileConfig> = {
    '02914220': {
      scaleFactor,
      scaleFactorValidationId,
      scaleFactorProvisional,
    },
    '0291c220': {
      scaleFactor: 0.1,
      scaleFactorValidationId: 'PROVISIONAL-COM5-0291C220-2026-12-11',
      scaleFactorProvisional: true,
    },
    '0292d0': {
      scaleFactor: 0.01,
      scaleFactorValidationId: 'PROVISIONAL-COM3-0292D0-2026-12-08',
      scaleFactorProvisional: true,
    },
    '029250': {
      scaleFactor: 0.01,
      scaleFactorValidationId: 'PROVISIONAL-COM5-029250-2026-12-14',
      scaleFactorProvisional: true,
    },
  };

  return {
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
      host: '127.0.0.1',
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
      level: ['debug', 'info', 'warn', 'error'].includes(logLevel) ? logLevel : 'info',
      toFile: parseBoolean(env.LOG_TO_FILE, true),
      dir: env.LOG_DIR ?? './logs',
    },
  };
}
