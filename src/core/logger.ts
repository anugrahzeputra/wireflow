import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getGlobalWfPaths } from './paths.js';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface LoggerOptions {
  homeDir?: string;
  verbose?: boolean;
  maxBytes?: number;
}

export interface Logger {
  logFile: string;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

const DEFAULT_MAX_BYTES = 1024 * 1024; // 1 MB

function rotateIfNeeded(logFile: string, maxBytes: number): void {
  if (!fs.existsSync(logFile)) return;
  const { size } = fs.statSync(logFile);
  if (size < maxBytes) return;

  const backup = `${logFile}.1`;
  fs.renameSync(logFile, backup);
}

/**
 * Creates a lightweight file-backed logger writing to `~/.wf/logs/wireflow.log`.
 * Logging failures are swallowed so diagnostics never crash the CLI or server.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const { rootDir } = getGlobalWfPaths(options.homeDir ?? os.homedir());
  const logDir = path.join(rootDir, 'logs');
  const logFile = path.join(logDir, 'wireflow.log');
  const verbose = options.verbose ?? false;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

  const write = (level: LogLevel, message: string): void => {
    const line = `[${new Date().toISOString()}] [${level}] ${message}`;

    if (verbose) {
      if (level === 'ERROR') {
        console.error(line);
      } else {
        console.log(line);
      }
    }

    try {
      fs.mkdirSync(logDir, { recursive: true });
      rotateIfNeeded(logFile, maxBytes);
      fs.appendFileSync(logFile, `${line}\n`, 'utf8');
    } catch {
      // Never crash the app due to log-write failure.
    }
  };

  return {
    logFile,
    info: (message) => write('INFO', message),
    warn: (message) => write('WARN', message),
    error: (message) => write('ERROR', message),
  };
}
