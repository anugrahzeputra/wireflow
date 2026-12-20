import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '../src/core/logger.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('wireflow logger', () => {
  it('writes INFO and ERROR lines to ~/.wf/logs/wireflow.log', () => {
    const home = makeTempDir('wf-log-home-');
    const logger = createLogger({ homeDir: home });

    logger.info('Server started');
    logger.error('Something failed');

    expect(fs.existsSync(logger.logFile)).toBe(true);
    const content = fs.readFileSync(logger.logFile, 'utf8');
    expect(content).toContain('[INFO] Server started');
    expect(content).toContain('[ERROR] Something failed');
  });

  it('rotates wireflow.log to wireflow.log.1 when maxBytes is exceeded', () => {
    const home = makeTempDir('wf-log-rot-');
    const logger = createLogger({ homeDir: home, maxBytes: 80 });

    logger.info('First log entry that pushes size over eighty bytes total');
    logger.info('Second log entry triggers rotation');

    const backup = `${logger.logFile}.1`;
    expect(fs.existsSync(backup)).toBe(true);
    expect(fs.readFileSync(backup, 'utf8')).toContain('First log entry');
    expect(fs.readFileSync(logger.logFile, 'utf8')).toContain('Second log entry');
  });
});
