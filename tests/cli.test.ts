import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addComment } from '../src/core/brain.js';
import { CliIo, runCli } from '../src/cli/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createTestIo(projectDir: string, homeDir: string): {
  io: CliIo;
  out: string[];
  err: string[];
} {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
      cwd: () => projectDir,
      homeDir: () => homeDir,
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('wf CLI', () => {
  it('prints help and version', () => {
    const proj = makeTempDir('wf-cli-proj-');
    const home = makeTempDir('wf-cli-home-');

    const h = createTestIo(proj, home);
    expect(runCli(['--help'], h.io)).toBe(0);
    expect(h.out.join('\n')).toContain('wireflow (wf)');

    const v = createTestIo(proj, home);
    expect(runCli(['--version'], v.io)).toBe(0);
    expect(v.out[0]).toBe('0.1.0');
  });

  it('runs init -> status -> comments -> resolve -> list end-to-end', () => {
    const proj = makeTempDir('wf-cli-proj-');
    const home = makeTempDir('wf-cli-home-');

    // Error before init
    const pre = createTestIo(proj, home);
    expect(runCli(['status'], pre.io)).toBe(1);
    expect(pre.err[0]).toContain('Run "wf init" first');

    // init
    const initIo = createTestIo(proj, home);
    expect(runCli(['init', '--name', 'CliApp'], initIo.io)).toBe(0);
    expect(initIo.out[0]).toContain('Initialized wireflow brain');

    // add comment via core, then list via CLI
    addComment(proj, {
      screen: '01-home.html',
      x: 20,
      y: 30,
      body: 'Increase heading contrast',
    });

    const commentsIo = createTestIo(proj, home);
    expect(runCli(['comments', '--open'], commentsIo.io)).toBe(0);
    expect(commentsIo.out[0]).toContain('[c-001] (open)');
    expect(commentsIo.out[0]).toContain('Increase heading contrast');

    // resolve
    const resolveIo = createTestIo(proj, home);
    expect(
      runCli(['resolve', 'c-001', '--summary', 'Darkened heading color'], resolveIo.io),
    ).toBe(0);
    expect(resolveIo.out[0]).toContain('Resolved c-001');

    // open comments now empty
    const afterOpenIo = createTestIo(proj, home);
    expect(runCli(['comments', '--open'], afterOpenIo.io)).toBe(0);
    expect(afterOpenIo.out[0]).toBe('No open comments.');

    // --all still shows resolved
    const allIo = createTestIo(proj, home);
    expect(runCli(['comments', '--all', '--json'], allIo.io)).toBe(0);
    const parsed = JSON.parse(allIo.out.join('\n')) as Array<{ id: string; status: string }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.status).toBe('resolved');

    // status --json
    const statusIo = createTestIo(proj, home);
    expect(runCli(['status', '--json'], statusIo.io)).toBe(0);
    const status = JSON.parse(statusIo.out.join('\n')) as {
      projectName: string;
      openCommentCount: number;
    };
    expect(status.projectName).toBe('CliApp');
    expect(status.openCommentCount).toBe(0);

    // list
    const listIo = createTestIo(proj, home);
    expect(runCli(['list', '--json'], listIo.io)).toBe(0);
    const projects = JSON.parse(listIo.out.join('\n')) as Array<{ name: string }>;
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe('CliApp');
  });

  it('rejects invalid flags and missing arguments cleanly', () => {
    const proj = makeTempDir('wf-cli-proj-');
    const home = makeTempDir('wf-cli-home-');

    const badFlags = createTestIo(proj, home);
    expect(runCli(['comments', '--open', '--all'], badFlags.io)).toBe(1);
    expect(badFlags.err[0]).toContain('Cannot pass both --open and --all');

    const missingSummary = createTestIo(proj, home);
    expect(runCli(['resolve', 'c-001'], missingSummary.io)).toBe(1);
    expect(missingSummary.err[0]).toContain('Missing --summary');

    const unknown = createTestIo(proj, home);
    expect(runCli(['bogus'], unknown.io)).toBe(1);
    expect(unknown.err[0]).toContain('Unknown command');
  });
});
