import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BrainState,
  FlowScreen,
  WireframeComment,
  createComment,
  fetchBrainState,
  patchComment,
  saveFlows,
} from './api.js';
import { ContextMenu, ContextMenuState } from './ContextMenu.js';

type Mode = 'browse' | 'pan' | 'comment';
type SidebarTab = 'comments' | 'brand' | 'changelog';

interface DraftPin {
  screen: string;
  x: number;
  y: number;
}

interface DragState {
  type: 'pan' | 'frame' | 'marquee';
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
  isRightDrag?: boolean;
  rightTargetScreen?: { screen: string; x: number; y: number };
  screenOrigins?: Record<string, { x: number; y: number }>;
}

interface MarqueeBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

function mergeScreens(state: BrainState): FlowScreen[] {
  const byId = new Map(state.flows.screens.map((s) => [s.id, s]));
  const result: FlowScreen[] = [];
  let autoX = 40;

  for (const filename of state.screens) {
    const existing = byId.get(filename);
    if (existing) {
      result.push(existing);
      autoX = Math.max(autoX, existing.x + existing.width + 60);
    } else {
      result.push({
        id: filename,
        title: filename.replace(/\.html$/, ''),
        x: autoX,
        y: 40,
        width: 390,
        height: 844,
      });
      autoX += 450;
    }
  }
  return result;
}

export function App() {
  const [state, setState] = useState<BrainState | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [sseStatus, setSseStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('pan');
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [tab, setTab] = useState<SidebarTab>('comments');
  const [showResolved, setShowResolved] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftPin, setDraftPin] = useState<DraftPin | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [pan, setPan] = useState({ x: 24, y: 24 });
  const panRef = useRef(pan);
  panRef.current = pan;
  const [zoom, setZoom] = useState(0.85);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const screensRef = useRef<FlowScreen[]>([]);
  const [selectedScreens, setSelectedScreens] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [isDraggingFrame, setIsDraggingFrame] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const next = await fetchBrainState();
      setState(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadState();
    const es = new EventSource('/api/events');
    es.onopen = () => {
      setSseStatus('live');
      void loadState();
    };
    es.onerror = () => {
      setSseStatus('reconnecting');
    };
    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string) as { files?: string[] };
        const files = data.files ?? [];
        const needsIframeReload =
          files.length === 0 ||
          files.some(
            (f) => f === '*' || f.endsWith('.html') || f === 'brand.json',
          );
        if (needsIframeReload) {
          setReloadNonce((n) => n + 1);
        }
      } catch {
        setReloadNonce((n) => n + 1);
      }
      void loadState();
    };
    return () => {
      es.close();
    };
  }, [loadState]);

  const isTypingTarget = useCallback((target: EventTarget | null) => {
    if (!target || typeof target !== 'object') return false;
    const el = target as { tagName?: string; isContentEditable?: boolean };
    const tag = el.tagName?.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
  }, []);

  const handleShortcutKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'v') {
        setMode('browse');
        setDraftPin(null);
      } else if (key === 'h') {
        setMode('pan');
        setDraftPin(null);
        window.focus();
      } else if (key === 'c') {
        setMode('comment');
        window.focus();
      }
    },
    [isTypingTarget],
  );

  const handleShortcutKeyUp = useCallback((e: KeyboardEvent) => {
    if (e.code === 'Space') {
      setSpaceHeld(false);
    }
  }, []);

  useEffect(() => {
    const onBlur = () => setSpaceHeld(false);

    window.addEventListener('keydown', handleShortcutKeyDown);
    window.addEventListener('keyup', handleShortcutKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', handleShortcutKeyDown);
      window.removeEventListener('keyup', handleShortcutKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleShortcutKeyDown, handleShortcutKeyUp]);

  const effectiveMode: Mode = spaceHeld ? 'pan' : mode;

  const screens = useMemo(() => (state ? mergeScreens(state) : []), [state]);
  screensRef.current = screens;

  const openCount = useMemo(
    () => state?.comments.comments.filter((c) => c.status === 'open').length ?? 0,
    [state],
  );

  const visibleComments = useMemo(() => {
    if (!state) return [];
    return state.comments.comments.filter((c) => showResolved || c.status === 'open');
  }, [state, showResolved]);

  const handlePointerMoveGlobal = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const drag = dragRef.current;
      if (!drag) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.hypot(dx, dy) > 3) {
        drag.moved = true;
      }

      if (drag.type === 'pan') {
        if (drag.isRightDrag && !drag.moved) {
          return;
        }
        if (drag.isRightDrag) {
          setIsPanning((prev) => (prev ? prev : true));
        }
        setPan({ x: drag.originX + dx, y: drag.originY + dy });
        return;
      }

      if (drag.type === 'marquee') {
        const el = canvasRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const x1 = drag.startX - rect.left;
        const y1 = drag.startY - rect.top;
        const x2 = e.clientX - rect.left;
        const y2 = e.clientY - rect.top;
        const box: MarqueeBox = {
          left: Math.min(x1, x2),
          top: Math.min(y1, y2),
          width: Math.abs(x2 - x1),
          height: Math.abs(y2 - y1),
        };
        setMarquee(box);

        // Convert marquee screen-space box to stage coordinates
        const stageLeft = (box.left - pan.x) / zoom;
        const stageTop = (box.top - pan.y) / zoom;
        const stageRight = (box.left + box.width - pan.x) / zoom;
        const stageBottom = (box.top + box.height - pan.y) / zoom;

        setState((current) => {
          if (!current) return current;
          const hits = mergeScreens(current)
            .filter((s) => {
              const sRight = s.x + s.width;
              const sBottom = s.y + s.height + 32;
              return (
                s.x < stageRight &&
                sRight > stageLeft &&
                s.y < stageBottom &&
                sBottom > stageTop
              );
            })
            .map((s) => s.id);
          setSelectedScreens(hits);
          return current;
        });
        return;
      }

      if (drag.type === 'frame' && drag.screenOrigins) {
        const origins = drag.screenOrigins;
        const deltaX = Math.round(dx / zoom);
        const deltaY = Math.round(dy / zoom);
        setState((prev) => {
          if (!prev) return prev;
          const updatedScreens = mergeScreens(prev).map((s) => {
            const orig = origins[s.id];
            return orig ? { ...s, x: orig.x + deltaX, y: orig.y + deltaY } : s;
          });
          return {
            ...prev,
            flows: { ...prev.flows, screens: updatedScreens },
          };
        });
      }
    },
    [zoom, pan.x, pan.y],
  );

  const finishDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setIsPanning(false);
    setIsDraggingFrame(false);
    setMarquee(null);

    if (drag.isRightDrag && !drag.moved) {
      setContextMenu({
        clientX: drag.startX,
        clientY: drag.startY,
        screenHit: drag.rightTargetScreen,
      });
    }

    if (drag.type === 'frame' && drag.moved) {
      setState((current) => {
        if (current) {
          void saveFlows({
            version: 1,
            screens: mergeScreens(current),
            edges: current.flows.edges,
          }).catch((err) => {
            setError(err instanceof Error ? err.message : String(err));
          });
        }
        return current;
      });
    }
  }, []);

  const handleCanvasContextMenu = useCallback(
    (e: { target: EventTarget | null; preventDefault: () => void; stopPropagation?: () => void }) => {
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation?.();
    },
    [isTypingTarget],
  );

  useEffect(() => {
    window.addEventListener('pointermove', handlePointerMoveGlobal);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMoveGlobal);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [handlePointerMoveGlobal, finishDrag]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 0.002);

        setZoom((prevZoom) => {
          const nextZoom = Math.min(3, Math.max(0.2, Number((prevZoom * factor).toFixed(3))));
          const ratio = nextZoom / prevZoom;
          setPan((prevPan) => ({
            x: cursorX - (cursorX - prevPan.x) * ratio,
            y: cursorY - (cursorY - prevPan.y) * ratio,
          }));
          return nextZoom;
        });
      } else {
        e.preventDefault();
        setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [Boolean(state)]);

  const hitTestScreen = useCallback((clientX: number, clientY: number) => {
    const el = canvasRef.current;
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    const stageX = (clientX - rect.left - panRef.current.x) / zoomRef.current;
    const stageY = (clientY - rect.top - panRef.current.y) / zoomRef.current;

    for (let i = screensRef.current.length - 1; i >= 0; i--) {
      const s = screensRef.current[i];
      if (!s) continue;
      const bodyTop = s.y + 32;
      if (
        stageX >= s.x &&
        stageX <= s.x + s.width &&
        stageY >= bodyTop &&
        stageY <= bodyTop + s.height
      ) {
        return {
          screen: s.id,
          x: Number((((stageX - s.x) / s.width) * 100).toFixed(1)),
          y: Number((((stageY - bodyTop) / s.height) * 100).toFixed(1)),
        };
      }
    }
    return undefined;
  }, []);

  const startRightDragPan = useCallback(
    (clientX: number, clientY: number) => {
      setContextMenu(null);
      dragRef.current = {
        type: 'pan',
        startX: clientX,
        startY: clientY,
        originX: panRef.current.x,
        originY: panRef.current.y,
        moved: false,
        isRightDrag: true,
        rightTargetScreen: hitTestScreen(clientX, clientY),
      };
    },
    [hitTestScreen],
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setContextMenu(null);
    const isSecondaryClick = e.button === 2 || (e.button === 0 && e.ctrlKey);
    if (isSecondaryClick) {
      if (isTypingTarget(e.target)) return;
      startRightDragPan(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const isBackground =
      e.target === e.currentTarget ||
      target.classList.contains('wf-stage') ||
      target.classList.contains('wf-pan-overlay');
    if (!isBackground) {
      return;
    }

    if (effectiveMode === 'browse') {
      setSelectedScreens([]);
      dragRef.current = {
        type: 'marquee',
        startX: e.clientX,
        startY: e.clientY,
        originX: 0,
        originY: 0,
        moved: false,
      };
      return;
    }

    if (effectiveMode === 'pan') {
      dragRef.current = {
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        originX: pan.x,
        originY: pan.y,
        moved: false,
      };
      setIsPanning(true);
    }
  };

  const handleFrameHeaderPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    screen: FlowScreen,
  ) => {
    if (e.button === 2) {
      return;
    }
    e.stopPropagation();
    if (effectiveMode === 'pan') {
      dragRef.current = {
        type: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        originX: pan.x,
        originY: pan.y,
        moved: false,
      };
      setIsPanning(true);
      return;
    }

    let nextSelected = selectedScreens;
    if (e.shiftKey) {
      nextSelected = selectedScreens.includes(screen.id)
        ? selectedScreens.filter((id) => id !== screen.id)
        : [...selectedScreens, screen.id];
    } else if (!selectedScreens.includes(screen.id)) {
      nextSelected = [screen.id];
    }
    setSelectedScreens(nextSelected);

    const screenOrigins: Record<string, { x: number; y: number }> = {};
    for (const s of screens) {
      if (nextSelected.includes(s.id)) {
        screenOrigins[s.id] = { x: s.x, y: s.y };
      }
    }

    setIsDraggingFrame(true);
    dragRef.current = {
      type: 'frame',
      startX: e.clientX,
      startY: e.clientY,
      originX: screen.x,
      originY: screen.y,
      moved: false,
      screenOrigins,
    };
  };

  const handleOverlayClick = (
    e: React.MouseEvent<HTMLDivElement>,
    screenId: string,
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
    const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));
    setDraftPin({
      screen: screenId,
      x: Math.min(100, Math.max(0, x)),
      y: Math.min(100, Math.max(0, y)),
    });
    setDraftBody('');
  };

  const handleCreateComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPin || !draftBody.trim() || submitting) return;
    setSubmitting(true);
    try {
      const created = await createComment({
        screen: draftPin.screen,
        x: draftPin.x,
        y: draftPin.y,
        body: draftBody.trim(),
      });
      setDraftPin(null);
      setDraftBody('');
      setSelectedId(created.id);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (comment: WireframeComment) => {
    const nextStatus = comment.status === 'open' ? 'resolved' : 'open';
    try {
      await patchComment(comment.id, { status: nextStatus });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!state) {
    return (
      <div style={{ padding: 24 }}>
        {error ? `Error loading wireflow: ${error}` : 'Loading wireflow...'}
      </div>
    );
  }

  return (
    <div className="wf-shell">
      <header className="wf-topbar">
        <div className="wf-brand-title">
          <span>wireflow</span>
          <span style={{ color: '#94a3b8' }}>/</span>
          <span>{state.brand.name}</span>
          <span className="wf-badge">{screens.length} screens</span>
          <span className={`wf-badge ${openCount > 0 ? 'warn' : ''}`}>
            {openCount} open
          </span>
          <span
            className={`wf-live-pill ${sseStatus === 'reconnecting' ? 'reconnecting' : ''}`}
            title={`Live sync: ${sseStatus}`}
          >
            <span className="wf-live-dot" />
            {sseStatus === 'live' ? 'Live' : sseStatus === 'connecting' ? 'Connecting' : 'Reconnecting'}
          </span>
        </div>

        <div className="wf-controls">
          <button
            type="button"
            className="wf-btn"
            onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.1).toFixed(2))))}
          >
            -
          </button>
          <span style={{ minWidth: 44, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="wf-btn"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.1).toFixed(2))))}
          >
            +
          </button>
          <button
            type="button"
            className="wf-btn"
            onClick={() => {
              setPan({ x: 24, y: 24 });
              setZoom(0.85);
            }}
          >
            Reset
          </button>
        </div>
      </header>

      <div
        ref={canvasRef}
        className={`wf-canvas ${isPanning ? 'panning' : ''} ${
          effectiveMode === 'pan'
            ? 'pan-mode'
            : effectiveMode === 'comment'
              ? 'comment-mode'
              : ''
        }`}
        onPointerDown={handleCanvasPointerDown}
        onContextMenu={handleCanvasContextMenu}
      >
        <div
          className="wf-stage"
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
        >
          <svg className="wf-edges-svg">
            {state.flows.edges.map((edge, idx) => {
              const fromScreen = screens.find((s) => s.id === edge.from);
              const toScreen = screens.find((s) => s.id === edge.to);
              if (!fromScreen || !toScreen) return null;
              const x1 = fromScreen.x + fromScreen.width;
              const y1 = fromScreen.y + fromScreen.height / 2;
              const x2 = toScreen.x;
              const y2 = toScreen.y + toScreen.height / 2;
              const mx = (x1 + x2) / 2;
              const my = (y1 + y2) / 2;
              return (
                <g key={`${edge.from}-${edge.to}-${idx}`}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#60a5fa"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                  {edge.label && (
                    <text
                      x={mx}
                      y={my - 8}
                      fill="#93c5fd"
                      fontSize={12}
                      textAnchor="middle"
                    >
                      {edge.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {screens.map((screen) => {
            const screenComments = visibleComments.filter(
              (c) => c.screen === screen.id,
            );
            return (
              <div
                key={screen.id}
                className={`wf-frame ${
                  selectedScreens.includes(screen.id) ? 'selected' : ''
                }`}
                style={{
                  left: screen.x,
                  top: screen.y,
                  width: screen.width,
                }}
              >
                <div
                  className="wf-frame-header"
                  onPointerDown={(e) => handleFrameHeaderPointerDown(e, screen)}
                >
                  <span>{screen.title}</span>
                  <span style={{ color: '#94a3b8', fontWeight: 400 }}>{screen.id}</span>
                </div>

                <div className="wf-frame-body" style={{ height: screen.height }}>
                  <iframe
                    className="wf-frame-iframe"
                    title={screen.title}
                    src={`/api/screens/${encodeURIComponent(screen.id)}?v=${reloadNonce}`}
                    sandbox="allow-same-origin"
                    onLoad={(e) => {
                      try {
                        const iframe = e.currentTarget;
                        const doc = iframe.contentDocument;
                        const win = iframe.contentWindow;
                        if (!doc) return;

                        const mapIframePoint = (ev: { clientX: number; clientY: number }) => {
                          const rect = iframe.getBoundingClientRect();
                          const z = zoomRef.current;
                          return {
                            clientX: rect.left + ev.clientX * z,
                            clientY: rect.top + ev.clientY * z,
                          };
                        };

                        doc.addEventListener('keydown', handleShortcutKeyDown);
                        doc.addEventListener('keyup', handleShortcutKeyUp);
                        doc.addEventListener('pointerdown', (ev) => {
                          const isSecondary = ev.button === 2 || (ev.button === 0 && ev.ctrlKey);
                          if (isSecondary) {
                            if (isTypingTarget(ev.target)) return;
                            const pt = mapIframePoint(ev);
                            startRightDragPan(pt.clientX, pt.clientY);
                          }
                        });
                        doc.addEventListener('pointermove', (ev) => {
                          if (!dragRef.current?.isRightDrag) return;
                          handlePointerMoveGlobal(mapIframePoint(ev));
                        });
                        doc.addEventListener('pointerup', finishDrag);
                        doc.addEventListener('contextmenu', handleCanvasContextMenu, true);
                        win?.addEventListener('contextmenu', handleCanvasContextMenu, true);
                      } catch {
                        // Ignore cross-origin access errors if any.
                      }
                    }}
                  />

                  {effectiveMode === 'comment' && (
                    <div
                      className="wf-comment-overlay"
                      onClick={(e) => handleOverlayClick(e, screen.id)}
                    />
                  )}
                  {effectiveMode === 'pan' && <div className="wf-pan-overlay" />}
                  {(isDraggingFrame || isPanning || Boolean(marquee)) && (
                    <div className="wf-drag-shield" />
                  )}

                  {screenComments.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`wf-pin ${c.status} ${
                        selectedId === c.id ? 'selected' : ''
                      }`}
                      style={{ left: `${c.x}%`, top: `${c.y}%` }}
                      title={`${c.id}: ${c.body}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(c.id);
                        setTab('comments');
                      }}
                    >
                      {idx + 1}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          {draftPin && (() => {
            const targetScreen = screens.find((s) => s.id === draftPin.screen);
            if (!targetScreen) return null;
            const left = targetScreen.x + (draftPin.x / 100) * targetScreen.width + 8;
            const top = targetScreen.y + 32 + (draftPin.y / 100) * targetScreen.height + 8;
            return (
              <form
                className="wf-popover"
                style={{ left, top }}
                onSubmit={handleCreateComment}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <textarea
                  autoFocus
                  placeholder="Leave feedback for AI..."
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setDraftPin(null);
                    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void handleCreateComment(e);
                    }
                  }}
                />
                <div className="wf-popover-actions">
                  <button
                    type="button"
                    className="wf-btn"
                    onClick={() => setDraftPin(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="wf-btn active"
                    disabled={submitting || !draftBody.trim()}
                  >
                    {submitting ? 'Saving...' : 'Save Pin'}
                  </button>
                </div>
              </form>
            );
          })()}
        </div>

        {marquee && (
          <div
            className="wf-marquee"
            style={{
              left: marquee.left,
              top: marquee.top,
              width: marquee.width,
              height: marquee.height,
            }}
          />
        )}

        {contextMenu && (
          <ContextMenu
            menu={contextMenu}
            mode={effectiveMode}
            onClose={() => setContextMenu(null)}
            onDropComment={(hit) => {
              setMode('comment');
              setDraftPin(hit);
              setDraftBody('');
            }}
            onSelectMode={(next) => {
              setMode(next);
              if (next !== 'comment') {
                setDraftPin(null);
              }
            }}
            onResetView={() => {
              setPan({ x: 24, y: 24 });
              setZoom(0.85);
            }}
            onReloadScreens={() => {
              setReloadNonce((n) => n + 1);
              void loadState();
            }}
          />
        )}

        <nav
          className="wf-dock"
          aria-label="Canvas tools"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`wf-dock-btn ${effectiveMode === 'browse' ? 'active' : ''}`}
            title="Browse & interact with screens (V)"
            onClick={() => {
              setMode('browse');
              setDraftPin(null);
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 4l7.07 17 2.51-7.39L21 11.07z" />
            </svg>
            <span>Browse</span>
            <kbd className="wf-dock-kbd">V</kbd>
          </button>

          <button
            type="button"
            className={`wf-dock-btn ${effectiveMode === 'pan' ? 'active' : ''}`}
            title="Hand / pan canvas (H or hold Space)"
            onClick={() => {
              setMode('pan');
              setDraftPin(null);
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 11V6a2 2 0 0 0-4 0v4" />
              <path d="M14 10V4a2 2 0 0 0-4 0v6" />
              <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
              <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.3 16.8a2 2 0 0 1 2.8-2.8L8 15.8" />
            </svg>
            <span>Hand</span>
            <kbd className="wf-dock-kbd">H</kbd>
          </button>

          <button
            type="button"
            className={`wf-dock-btn ${effectiveMode === 'comment' ? 'active' : ''}`}
            title="Drop comment pin (C)"
            onClick={() => setMode('comment')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>Comment</span>
            <kbd className="wf-dock-kbd">C</kbd>
          </button>
        </nav>
      </div>

      <aside className="wf-sidebar">
        {error && <div className="wf-error-banner">{error}</div>}
        <div className="wf-tabs">
          <button
            type="button"
            className={`wf-tab ${tab === 'comments' ? 'active' : ''}`}
            onClick={() => setTab('comments')}
          >
            Comments ({openCount})
          </button>
          <button
            type="button"
            className={`wf-tab ${tab === 'brand' ? 'active' : ''}`}
            onClick={() => setTab('brand')}
          >
            Brand
          </button>
          <button
            type="button"
            className={`wf-tab ${tab === 'changelog' ? 'active' : ''}`}
            onClick={() => setTab('changelog')}
          >
            Changelog
          </button>
        </div>

        <div className="wf-sidebar-content">
          {tab === 'comments' && (
            <>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#94a3b8' }}>
                <input
                  type="checkbox"
                  checked={showResolved}
                  onChange={(e) => setShowResolved(e.target.checked)}
                />
                Show resolved comments
              </label>

              {visibleComments.length === 0 ? (
                <div className="wf-card" style={{ color: '#94a3b8' }}>
                  No {showResolved ? '' : 'open '}comments. Switch to Comment Mode and click any frame to drop a pin.
                </div>
              ) : (
                visibleComments.map((c) => (
                  <div
                    key={c.id}
                    className={`wf-card ${selectedId === c.id ? 'selected' : ''}`}
                    onClick={() => setSelectedId(c.id)}
                  >
                    <div className="wf-card-meta">
                      <span>
                        <strong>{c.id}</strong> · {c.screen}
                      </span>
                      <span>{c.status}</span>
                    </div>
                    <div style={{ marginBottom: 8 }}>{c.body}</div>
                    {c.resolutionNote && (
                      <div style={{ fontSize: 11, color: '#6ee7b7', marginBottom: 6 }}>
                        Resolved: {c.resolutionNote}
                      </div>
                    )}
                    <button
                      type="button"
                      className="wf-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleStatus(c);
                      }}
                    >
                      {c.status === 'open' ? 'Mark Resolved' : 'Reopen'}
                    </button>
                  </div>
                ))
              )}
            </>
          )}

          {tab === 'brand' && (
            <>
              <div className="wf-card">
                <div style={{ fontWeight: 600, marginBottom: 6 }}>{state.brand.name}</div>
                <div style={{ color: '#94a3b8', fontSize: 12 }}>
                  Font: {state.brand.typography.fontFamily}
                </div>
                {state.brand.notes && (
                  <div style={{ color: '#cbd5e1', marginTop: 6 }}>{state.brand.notes}</div>
                )}
              </div>

              <div className="wf-card">
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Colors</div>
                {Object.entries(state.brand.colors).map(([name, hex]) => (
                  <div key={name} className="wf-swatch-row">
                    <span>
                      --wf-color-{name} ({hex})
                    </span>
                    <span className="wf-swatch" style={{ background: hex }} />
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'changelog' && (
            <div className="wf-card">
              <pre className="wf-changelog-pre">
                {state.changelog || 'No changelog entries yet.'}
              </pre>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
