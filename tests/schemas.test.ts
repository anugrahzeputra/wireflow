import { describe, expect, it } from 'vitest';
import {
  BrandSchema,
  CommentsFileSchema,
  FlowsFileSchema,
  GlobalConfigSchema,
  RegistryFileSchema,
  parseWithContext,
} from '../src/core/schemas.js';
import { resolveScreenPath } from '../src/core/paths.js';

describe('wireflow core schemas', () => {
  it('validates a valid brand.json', () => {
    const brand = parseWithContext(
      BrandSchema,
      {
        name: 'Wireflow Demo',
        colors: {
          bg: '#ffffff',
          surface: '#f8fafc',
          text: '#0f172a',
          primary: '#2563eb',
          border: '#cbd5e1',
        },
        typography: {
          fontFamily: 'Inter, system-ui, sans-serif',
          scale: { sm: '0.875rem', base: '1rem', lg: '1.25rem' },
        },
        radius: { sm: '4px', md: '8px', lg: '12px' },
        notes: 'Clean wireframe tokens.',
      },
      'brand.json',
    );

    expect(brand.name).toBe('Wireflow Demo');
    expect(brand.colors.primary).toBe('#2563eb');
  });

  it('validates comments.json and rejects out-of-range pin coordinates', () => {
    const valid = parseWithContext(
      CommentsFileSchema,
      {
        version: 1,
        comments: [
          {
            id: 'c-001',
            screen: '01-login.html',
            x: 42.5,
            y: 68.0,
            selector: 'button.submit-btn',
            body: 'Make CTA full-width.',
            status: 'open',
            createdAt: '2026-12-20T15:00:00Z',
            resolvedAt: null,
            resolutionNote: null,
          },
        ],
      },
      'comments.json',
    );
    expect(valid.comments).toHaveLength(1);

    expect(() =>
      parseWithContext(
        CommentsFileSchema,
        {
          version: 1,
          comments: [
            {
              id: 'c-002',
              screen: '01-login.html',
              x: 150,
              y: 20,
              body: 'Out of bounds',
              status: 'open',
              createdAt: '2026-12-20T15:00:00Z',
              resolvedAt: null,
              resolutionNote: null,
            },
          ],
        },
        'comments.json',
      ),
    ).toThrow(/Invalid comments\.json/);
  });

  it('validates flows.json, registry.json, and config.json', () => {
    const flows = parseWithContext(
      FlowsFileSchema,
      {
        version: 1,
        screens: [
          { id: '01-login.html', title: 'Login', x: 0, y: 0, width: 390, height: 844 },
        ],
        edges: [{ from: '01-login.html', to: '02-dashboard.html', label: 'Sign in' }],
      },
      'flows.json',
    );
    expect(flows.screens[0]?.title).toBe('Login');

    const registry = parseWithContext(
      RegistryFileSchema,
      {
        version: 1,
        projects: [
          { name: 'demo', path: 'C:/Projects/demo', lastOpened: '2026-12-20T15:00:00Z' },
        ],
      },
      'registry.json',
    );
    expect(registry.projects).toHaveLength(1);

    const cfg = parseWithContext(GlobalConfigSchema, {}, 'config.json');
    expect(cfg.defaultPort).toBe(4321);
  });

  it('blocks path traversal in resolveScreenPath', () => {
    expect(() => resolveScreenPath('/proj/wf/screens', '../brand.json')).toThrow();
    expect(() => resolveScreenPath('/proj/wf/screens', '01-home.txt')).toThrow();
    expect(resolveScreenPath('/proj/wf/screens', '01-home.html')).toContain('01-home.html');
  });
});
