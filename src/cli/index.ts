#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  getStatus,
  initBrain,
  listComments,
  resolveComment,
} from '../core/brain.js';
import { findProjectRoot } from '../core/paths.js';
import { createLogger } from '../core/logger.js';
import { listRegisteredProjects } from '../core/registry.js';
import { RunningServer, startServer } from '../server/http.js';

export interface CliIo {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
  cwd: () => string;
  homeDir?: () => string;
}

const DEFAULT_IO: CliIo = {
  stdout: (line) => console.log(line),
  stderr: (line) => console.error(line),
  cwd: () => process.cwd(),
};

const HELP_TEXT = `wireflow (wf) — Local-first AI wireframe & brain CLI

Usage:
  wf init [--name <name>] [--template <name>] [--force]
  wf status [--json]
  wf comments [--open | --all] [--screen <file>] [--json]
  wf resolve <id> --summary "<note>"
  wf list [--json]
  wf serve [--port <port>] [--no-open] [--verbose]
  wf --help | --version
`;

function requireProjectRoot(cwd: string): string {
  const root = findProjectRoot(cwd);
  if (!root) {
    throw new Error('No wf/ directory found. Run "wf init" first.');
  }
  return root;
}

function handleInit(args: string[], io: CliIo): number {
  const { values } = parseArgs({
    args,
    options: {
      name: { type: 'string' },
      template: { type: 'string' },
      force: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  });

  const paths = initBrain(io.cwd(), {
    name: values.name,
    template: values.template,
    force: values.force,
    homeDir: io.homeDir?.(),
  });
  io.stdout(`Initialized wireflow brain at ${paths.wfDir}`);
  return 0;
}

function handleStatus(args: string[], io: CliIo): number {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  });

  const root = requireProjectRoot(io.cwd());
  const status = getStatus(root);

  if (values.json) {
    io.stdout(JSON.stringify(status, null, 2));
    return 0;
  }

  io.stdout(`${status.projectName} (${status.projectRoot})`);
  io.stdout(`Screens (${status.screenCount}): ${status.screens.join(', ') || 'none'}`);
  io.stdout(`Open comments: ${status.openCommentCount} / ${status.totalCommentCount}`);
  io.stdout(`Last change: ${status.lastChangelogEntry ?? 'none'}`);
  return 0;
}

function handleComments(args: string[], io: CliIo): number {
  const { values } = parseArgs({
    args,
    options: {
      open: { type: 'boolean', default: false },
      all: { type: 'boolean', default: false },
      screen: { type: 'string' },
      json: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  });

  if (values.open && values.all) {
    throw new Error('Cannot pass both --open and --all.');
  }

  const root = requireProjectRoot(io.cwd());
  const comments = listComments(root, {
    status: values.all ? 'all' : 'open',
    screen: values.screen,
  });

  if (values.json) {
    io.stdout(JSON.stringify(comments, null, 2));
    return 0;
  }

  if (comments.length === 0) {
    io.stdout(values.all ? 'No comments found.' : 'No open comments.');
    return 0;
  }

  for (const c of comments) {
    const loc = `${c.screen} (${c.x.toFixed(1)}%, ${c.y.toFixed(1)}%)`;
    const sel = c.selector ? ` [${c.selector}]` : '';
    io.stdout(`[${c.id}] (${c.status}) ${loc}${sel}: ${c.body}`);
  }
  return 0;
}

function handleResolve(args: string[], io: CliIo): number {
  const { values, positionals } = parseArgs({
    args,
    options: {
      summary: { type: 'string', short: 's' },
    },
    allowPositionals: true,
  });

  const id = positionals[0];
  if (!id) {
    throw new Error('Missing comment ID. Usage: wf resolve <id> --summary "<note>"');
  }
  if (!values.summary) {
    throw new Error('Missing --summary. Usage: wf resolve <id> --summary "<note>"');
  }

  const root = requireProjectRoot(io.cwd());
  const resolved = resolveComment(root, id, values.summary);
  io.stdout(`Resolved ${resolved.id} (${resolved.screen}) -> ${resolved.resolutionNote}`);
  return 0;
}

function handleList(args: string[], io: CliIo): number {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  });

  const projects = listRegisteredProjects(io.homeDir?.());
  if (values.json) {
    io.stdout(JSON.stringify(projects, null, 2));
    return 0;
  }

  if (projects.length === 0) {
    io.stdout('No wireflow projects registered yet.');
    return 0;
  }

  for (const p of projects) {
    io.stdout(`${p.name} — ${p.path} (last opened ${p.lastOpened.slice(0, 10)})`);
  }
  return 0;
}

function openBrowser(url: string): void {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // Best-effort browser launch; URL is already printed to stdout.
  }
}

/**
 * Starts `wf serve` for the current project.
 */
export async function runServeCommand(
  args: string[],
  io: CliIo = DEFAULT_IO,
): Promise<RunningServer> {
  const { values } = parseArgs({
    args,
    options: {
      port: { type: 'string' },
      'no-open': { type: 'boolean', default: false },
      verbose: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  });

  const port = values.port ? Number.parseInt(values.port, 10) : 4321;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port: "${values.port}"`);
  }

  const root = requireProjectRoot(io.cwd());
  const running = await startServer({
    projectRoot: root,
    port,
    verbose: values.verbose,
    homeDir: io.homeDir?.(),
  });
  io.stdout(`Wireflow UI running at ${running.url}`);
  if (!values['no-open']) {
    openBrowser(running.url);
  }
  return running;
}

/**
 * Executes synchronous `wf` CLI commands.
 */
export function runCli(argv: string[], io: CliIo = DEFAULT_IO): number {
  const [command, ...rest] = argv;

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    io.stdout(HELP_TEXT.trimEnd());
    return 0;
  }

  if (command === '--version' || command === '-v') {
    io.stdout('0.1.0');
    return 0;
  }

  try {
    switch (command) {
      case 'init':
        return handleInit(rest, io);
      case 'status':
        return handleStatus(rest, io);
      case 'comments':
        return handleComments(rest, io);
      case 'resolve':
        return handleResolve(rest, io);
      case 'list':
        return handleList(rest, io);
      case 'serve':
        io.stderr('wf serve is not wired yet (scheduled in T4).');
        return 1;
      default:
        io.stderr(`Unknown command: "${command}". Run "wf --help" for usage.`);
        return 1;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    createLogger({ homeDir: io.homeDir?.() }).error(`CLI ${command}: ${msg}`);
    io.stderr(`Error: ${msg}`);
    return 1;
  }
}

const isDirectExecution = (() => {
  if (typeof process.argv[1] !== 'string') return false;
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
})();

if (isDirectExecution) {
  const argv = process.argv.slice(2);
  if (argv[0] === 'serve') {
    runServeCommand(argv.slice(1))
      .then((server) => {
        const shutdown = () => {
          void server.close().finally(() => process.exit(0));
        };
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Error: ${msg}`);
        process.exitCode = 1;
      });
  } else {
    process.exitCode = runCli(argv);
  }
}
