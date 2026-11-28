import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export function createLogger(options: {
  level?: LogLevel;
  toFile?: boolean;
  logDir?: string;
}): Logger {
  const minLevel = options.level ?? 'info';
  const toFile = options.toFile ?? false;
  const logDir = options.logDir ?? './logs';

  if (toFile && !fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  function write(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[minLevel]) return;

    const timestamp = new Date().toISOString();
    const entry = {
      timestamp,
      level,
      message,
      ...(meta ? { meta } : {}),
    };
    const line = JSON.stringify(entry);

    if (level === 'error') {
      console.error(`[${timestamp}] [ERROR] ${message}`, meta ?? '');
    } else if (level === 'warn') {
      console.warn(`[${timestamp}] [WARN] ${message}`, meta ?? '');
    } else {
      console.log(`[${timestamp}] [${level.toUpperCase()}] ${message}`, meta ?? '');
    }

    if (toFile) {
      const dateStr = timestamp.slice(0, 10);
      const filePath = path.join(logDir, `serial-service-${dateStr}.log`);
      fs.appendFile(filePath, line + '\n', () => {
        // Evitar bucle recursivo si falla la escritura en disco
      });
    }
  }

  return {
    debug: (msg, meta) => write('debug', msg, meta),
    info: (msg, meta) => write('info', msg, meta),
    warn: (msg, meta) => write('warn', msg, meta),
    error: (msg, meta) => write('error', msg, meta),
  };
}
