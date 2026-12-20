import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const WF_DIR_NAME = 'wf';
export const GLOBAL_WF_DIR_NAME = '.wf';

export interface ProjectWfPaths {
  projectRoot: string;
  wfDir: string;
  agentsMd: string;
  indexMd: string;
  changelogMd: string;
  brandJson: string;
  flowsJson: string;
  commentsJson: string;
  screensDir: string;
}

export interface GlobalWfPaths {
  rootDir: string;
  registryJson: string;
  templatesDir: string;
  configJson: string;
}

/**
 * Returns the canonical paths for a project's `wf/` directory.
 */
export function getProjectWfPaths(projectRoot: string): ProjectWfPaths {
  const resolvedRoot = path.resolve(projectRoot);
  const wfDir = path.join(resolvedRoot, WF_DIR_NAME);

  return {
    projectRoot: resolvedRoot,
    wfDir,
    agentsMd: path.join(wfDir, 'AGENTS.md'),
    indexMd: path.join(wfDir, 'index.md'),
    changelogMd: path.join(wfDir, 'CHANGELOG.md'),
    brandJson: path.join(wfDir, 'brand.json'),
    flowsJson: path.join(wfDir, 'flows.json'),
    commentsJson: path.join(wfDir, 'comments.json'),
    screensDir: path.join(wfDir, 'screens'),
  };
}

/**
 * Returns the global `~/.wf/` paths for cross-project registry and templates.
 */
export function getGlobalWfPaths(homeDir: string = os.homedir()): GlobalWfPaths {
  const rootDir = path.join(path.resolve(homeDir), GLOBAL_WF_DIR_NAME);
  return {
    rootDir,
    registryJson: path.join(rootDir, 'registry.json'),
    templatesDir: path.join(rootDir, 'templates'),
    configJson: path.join(rootDir, 'config.json'),
  };
}

/**
 * Walks upward from `startDir` to locate the nearest directory containing a `wf/` folder.
 * Returns the project root path, or `null` if none is found.
 */
export function findProjectRoot(startDir: string = process.cwd()): string | null {
  let current = path.resolve(startDir);

  while (true) {
    const candidate = path.join(current, WF_DIR_NAME);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/**
 * Resolves a screen filename safely inside `screensDir`, preventing path traversal.
 */
export function resolveScreenPath(screensDir: string, screenName: string): string {
  if (!screenName || screenName.includes('\0') || path.basename(screenName) !== screenName) {
    throw new Error(`Invalid screen name: "${screenName}"`);
  }
  if (!screenName.endsWith('.html')) {
    throw new Error(`Screen name must end with .html: "${screenName}"`);
  }

  const resolvedDir = path.resolve(screensDir);
  const resolvedTarget = path.resolve(resolvedDir, screenName);
  const rel = path.relative(resolvedDir, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Screen path escapes screens directory: "${screenName}"`);
  }

  return resolvedTarget;
}
