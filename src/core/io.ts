import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parseWithContext } from './schemas.js';

/**
 * Writes text content atomically by writing to a sibling temp file first,
 * then renaming over the target path.
 */
export function writeFileAtomic(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });

  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.${process.pid}.${Date.now()}.tmp`,
  );

  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      fs.rmSync(tmpPath, { force: true });
    }
    throw err;
  }
}

/**
 * Writes a JSON value atomically with 2-space formatting and trailing newline.
 */
export function writeJsonAtomic(targetPath: string, data: unknown): void {
  writeFileAtomic(targetPath, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Reads a JSON file and validates it against a Zod schema with file-scoped errors.
 */
export function readJsonWithSchema<T>(
  targetPath: string,
  schema: z.ZodType<T>,
  fileLabel: string,
): T {
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Missing required file: ${fileLabel} (${targetPath})`);
  }

  const raw = fs.readFileSync(targetPath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Malformed JSON in ${fileLabel}: ${msg}`);
  }

  return parseWithContext(schema, parsed, fileLabel);
}
