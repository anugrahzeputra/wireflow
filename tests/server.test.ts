import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initBrain } from '../src/core/brain.js';
import { RunningServer, startServer } from '../src/server/http.js';

const tempDirs: string[] = [];
const activeServers: RunningServer[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop();
    if (srv) {
      await srv.close();
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('wireflow HTTP + SSE server', () => {
  it('serves UI, state, brand-injected screens, comments API, and flows API', async () => {
    const proj = makeTempDir('wf-srv-proj-');
    const home = makeTempDir('wf-srv-home-');
    initBrain(proj, { name: 'ServerApp', homeDir: home });

    const uiStub = path.join(proj, 'ui-stub.html');
    fs.writeFileSync(uiStub, '<html><body>stub</body></html>', 'utf8');

    const srv = await startServer({ projectRoot: proj, port: 0, uiHtmlPath: uiStub, homeDir: home });
    activeServers.push(srv);

    // GET /
    const uiRes = await fetch(`${srv.url}/`);
    expect(uiRes.status).toBe(200);
    expect(await uiRes.text()).toContain('stub');

    // GET /api/state
    const stateRes = await fetch(`${srv.url}/api/state`);
    expect(stateRes.status).toBe(200);
    const state = (await stateRes.json()) as {
      brand: { name: string };
      screens: string[];
    };
    expect(state.brand.name).toBe('ServerApp');
    expect(state.screens).toContain('01-home.html');

    // GET /api/screens/01-home.html injects brand CSS variables
    const screenRes = await fetch(`${srv.url}/api/screens/01-home.html`);
    expect(screenRes.status).toBe(200);
    const screenHtml = await screenRes.text();
    expect(screenHtml).toContain('--wf-color-primary: #2563eb;');

    // Traversal blocked on /api/screens/..
    const traversalRes = await fetch(`${srv.url}/api/screens/..%2Fbrand.json`);
    expect(traversalRes.status).toBe(400);

    // POST /api/comments
    const createRes = await fetch(`${srv.url}/api/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        screen: '01-home.html',
        x: 33.3,
        y: 44.4,
        body: 'Align card padding',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; body: string };
    expect(created.id).toBe('c-001');

    // PATCH /api/comments/c-001
    const patchRes = await fetch(`${srv.url}/api/comments/c-001`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: 'Align card padding to 24px' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { body: string };
    expect(patched.body).toBe('Align card padding to 24px');

    // PATCH /api/flows
    const flowsRes = await fetch(`${srv.url}/api/flows`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        screens: [{ id: '01-home.html', title: 'Home', x: 120, y: 80, width: 390, height: 844 }],
        edges: [],
      }),
    });
    expect(flowsRes.status).toBe(200);
    const updatedFlows = (await flowsRes.json()) as { screens: Array<{ x: number }> };
    expect(updatedFlows.screens[0]?.x).toBe(120);
  });

  it('streams SSE reload events when files in wf/ change', async () => {
    const proj = makeTempDir('wf-sse-proj-');
    const home = makeTempDir('wf-sse-home-');
    const paths = initBrain(proj, { name: 'SseApp', homeDir: home });

    const srv = await startServer({ projectRoot: proj, port: 0, homeDir: home });
    activeServers.push(srv);

    const controller = new AbortController();
    const sseRes = await fetch(`${srv.url}/api/events`, { signal: controller.signal });
    expect(sseRes.status).toBe(200);

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial ": connected"
    const first = await reader.read();
    expect(decoder.decode(first.value)).toContain('connected');

    // Modify a screen file to trigger fs.watch -> SSE
    fs.writeFileSync(path.join(paths.screensDir, '01-home.html'), '<h1>Updated</h1>', 'utf8');

    const second = await reader.read();
    const payload = decoder.decode(second.value);
    expect(payload).toContain('"type":"reload"');
    expect(payload).toContain('01-home.html');

    controller.abort();
  });
});
