import fs from 'node:fs';
import path from 'node:path';

export interface WfWatcher {
  close: () => void;
}

/**
 * Watches `wfDir` and `wfDir/screens` explicitly (avoiding Linux `recursive: true`
 * `inotify` gaps) and invokes `onChange` with all changed filenames in the
 * debounce window, ignoring temporary `.tmp` atomic-write files.
 */
export function watchWfDir(
  wfDir: string,
  onChange: (files: string[]) => void,
  debounceMs = 100,
): WfWatcher {
  let timer: NodeJS.Timeout | null = null;
  const pendingFiles = new Set<string>();
  const watchers: fs.FSWatcher[] = [];

  const scheduleFlush = (fileLabel: string) => {
    pendingFiles.add(fileLabel);
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      const files = Array.from(pendingFiles);
      pendingFiles.clear();
      onChange(files);
    }, debounceMs);
  };

  const attach = (dir: string, prefix: string) => {
    if (!fs.existsSync(dir)) return;
    const w = fs.watch(dir, { recursive: false }, (_eventType, filename) => {
      const name = typeof filename === 'string' ? filename : '';
      if (name.endsWith('.tmp')) {
        return;
      }
      const label = name ? (prefix ? `${prefix}/${name}` : name) : prefix || '*';
      scheduleFlush(label);
    });
    watchers.push(w);
  };

  attach(wfDir, '');
  attach(path.join(wfDir, 'screens'), 'screens');

  return {
    close: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      for (const w of watchers) {
        w.close();
      }
    },
  };
}
