import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addComment,
  getStatus,
  initBrain,
  listComments,
  resolveComment,
  updateComment,
} from '../src/core/brain.js';
import { listRegisteredProjects } from '../src/core/registry.js';
import { findProjectRoot } from '../src/core/paths.js';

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

describe('wireflow brain core', () => {
  it('scaffolds wf/ and registers project in isolated homeDir', () => {
    const projectDir = makeTempDir('wf-proj-');
    const homeDir = makeTempDir('wf-home-');

    const paths = initBrain(projectDir, { name: 'HabitApp', homeDir });

    expect(fs.existsSync(paths.agentsMd)).toBe(true);
    expect(fs.existsSync(paths.indexMd)).toBe(true);
    expect(fs.existsSync(paths.changelogMd)).toBe(true);
    expect(fs.existsSync(paths.brandJson)).toBe(true);
    expect(fs.existsSync(paths.flowsJson)).toBe(true);
    expect(fs.existsSync(paths.commentsJson)).toBe(true);
    expect(fs.existsSync(path.join(paths.screensDir, '01-home.html'))).toBe(true);

    // index.md must stay under 50 lines for progressive disclosure
    const indexLines = fs.readFileSync(paths.indexMd, 'utf8').split(/\r?\n/).length;
    expect(indexLines).toBeLessThan(50);

    // findProjectRoot works from nested subdirectories
    const nested = path.join(projectDir, 'src', 'components');
    fs.mkdirSync(nested, { recursive: true });
    expect(findProjectRoot(nested)).toBe(path.resolve(projectDir));

    // Registry records project without duplicating on re-init --force
    initBrain(projectDir, { name: 'HabitApp', force: true, homeDir });
    const projects = listRegisteredProjects(homeDir);
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe('HabitApp');

    // Without --force, initBrain refuses to overwrite existing wf/
    expect(() => initBrain(projectDir, { homeDir })).toThrow(/already exists/);
  });

  it('adds, lists, updates, and atomically resolves comments into CHANGELOG.md', () => {
    const projectDir = makeTempDir('wf-proj-');
    const homeDir = makeTempDir('wf-home-');
    const paths = initBrain(projectDir, { name: 'DemoApp', homeDir });

    const c1 = addComment(projectDir, {
      screen: '01-home.html',
      x: 50,
      y: 25,
      selector: '.btn',
      body: 'Make primary button full width',
    });
    const c2 = addComment(projectDir, {
      screen: '01-home.html',
      x: 10,
      y: 80,
      body: 'Add footer links',
    });

    expect(c1.id).toBe('c-001');
    expect(c2.id).toBe('c-002');
    expect(listComments(projectDir)).toHaveLength(2);

    updateComment(projectDir, 'c-002', { body: 'Add legal footer links', x: 15 });
    const open = listComments(projectDir, { status: 'open' });
    expect(open.find((c) => c.id === 'c-002')?.body).toBe('Add legal footer links');

    const resolved = resolveComment(projectDir, 'c-001', 'Made .btn width: 100%');
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolutionNote).toBe('Made .btn width: 100%');

    // Only c-002 remains open
    expect(listComments(projectDir)).toHaveLength(1);
    expect(listComments(projectDir, { status: 'all' })).toHaveLength(2);

    // CHANGELOG.md contains the new entry
    const changelog = fs.readFileSync(paths.changelogMd, 'utf8');
    expect(changelog).toContain('(01-home.html) Made .btn width: 100% (#c-001)');

    // Status reflects updated counts and latest changelog entry
    const status = getStatus(projectDir);
    expect(status.openCommentCount).toBe(1);
    expect(status.totalCommentCount).toBe(2);
    expect(status.lastChangelogEntry).toContain('#c-001');

    // Resolving an already-resolved comment fails cleanly
    expect(() => resolveComment(projectDir, 'c-001', 'Duplicate')).toThrow(/already resolved/);
  });

  it('rejects invalid screens and empty inputs', () => {
    const projectDir = makeTempDir('wf-proj-');
    const homeDir = makeTempDir('wf-home-');
    initBrain(projectDir, { homeDir });

    expect(() =>
      addComment(projectDir, { screen: 'missing.html', x: 10, y: 10, body: 'Hi' }),
    ).toThrow(/does not exist/);

    expect(() =>
      addComment(projectDir, { screen: '01-home.html', x: 10, y: 10, body: '   ' }),
    ).toThrow(/empty/);

    expect(() => resolveComment(projectDir, 'c-999', 'Done')).toThrow(/not found/);
  });

  it('initializes from a named template in ~/.wf/templates/', () => {
    const projectDir = makeTempDir('wf-proj-');
    const homeDir = makeTempDir('wf-home-');
    const templateDir = path.join(homeDir, '.wf', 'templates', 'saas');
    fs.mkdirSync(path.join(templateDir, 'screens'), { recursive: true });
    fs.writeFileSync(
      path.join(templateDir, 'screens', '01-landing.html'),
      '<h1>SaaS Template</h1>',
      'utf8',
    );

    const paths = initBrain(projectDir, { name: 'MySaaS', template: 'saas', homeDir });
    expect(fs.existsSync(path.join(paths.screensDir, '01-landing.html'))).toBe(true);
    expect(() =>
      initBrain(makeTempDir('wf-proj2-'), { template: '../evil', homeDir }),
    ).toThrow(/Invalid template name/);
  });
});
