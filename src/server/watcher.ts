import fs from 'node:fs';

export interface WfWatcher {
  close: () => void;
}

/**
 * Watches `wfDir` recursively and invokes `onChange` (debounced) when files
 * change on disk, ignoring temporary atomic-write `.tmp` files.
 */
export function watchWfDir(
  wfDir: string,
  onChange: (filename: string | null) => void,
  debounceMs = 100,
): WfWatcher {
  let timer: NodeJS.Timeout | null = null;
  let lastFile: string | null = null;

  const watcher = fs.watch(wfDir, { recursive: true }, (_eventType, filename) => {
    const name = typeof filename === 'string' ? filename : null;
    if (name && name.endsWith('.tmp')) {
      return;
    }

    lastFile = name;
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      onChange(lastFile);
    }, debounceMs);
  });

  return {
    close: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      watcher.close();
    },
  };
}
