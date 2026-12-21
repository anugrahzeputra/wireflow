import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  addComment,
  readBrainState,
  renderScreenWithBrand,
  updateComment,
  updateFlows,
} from '../core/brain.js';
import { getProjectWfPaths } from '../core/paths.js';
import { createLogger, Logger } from '../core/logger.js';
import { watchWfDir } from './watcher.js';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

const CreateCommentBodySchema = z.object({
  screen: z.string().min(1),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  body: z.string().min(1),
  selector: z.string().min(1).optional(),
});

const PatchCommentBodySchema = z.object({
  body: z.string().min(1).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
  status: z.enum(['open', 'resolved']).optional(),
});

export interface StartServerOptions {
  projectRoot: string;
  port?: number;
  uiHtmlPath?: string;
  verbose?: boolean;
  homeDir?: string;
  logger?: Logger;
}

export interface RunningServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

function defaultUiHtmlPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const moduleRelative = path.resolve(here, '..', 'ui', 'index.html');
  if (fs.existsSync(moduleRelative)) {
    return moduleRelative;
  }
  return path.resolve(path.dirname(process.execPath), 'ui', 'index.html');
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendError(res: http.ServerResponse, status: number, message: string): void {
  sendJson(res, status, { error: message });
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Malformed JSON request body'));
      }
    });

    req.on('error', reject);
  });
}

async function listenWithFallback(
  server: http.Server,
  startPort: number,
  maxAttempts = 20,
): Promise<number> {
  for (let i = 0; i < maxAttempts; i++) {
    const candidatePort = startPort === 0 ? 0 : startPort + i;
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(candidatePort, '127.0.0.1');
      });

      const addr = server.address();
      if (addr && typeof addr === 'object') {
        return addr.port;
      }
      return candidatePort;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' && startPort !== 0 && i < maxAttempts - 1) {
        continue;
      }
      throw err;
    }
  }
  throw new Error(`No available port found starting at ${startPort}`);
}

/**
 * Starts the local `127.0.0.1` HTTP + SSE server for a `wireflow` project.
 */
export async function startServer(options: StartServerOptions): Promise<RunningServer> {
  const projectRoot = path.resolve(options.projectRoot);
  const paths = getProjectWfPaths(projectRoot);
  const uiHtmlPath = options.uiHtmlPath ?? defaultUiHtmlPath();
  const logger =
    options.logger ??
    createLogger({ homeDir: options.homeDir, verbose: options.verbose });
  const sseClients = new Set<http.ServerResponse>();

  const watcher = watchWfDir(paths.wfDir, (files) => {
    const event = `data: ${JSON.stringify({ type: 'reload', files })}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(event);
      } catch {
        sseClients.delete(client);
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': ping\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 15_000);
  heartbeat.unref();

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    if (options.verbose) {
      logger.info(`${method} ${pathname}`);
    }

    try {
      if (method === 'GET' && pathname === '/') {
        if (!fs.existsSync(uiHtmlPath)) {
          sendError(res, 500, 'Embedded UI not built. Run "npm run build:ui".');
          return;
        }
        const html = fs.readFileSync(uiHtmlPath, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }

      if (method === 'GET' && pathname === '/api/state') {
        sendJson(res, 200, readBrainState(projectRoot));
        return;
      }

      if (method === 'GET' && pathname.startsWith('/api/screens/')) {
        const rawName = decodeURIComponent(pathname.slice('/api/screens/'.length));
        try {
          const html = renderScreenWithBrand(projectRoot, rawName);
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(html);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const status = msg.includes('not found') ? 404 : 400;
          sendError(res, status, msg);
        }
        return;
      }

      if (method === 'POST' && pathname === '/api/comments') {
        const body = CreateCommentBodySchema.parse(await readJsonBody(req));
        const created = addComment(projectRoot, body);
        sendJson(res, 201, created);
        return;
      }

      if (method === 'PATCH' && pathname.startsWith('/api/comments/')) {
        const id = decodeURIComponent(pathname.slice('/api/comments/'.length));
        const patch = PatchCommentBodySchema.parse(await readJsonBody(req));
        const updated = updateComment(projectRoot, id, patch);
        sendJson(res, 200, updated);
        return;
      }

      if (method === 'PATCH' && pathname === '/api/flows') {
        const body = await readJsonBody(req);
        const updated = updateFlows(projectRoot, body);
        sendJson(res, 200, updated);
        return;
      }

      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(': connected\n\n');
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      sendError(res, 404, `Not found: ${method} ${pathname}`);
    } catch (err) {
      if (err instanceof z.ZodError) {
        sendError(res, 400, err.issues.map((i) => i.message).join('; '));
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const status =
        msg.includes('not found') || msg.includes('does not exist')
          ? 404
          : msg.includes('Invalid') ||
              msg.includes('Malformed') ||
              msg.includes('cannot be empty') ||
              msg.includes('must be between')
            ? 400
            : 500;
      if (status >= 500) {
        logger.error(`${method} ${pathname} -> ${status}: ${msg}`);
      }
      sendError(res, status, msg);
    }
  });

  try {
    const port = await listenWithFallback(server, options.port ?? 4321);
    logger.info(`Server started for ${projectRoot} at http://127.0.0.1:${port}`);
    return {
      url: `http://127.0.0.1:${port}`,
      port,
      close: async () => {
        logger.info(`Server stopping on port ${port}`);
        clearInterval(heartbeat);
        watcher.close();
        for (const client of sseClients) {
          client.end();
        }
        sseClients.clear();
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      },
    };
  } catch (err) {
    clearInterval(heartbeat);
    watcher.close();
    throw err;
  }
}
