import dotenv from 'dotenv';
import path from 'node:path';
import type { LogLevel } from './logger';

export type SerialParity = 'none' | 'even' | 'odd' | 'mark' | 'space';
export type SerialFlowControl = 'none' | 'rtscts' | 'xonxoff';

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

export function loadConfig(envOverrides?: Record<string, string | undefined>, cliArgs: string[] = process.argv.slice(2)): ServiceConfig {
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

  const scaleFactor = parsePositiveNumber(env.SCALE_FACTOR, 0.1, 'SCALE_FACTOR');
  const unit = (env.MEASUREMENT_UNIT ?? 'N·m').trim() || 'N·m';
  const deviceId = (env.DEVICE_ID ?? 'torque_comparator').trim() || 'torque_comparator';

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
  const simulationEnabled = simFlag || (env.SIMULATION_MODE ?? 'false').toLowerCase() === 'true';
  const capturePath = path.resolve(process.cwd(), env.SIMULATION_CAPTURE_PATH ?? '../Documents/captura_serial_01.bin');
  const intervalMs = parsePositiveNumber(env.SIMULATION_INTERVAL_MS, 3000, 'SIMULATION_INTERVAL_MS');

  const logLevel = ((env.LOG_LEVEL ?? 'info').toLowerCase()) as LogLevel;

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
      toFile: (env.LOG_TO_FILE ?? 'true').toLowerCase() === 'true',
      dir: env.LOG_DIR ?? './logs',
    },
  };
}
