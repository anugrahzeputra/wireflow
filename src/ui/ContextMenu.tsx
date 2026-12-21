import React, { useEffect } from 'react';

export interface ContextMenuState {
  clientX: number;
  clientY: number;
  screenHit?: {
    screen: string;
    x: number;
    y: number;
  };
}

interface ContextMenuProps {
  menu: ContextMenuState;
  mode: 'browse' | 'pan' | 'comment';
  onClose: () => void;
  onDropComment: (hit: { screen: string; x: number; y: number }) => void;
  onSelectMode: (mode: 'browse' | 'pan' | 'comment') => void;
  onResetView: () => void;
  onReloadScreens: () => void;
}

export function ContextMenu({
  menu,
  mode,
  onClose,
  onDropComment,
  onSelectMode,
  onResetView,
  onReloadScreens,
}: ContextMenuProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.wf-context-menu')) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [onClose]);

  const menuWidth = 210;
  const menuHeight = menu.screenHit ? 245 : 210;
  const left = Math.max(8, Math.min(menu.clientX, window.innerWidth - menuWidth - 8));
  const top = Math.max(8, Math.min(menu.clientY, window.innerHeight - menuHeight - 8));

  return (
    <div
      className="wf-context-menu"
      style={{ left, top, width: menuWidth }}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {menu.screenHit && (
        <>
          <button
            type="button"
            className="wf-context-item"
            onClick={() => {
              onDropComment(menu.screenHit!);
              onClose();
            }}
          >
            <span>Drop Comment Here</span>
            <kbd>C</kbd>
          </button>
          <div className="wf-context-sep" />
        </>
      )}

      <button
        type="button"
        className={`wf-context-item ${mode === 'browse' ? 'active' : ''}`}
        onClick={() => {
          onSelectMode('browse');
          onClose();
        }}
      >
        <span>Browse / Select</span>
        <kbd>V</kbd>
      </button>

      <button
        type="button"
        className={`wf-context-item ${mode === 'pan' ? 'active' : ''}`}
        onClick={() => {
          onSelectMode('pan');
          onClose();
        }}
      >
        <span>Hand / Pan</span>
        <kbd>H</kbd>
      </button>

      <button
        type="button"
        className={`wf-context-item ${mode === 'comment' ? 'active' : ''}`}
        onClick={() => {
          onSelectMode('comment');
          onClose();
        }}
      >
        <span>Comment Mode</span>
        <kbd>C</kbd>
      </button>

      <div className="wf-context-sep" />

      <button
        type="button"
        className="wf-context-item"
        onClick={() => {
          onResetView();
          onClose();
        }}
      >
        <span>Reset View</span>
      </button>

      <button
        type="button"
        className="wf-context-item"
        onClick={() => {
          onReloadScreens();
          onClose();
        }}
      >
        <span>Reload Screens</span>
      </button>
    </div>
  );
}
