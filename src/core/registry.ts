import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getGlobalWfPaths } from './paths.js';
import {
  RegistryFile,
  RegistryFileSchema,
  RegistryProject,
} from './schemas.js';
import { readJsonWithSchema, writeJsonAtomic } from './io.js';

/**
 * Reads `~/.wf/registry.json`, returning an empty v1 registry if it does not exist yet.
 */
export function readRegistry(homeDir: string = os.homedir()): RegistryFile {
  const { registryJson } = getGlobalWfPaths(homeDir);
  if (!fs.existsSync(registryJson)) {
    return { version: 1, projects: [] };
  }
  return readJsonWithSchema(registryJson, RegistryFileSchema, '~/.wf/registry.json');
}

/**
 * Registers or updates a project in `~/.wf/registry.json`.
 */
export function registerProject(
  name: string,
  projectPath: string,
  homeDir: string = os.homedir(),
): RegistryProject {
  const { registryJson } = getGlobalWfPaths(homeDir);
  const registry = readRegistry(homeDir);
  const resolvedPath = path.resolve(projectPath);
  const now = new Date().toISOString();

  const existingIndex = registry.projects.findIndex(
    (p) => path.resolve(p.path).toLowerCase() === resolvedPath.toLowerCase(),
  );

  const entry: RegistryProject = {
    name,
    path: resolvedPath,
    lastOpened: now,
  };

  if (existingIndex >= 0) {
    registry.projects[existingIndex] = entry;
  } else {
    registry.projects.push(entry);
  }

  writeJsonAtomic(registryJson, registry);
  return entry;
}

/**
 * Lists registered projects ordered by most recently opened first.
 */
export function listRegisteredProjects(
  homeDir: string = os.homedir(),
): RegistryProject[] {
  const registry = readRegistry(homeDir);
  return [...registry.projects].sort((a, b) =>
    b.lastOpened.localeCompare(a.lastOpened),
  );
}

/**
 * Resolves a named template directory under `~/.wf/templates/<templateName>`.
 */
export function resolveTemplateDir(
  templateName: string,
  homeDir: string = os.homedir(),
): string {
  if (!templateName || path.basename(templateName) !== templateName) {
    throw new Error(`Invalid template name: "${templateName}"`);
  }

  const { templatesDir } = getGlobalWfPaths(homeDir);
  const target = path.join(templatesDir, templateName);
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error(`Template "${templateName}" not found in ${templatesDir}`);
  }
  return target;
}
