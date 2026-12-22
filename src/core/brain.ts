import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getProjectWfPaths, resolveScreenPath } from './paths.js';
import {
  Brand,
  BrandSchema,
  CommentStatus,
  CommentsFile,
  CommentsFileSchema,
  FlowsFile,
  FlowsFileSchema,
  WireframeComment,
} from './schemas.js';
import { readJsonWithSchema, writeFileAtomic, writeJsonAtomic } from './io.js';
import { registerProject, resolveTemplateDir } from './registry.js';

export interface InitOptions {
  name?: string;
  template?: string;
  force?: boolean;
  homeDir?: string;
}

export interface BrainStatus {
  projectName: string;
  projectRoot: string;
  screenCount: number;
  screens: string[];
  openCommentCount: number;
  totalCommentCount: number;
  lastChangelogEntry: string | null;
}

export interface ListCommentsOptions {
  status?: CommentStatus | 'all';
  screen?: string;
}

export interface AddCommentInput {
  screen: string;
  x: number;
  y: number;
  body: string;
  selector?: string;
}

export interface UpdateCommentPatch {
  body?: string;
  x?: number;
  y?: number;
  status?: CommentStatus;
}

function buildDefaultAgentsMd(): string {
  return `# Wireflow Agent Guide

This project uses \`wf/\` as its local wireframe & design-decision brain.

## Rules
1. Read \`wf/index.md\` first (<50 lines) to orient yourself cheaply.
2. Run \`wf status\` and \`wf comments --open\` instead of scanning all files.
3. Edit \`wf/screens/*.html\` using CSS variables from \`wf/brand.json\` (\`--wf-color-primary\`, etc.).
4. After addressing a comment, run \`wf resolve <id> --summary "<what changed>"\` so \`comments.json\` and \`CHANGELOG.md\` stay in sync.
5. Always read \`wf/flows.json\` right before editing it so user-dragged \`(x, y)\` frame positions are not overwritten.
6. Document UI state variants (\`loading\` / \`empty\` / \`error\`) in specs or lightweight CSS toggles rather than duplicating \`.html\` screens.
`;
}

function buildDefaultIndexMd(projectName: string): string {
  return `# ${projectName} — Wireflow Brain

## Goal
Pre-code wireframes and brand guidelines for ${projectName}.

## Active Screens
- \`screens/01-home.html\` — Home

## Routing
- Brand tokens: \`wf/brand.json\`
- Flow layout: \`wf/flows.json\`
- Open feedback: run \`wf comments --open\`
- History: \`wf/CHANGELOG.md\`
`;
}

function buildDefaultChangelogMd(projectName: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return `# Changelog — ${projectName}

## Entries
- [${today}] Initialized wireflow brain (\`wf init\`)
`;
}

function buildDefaultBrand(projectName: string): Brand {
  return {
    name: projectName,
    colors: {
      bg: '#ffffff',
      surface: '#f8fafc',
      text: '#0f172a',
      primary: '#2563eb',
      border: '#cbd5e1',
    },
    typography: {
      fontFamily: 'Inter, system-ui, sans-serif',
      scale: {
        sm: '0.875rem',
        base: '1rem',
        lg: '1.25rem',
        xl: '1.5rem',
      },
    },
    radius: {
      sm: '4px',
      md: '8px',
      lg: '12px',
    },
    notes: 'Clean, high-contrast wireframe style.',
  };
}

function buildDefaultFlows(): FlowsFile {
  return {
    version: 1,
    screens: [
      {
        id: '01-home.html',
        title: 'Home',
        x: 40,
        y: 40,
        width: 390,
        height: 844,
      },
    ],
    edges: [],
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function assertPercentCoord(value: number, axis: 'x' | 'y'): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`Comment ${axis} coordinate must be between 0 and 100.`);
  }
}

function buildDefaultHomeHtml(projectName: string): string {
  const safeName = escapeHtml(projectName);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Home — ${safeName}</title>
  <style>
    body {
      margin: 0;
      padding: 24px;
      background: var(--wf-color-bg, #ffffff);
      color: var(--wf-color-text, #0f172a);
      font-family: var(--wf-font-family, system-ui, sans-serif);
    }
    .card {
      background: var(--wf-color-surface, #f8fafc);
      border: 1px solid var(--wf-color-border, #cbd5e1);
      border-radius: var(--wf-radius-md, 8px);
      padding: 20px;
    }
    .btn {
      display: inline-block;
      margin-top: 12px;
      padding: 10px 16px;
      background: var(--wf-color-primary, #2563eb);
      color: #ffffff;
      border: none;
      border-radius: var(--wf-radius-sm, 4px);
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeName}</h1>
    <p>Edit <code>wf/screens/01-home.html</code> or drop a comment pin to iterate.</p>
    <button class="btn" type="button">Primary Action</button>
  </div>
</body>
</html>
`;
}

/**
 * Lists `.html` screen filenames in `wf/screens/`, sorted alphabetically.
 */
export function listScreens(projectRoot: string): string[] {
  const { screensDir } = getProjectWfPaths(projectRoot);
  if (!fs.existsSync(screensDir)) {
    return [];
  }
  return fs
    .readdirSync(screensDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Scaffolds `<projectRoot>/wf/` with starter files (or a named template)
 * and registers the project in `~/.wf/registry.json`.
 */
export function initBrain(
  projectRoot: string,
  options: InitOptions = {},
): ReturnType<typeof getProjectWfPaths> {
  const resolvedRoot = path.resolve(projectRoot);
  const paths = getProjectWfPaths(resolvedRoot);
  const projectName = options.name?.trim() || path.basename(resolvedRoot);
  const homeDir = options.homeDir ?? os.homedir();

  if (fs.existsSync(paths.wfDir) && !options.force) {
    throw new Error(
      `wf/ directory already exists at ${paths.wfDir}. Pass --force to reinitialize.`,
    );
  }

  fs.mkdirSync(paths.screensDir, { recursive: true });

  if (options.template) {
    const templateDir = resolveTemplateDir(options.template, homeDir);
    fs.cpSync(templateDir, paths.wfDir, { recursive: true, force: true });
  }

  if (!fs.existsSync(paths.agentsMd) || options.force) {
    writeFileAtomic(paths.agentsMd, buildDefaultAgentsMd());
  }
  if (!fs.existsSync(paths.indexMd) || options.force) {
    writeFileAtomic(paths.indexMd, buildDefaultIndexMd(projectName));
  }
  if (!fs.existsSync(paths.changelogMd) || options.force) {
    writeFileAtomic(paths.changelogMd, buildDefaultChangelogMd(projectName));
  }
  if (!fs.existsSync(paths.brandJson) || options.force) {
    writeJsonAtomic(paths.brandJson, buildDefaultBrand(projectName));
  }
  if (!fs.existsSync(paths.flowsJson) || options.force) {
    writeJsonAtomic(paths.flowsJson, buildDefaultFlows());
  }
  if (!fs.existsSync(paths.commentsJson) || options.force) {
    const emptyComments: CommentsFile = { version: 1, comments: [] };
    writeJsonAtomic(paths.commentsJson, emptyComments);
  }
  if (listScreens(resolvedRoot).length === 0) {
    writeFileAtomic(
      path.join(paths.screensDir, '01-home.html'),
      buildDefaultHomeHtml(projectName),
    );
  }

  registerProject(projectName, resolvedRoot, homeDir);
  return paths;
}

/**
 * Returns a concise, token-cheap status summary for the project's `wf/` brain.
 */
export function getStatus(projectRoot: string): BrainStatus {
  const paths = getProjectWfPaths(projectRoot);
  const brand = readJsonWithSchema(paths.brandJson, BrandSchema, 'wf/brand.json');
  const commentsFile = readJsonWithSchema(
    paths.commentsJson,
    CommentsFileSchema,
    'wf/comments.json',
  );
  const screens = listScreens(projectRoot);

  const openCommentCount = commentsFile.comments.filter(
    (c) => c.status === 'open',
  ).length;

  let lastChangelogEntry: string | null = null;
  if (fs.existsSync(paths.changelogMd)) {
    const lines = fs
      .readFileSync(paths.changelogMd, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '));
    lastChangelogEntry = lines[0] ?? null;
  }

  return {
    projectName: brand.name,
    projectRoot: paths.projectRoot,
    screenCount: screens.length,
    screens,
    openCommentCount,
    totalCommentCount: commentsFile.comments.length,
    lastChangelogEntry,
  };
}

/**
 * Lists comments from `wf/comments.json`, defaulting to `status: 'open'`.
 */
export function listComments(
  projectRoot: string,
  options: ListCommentsOptions = {},
): WireframeComment[] {
  const paths = getProjectWfPaths(projectRoot);
  const commentsFile = readJsonWithSchema(
    paths.commentsJson,
    CommentsFileSchema,
    'wf/comments.json',
  );
  const statusFilter = options.status ?? 'open';

  return commentsFile.comments.filter((comment) => {
    if (statusFilter !== 'all' && comment.status !== statusFilter) {
      return false;
    }
    if (options.screen && comment.screen !== options.screen) {
      return false;
    }
    return true;
  });
}

function nextCommentId(comments: WireframeComment[]): string {
  let maxNum = 0;
  for (const comment of comments) {
    const match = /^c-(\d+)$/.exec(comment.id);
    if (match?.[1]) {
      const n = Number.parseInt(match[1], 10);
      if (n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `c-${String(maxNum + 1).padStart(3, '0')}`;
}

/**
 * Adds a new open comment pin to `wf/comments.json`.
 */
export function addComment(
  projectRoot: string,
  input: AddCommentInput,
): WireframeComment {
  const trimmedBody = input.body.trim();
  if (!trimmedBody) {
    throw new Error('Comment body cannot be empty.');
  }
  assertPercentCoord(input.x, 'x');
  assertPercentCoord(input.y, 'y');

  const paths = getProjectWfPaths(projectRoot);
  const screenPath = resolveScreenPath(paths.screensDir, input.screen);
  if (!fs.existsSync(screenPath)) {
    throw new Error(`Screen "${input.screen}" does not exist in wf/screens/.`);
  }

  const commentsFile = readJsonWithSchema(
    paths.commentsJson,
    CommentsFileSchema,
    'wf/comments.json',
  );

  const created: WireframeComment = {
    id: nextCommentId(commentsFile.comments),
    screen: input.screen,
    x: input.x,
    y: input.y,
    ...(input.selector ? { selector: input.selector } : {}),
    body: trimmedBody,
    status: 'open',
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    resolutionNote: null,
  };

  commentsFile.comments.push(created);
  writeJsonAtomic(paths.commentsJson, commentsFile);
  return created;
}

/**
 * Updates an existing comment's body, coordinates, or status.
 */
export function updateComment(
  projectRoot: string,
  id: string,
  patch: UpdateCommentPatch,
): WireframeComment {
  const paths = getProjectWfPaths(projectRoot);
  const commentsFile = readJsonWithSchema(
    paths.commentsJson,
    CommentsFileSchema,
    'wf/comments.json',
  );

  const comment = commentsFile.comments.find((c) => c.id === id);
  if (!comment) {
    throw new Error(`Comment "${id}" not found.`);
  }

  if (patch.body !== undefined) {
    const trimmed = patch.body.trim();
    if (!trimmed) {
      throw new Error('Comment body cannot be empty.');
    }
    comment.body = trimmed;
  }
  if (patch.x !== undefined) {
    assertPercentCoord(patch.x, 'x');
    comment.x = patch.x;
  }
  if (patch.y !== undefined) {
    assertPercentCoord(patch.y, 'y');
    comment.y = patch.y;
  }
  if (patch.status !== undefined) {
    comment.status = patch.status;
    if (patch.status === 'open') {
      comment.resolvedAt = null;
      comment.resolutionNote = null;
    } else if (!comment.resolvedAt) {
      comment.resolvedAt = new Date().toISOString();
    }
  }

  writeJsonAtomic(paths.commentsJson, commentsFile);
  return comment;
}

function insertChangelogEntry(changelogContent: string, entryLine: string): string {
  const marker = '## Entries';
  const idx = changelogContent.indexOf(marker);
  if (idx === -1) {
    const base = changelogContent.trimEnd();
    return `${base ? `${base}\n\n` : ''}${marker}\n${entryLine}\n`;
  }

  const afterMarker = idx + marker.length;
  const before = changelogContent.slice(0, afterMarker);
  const rest = changelogContent.slice(afterMarker).replace(/^\r?\n/, '');
  return `${before}\n${entryLine}\n${rest}`;
}

/**
 * Atomically resolves a comment in `wf/comments.json` and records a summary
 * entry in `wf/CHANGELOG.md`.
 */
export function resolveComment(
  projectRoot: string,
  id: string,
  summary: string,
): WireframeComment {
  const trimmedSummary = summary.trim();
  if (!trimmedSummary) {
    throw new Error('Resolution summary cannot be empty.');
  }

  const paths = getProjectWfPaths(projectRoot);
  const commentsFile = readJsonWithSchema(
    paths.commentsJson,
    CommentsFileSchema,
    'wf/comments.json',
  );

  const comment = commentsFile.comments.find((c) => c.id === id);
  if (!comment) {
    throw new Error(`Comment "${id}" not found.`);
  }
  if (comment.status === 'resolved') {
    throw new Error(`Comment "${id}" is already resolved.`);
  }

  const now = new Date();
  const datePrefix = now.toISOString().slice(0, 10);
  comment.status = 'resolved';
  comment.resolvedAt = now.toISOString();
  comment.resolutionNote = trimmedSummary;

  const existingChangelog = fs.existsSync(paths.changelogMd)
    ? fs.readFileSync(paths.changelogMd, 'utf8')
    : buildDefaultChangelogMd(path.basename(paths.projectRoot));
  const entryLine = `- [${datePrefix}] (${comment.screen}) ${trimmedSummary} (#${comment.id})`;
  const nextChangelog = insertChangelogEntry(existingChangelog, entryLine);

  const previousCommentsRaw = fs.readFileSync(paths.commentsJson, 'utf8');
  writeJsonAtomic(paths.commentsJson, commentsFile);
  try {
    writeFileAtomic(paths.changelogMd, nextChangelog);
  } catch (err) {
    writeFileAtomic(paths.commentsJson, previousCommentsRaw);
    throw err;
  }

  return comment;
}

/**
 * Reads `wf/brand.json` and `wf/flows.json` for server/UI state.
 */
export function readBrainState(projectRoot: string): {
  brand: Brand;
  flows: FlowsFile;
  comments: CommentsFile;
  screens: string[];
  changelog: string;
} {
  const paths = getProjectWfPaths(projectRoot);
  const brand = readJsonWithSchema(paths.brandJson, BrandSchema, 'wf/brand.json');
  const flows = readJsonWithSchema(paths.flowsJson, FlowsFileSchema, 'wf/flows.json');
  const comments = readJsonWithSchema(
    paths.commentsJson,
    CommentsFileSchema,
    'wf/comments.json',
  );
  const screens = listScreens(projectRoot);
  const changelog = fs.existsSync(paths.changelogMd)
    ? fs.readFileSync(paths.changelogMd, 'utf8')
    : '';

  return { brand, flows, comments, screens, changelog };
}

/**
 * Updates `wf/flows.json` with validated screen positions and edges.
 */
export function updateFlows(projectRoot: string, nextFlows: unknown): FlowsFile {
  const paths = getProjectWfPaths(projectRoot);
  const existing = readJsonWithSchema(paths.flowsJson, FlowsFileSchema, 'wf/flows.json');
  const candidate =
    typeof nextFlows === 'object' && nextFlows !== null
      ? { ...existing, ...(nextFlows as Record<string, unknown>), version: 1 }
      : nextFlows;
  const validated = FlowsFileSchema.parse(candidate);
  writeJsonAtomic(paths.flowsJson, validated);
  return validated;
}

function buildBrandCssVariables(brand: Brand): string {
  const lines: string[] = [];
  for (const [key, val] of Object.entries(brand.colors)) {
    lines.push(`  --wf-color-${key}: ${val};`);
  }
  lines.push(`  --wf-font-family: ${brand.typography.fontFamily};`);
  for (const [key, val] of Object.entries(brand.typography.scale)) {
    lines.push(`  --wf-font-size-${key}: ${val};`);
  }
  for (const [key, val] of Object.entries(brand.radius)) {
    lines.push(`  --wf-radius-${key}: ${val};`);
  }
  return `<style id="wf-brand-tokens">\n:root {\n${lines.join('\n')}\n}\n</style>`;
}

/**
 * Reads a screen HTML file and injects `wf/brand.json` CSS custom properties.
 */
export function renderScreenWithBrand(projectRoot: string, screenName: string): string {
  const paths = getProjectWfPaths(projectRoot);
  const screenPath = resolveScreenPath(paths.screensDir, screenName);
  if (!fs.existsSync(screenPath)) {
    throw new Error(`Screen "${screenName}" not found.`);
  }

  const html = fs.readFileSync(screenPath, 'utf8');
  const brand = readJsonWithSchema(paths.brandJson, BrandSchema, 'wf/brand.json');
  const styleTag = buildBrandCssVariables(brand);

  if (html.includes('</head>')) {
    return html.replace('</head>', `${styleTag}\n</head>`);
  }
  return `${styleTag}\n${html}`;
}
