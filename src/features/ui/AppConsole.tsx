import { memo, useCallback, useState, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { getAppLogSnapshot, subscribeToAppLogs, type AppLogCategory, type AppLogEntry } from '@/appLog';
import { openInventoryTarget } from '@features/inventory/inventoryTarget';
import { findCharacter } from '@features/scene/characterConfig';
import { isSimId, SIMS_APPEARANCE, SIMS_LABELS } from '@features/scene/sims4/autonomy/simInfo';
import { getDebugPreset } from '@features/scene/store/debugPresets';
import { useIsMobile } from '@shared/hooks/useIsMobile';
import { TOOLBAR_BASE_CLASS, TOOLBAR_CLASS, TOOLBAR_BUTTON_CLASS } from '@features/scene/toolbarStyles';
import { Minimap } from '@features/scene/Minimap';
import { DevToolsGroups } from '@features/scene/DevToolsOverlay';
import { useDemoStore } from '@features/scene/demo/demoStore';
import { useAppIdle } from '@features/scene/idleState';
import { EnvironmentButton } from '@features/scene/EnvironmentButton';

// ── Palette de couleurs par tag ────────────────────────────────────────────
const TAG_COLORS: Record<string, string> = {
  system: '#4b5563',
  perf:   '#d97706',
  download: '#0284c7',
  error:  '#dc2626',
  robin:  '#ea580c',
};

function getTagColor(tag: string): string {
  const lower = tag.toLowerCase();
  if (TAG_COLORS[lower]) return TAG_COLORS[lower];
  if (lower.includes('point') || lower.includes('zone') || lower.includes('multi-actor') || lower.includes('combat')) return '#2563eb';
  return '#6b7280';
}

function getLogActor(id: string) {
  return isSimId(id) ? { name: SIMS_LABELS[id], ...SIMS_APPEARANCE[id] } : findCharacter(id);
}

const LOG_CATEGORY_LABELS: Record<AppLogCategory, string> = {
  anim: '🎬 Anim',
  'multi-actor': '👯 Multi-acteurs',
  nav: '🧭 Nav',
  object: '🪑 Objet',
  life: '💚 Vie',
  system: '⚙️ Système',
  perf: '⚡ Perf',
  download: '📥 Réseau',
};

const LOG_ROWS_PER_GROUP = 64;
const EMPTY_LOG_SNAPSHOT: readonly AppLogEntry[] = [];
const getEmptyLogSnapshot = () => EMPTY_LOG_SNAPSHOT;
const subscribeWhileHidden = () => () => {};

function subscribeToLogFrames(listener: () => void) {
  let frame: number | undefined;
  const unsubscribe = subscribeToAppLogs(() => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      listener();
    });
  });
  return () => {
    unsubscribe();
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
}

function getContrastTextColor(hexColor: string): string {
  const hex = hexColor.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16) || 0;
  const g = parseInt(hex.substring(2, 4), 16) || 0;
  const b = parseInt(hex.substring(4, 6), 16) || 0;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#1f2937' : '#ffffff';
}

/** État des panneaux partageable dans la query string, y compris les URL avec hash. */
function useUrlPanelToggle(key: 'minimap' | 'perfGraph') {
  const [visible, setVisible] = useState(() => {
    const { search, hash } = window.location;
    const query = search || (hash.includes('?') ? hash.slice(hash.indexOf('?')) : '');
    const params = new URLSearchParams(query);
    const value = params.get(key) ?? (key === 'perfGraph' && getDebugPreset(params)?.perfGraph ? '1' : null);
    return value === '1' || value === 'true';
  });

  useEffect(() => {
    const url = new URL(window.location.href);
    const hashQuery = !url.search && url.hash.includes('?');
    const separator = url.hash.indexOf('?');
    const params = hashQuery
      ? new URLSearchParams(url.hash.slice(separator + 1))
      : url.searchParams;
    if (!visible && !params.has(key)) return;
    params.set(key, visible ? '1' : '0');
    if (hashQuery) url.hash = `${url.hash.slice(0, separator)}?${params}`;
    window.history.replaceState(window.history.state, '', url);
  }, [key, visible]);

  return [visible, setVisible] as const;
}

interface ConsoleLogRowOptions {
  filteredActorId: string | undefined;
  onSelectActor: (id: string) => void;
}

const ConsoleLogRow = memo(function ConsoleLogRow({ entry, filteredActorId, onSelectActor }: ConsoleLogRowOptions & {
  entry: AppLogEntry;
}) {
  const { actors, animation, object, tag } = entry;
  const isSoloFilteredActor = actors.length === 1 && actors[0] === filteredActorId;
  const isSystemTag = tag.toLowerCase() === 'system';
  const tagColor = getTagColor(tag);
  return (
    <div
      className="app-console__row d-flex align-items-baseline gap-1 px-1 py-0.5 text-break lh-sm flex-shrink-0 flex-wrap"
    >
      <span
        className="font-monospace flex-shrink-0 user-select-none text-muted small"
        style={{ fontSize: '10px' }}
      >
        {formatTime(entry.timestamp)}
      </span>
      {!isSoloFilteredActor && (
        <span className="d-inline-flex align-items-center gap-0.5 flex-shrink-0">
          {actors.length === 0 ? (
            <span
              className="badge py-0 px-1 font-monospace"
              style={{ backgroundColor: `${tagColor}18`, color: tagColor, border: `1px solid ${tagColor}40` }}
            >
              {isSystemTag ? <><i className="bi bi-gear-fill me-1" aria-hidden="true" />sys</> : tag}
            </span>
          ) : actors.map((id, i) => {
            const actor = getLogActor(id);
            const color = actor?.color ?? getTagColor(id);
            const label = actor?.name ?? id;
            return (
              <span key={id}>
                {i > 0 && <span className="text-muted mx-0.5" style={{ fontSize: '8px' }}>+</span>}
                <button
                  type="button"
                  onClick={() => onSelectActor(id)}
                  title={`Filtrer les logs pour ${label}`}
                  className="badge py-0 px-1 font-monospace"
                  style={{ backgroundColor: `${color}18`, color, border: `1px solid ${color}40` }}
                >
                  {actor ? `${actor.emoji} ${label}` : label}
                </button>
              </span>
            );
          })}
        </span>
      )}
      <span className="badge bg-light text-secondary border py-0 px-1 font-monospace flex-shrink-0">
        {LOG_CATEGORY_LABELS[entry.category]}
      </span>
      {entry.action && (
        <span className="badge bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle py-0 px-1 font-monospace flex-shrink-0">
          {entry.action}
        </span>
      )}
      <span className="text-dark fw-normal">{entry.message}</span>
      {object && (
        <span className="d-inline-flex align-items-center gap-1 flex-shrink-0">
          <span
            className="user-select-all font-monospace bg-body-secondary text-dark border rounded px-1"
            title={object.label ? `Objet : ${object.label}` : `Objet ID : ${object.id}`}
          >
            {object.id}{object.slotId ? `:${object.slotId}` : ''}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-0 px-1 lh-1"
            onClick={(e) => {
              e.stopPropagation();
              openInventoryTarget({
                type: 'object',
                object: { ...object, actorId: object.actorId ?? actors[0] },
              });
            }}
            title={`Ouvrir l'objet "${object.label ?? object.id}" dans l'Inventaire`}
            aria-label={`Ouvrir l'objet ${object.id} dans l'inventaire`}
          >
            <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
          </button>
        </span>
      )}
      {animation && (
        <span className="d-inline-flex align-items-center gap-1 flex-shrink-0">
          <span
            className="user-select-all font-monospace bg-body-secondary text-dark border rounded px-1"
            title={animation.label ? `Animation : ${animation.label}` : `Animation ID : ${animation.id}`}
          >
            {animation.id}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger py-0 px-1 lh-1"
            onClick={(e) => {
              e.stopPropagation();
              openInventoryTarget({
                type: 'animation',
                animation: {
                  ...animation,
                  actorId: animation.actorId ?? actors[0],
                  partnerId: animation.partnerId ?? actors[1],
                },
              });
            }}
            title={`Ouvrir l'animation "${animation.label ?? animation.id}" dans Inventaire > Animations`}
            aria-label={`Ouvrir l'animation ${animation.id} dans Inventaire > Animations`}
          >
            <i className="bi bi-film" aria-hidden="true" />
          </button>
        </span>
      )}
    </div>
  );
});

const ConsoleLogGroup = memo(function ConsoleLogGroup({ entries, filteredActorId, onSelectActor }: ConsoleLogRowOptions & {
  entries: AppLogEntry[];
}) {
  return entries.map(entry => (
    <ConsoleLogRow key={entry.id} entry={entry} filteredActorId={filteredActorId} onSelectActor={onSelectActor} />
  ));
}, (previous, next) => previous.filteredActorId === next.filteredActorId
  && previous.onSelectActor === next.onSelectActor
  && previous.entries.length === next.entries.length
  && previous.entries.every((entry, index) => entry === next.entries[index]));

// ── Composant ──────────────────────────────────────────────────────────────
export function AppConsole({
  logActor,
  hidden = false,
  hideUI = false,
  showConsoleBar = true,
  topRightSlot,
  onToggleHideUI,
  onOpenInventory,
}: {
  logActor: { id: string; label: string };
  hidden?: boolean;
  hideUI?: boolean;
  showConsoleBar?: boolean;
  topRightSlot?: ReactNode;
  onToggleHideUI?: () => void;
  onOpenInventory?: () => void;
}) {
  const isMobile = useIsMobile();
  const isStackedTop = useIsMobile(480);
  const isIdle = useAppIdle();

  const [open, setOpen] = useState(false);
  const consoleVisible = open && !hidden && !hideUI;
  const logs = useSyncExternalStore(consoleVisible ? subscribeToLogFrames : subscribeWhileHidden,
    consoleVisible ? getAppLogSnapshot : getEmptyLogSnapshot);
  const [isPaused, setIsPaused] = useState(false);
  const [actorFilter, setActorFilter] = useState<'active' | { id: string } | null>(null);
  const filteredActorId = actorFilter === 'active' ? logActor.id : actorFilter?.id;
  const filteredActorLabel = filteredActorId && (getLogActor(filteredActorId)?.name ?? filteredActorId);
  const [categoryFilter, setCategoryFilter] = useState<'' | AppLogCategory>('');
  const [actionFilter, setActionFilter] = useState<string>('');
  const logAreaRef = useRef<HTMLDivElement>(null);
  const [bottomDockHeight, setBottomDockHeight] = useState(0);
  const [bottomDockWidth, setBottomDockWidth] = useState<number | null>(null);
  const [showMinimap, setShowMinimap] = useUrlPanelToggle('minimap');
  const [showPerf, setShowPerf] = useUrlPanelToggle('perfGraph');
  const demoMode = useDemoStore(state => state.demoMode);
  const [topBannerBottom, setTopBannerBottom] = useState(0);

  const toggleConsole = useCallback(() => {
    setIsPaused(true);
    setOpen(visible => !visible);
  }, []);

  useEffect(() => {
    const onToggleMinimap = () => setShowMinimap(v => !v);
    const onTogglePerf = () => setShowPerf(v => !v);
    document.addEventListener('toggle-minimap', onToggleMinimap);
    document.addEventListener('toggle-perf', onTogglePerf);
    document.addEventListener('toggle-console', toggleConsole);
    return () => {
      document.removeEventListener('toggle-minimap', onToggleMinimap);
      document.removeEventListener('toggle-perf', onTogglePerf);
      document.removeEventListener('toggle-console', toggleConsole);
    };
  }, [setShowMinimap, setShowPerf, toggleConsole]);

  // À l'ouverture, montrer les derniers messages même si le défilement est en pause.
  useLayoutEffect(() => {
    if (logAreaRef.current) logAreaRef.current.scrollTop = logAreaRef.current.scrollHeight;
  }, [consoleVisible, filteredActorId]);

  // Auto-scroll du panneau de logs si non en pause
  useEffect(() => {
    if (!isPaused && logAreaRef.current) {
      logAreaRef.current.scrollTop = logAreaRef.current.scrollHeight;
    }
  }, [logs, isPaused, filteredActorId, categoryFilter, actionFilter]);

  // Raccourci clavier 'B' : cycle ouvert → filtré → fermé
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.key === 'b' || e.key === 'B') {
        setIsPaused(true);
        if (!open) {
          setActorFilter(null);
          setOpen(true);
        } else if (!actorFilter) {
          setActorFilter('active');
        } else {
          setOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, actorFilter]);

  const availableActions = useMemo(() => (
    open ? Array.from(
      new Set(
        logs
          .filter(e => !categoryFilter || e.category === categoryFilter)
          .map(e => e.action)
          .filter((a): a is string => Boolean(a))
      )
    ).sort() : []
  ), [open, logs, categoryFilter]);

  const logGroups = useMemo(() => {
    const groups = new Map<number, AppLogEntry[]>();
    for (const entry of logs) {
      const isGlobalSystemLog = entry.actors.length === 0 && entry.tag.toLowerCase() === 'system';
      if (filteredActorId && !isGlobalSystemLog && !entry.actors.includes(filteredActorId)) continue;
      if (categoryFilter && entry.category !== categoryFilter) continue;
      if (actionFilter && entry.action !== actionFilter) continue;

      // IDs keep groups stable when the bounded history evicts its oldest entry.
      const key = Math.floor(entry.id / LOG_ROWS_PER_GROUP);
      const group = groups.get(key);
      if (group) group.push(entry);
      else groups.set(key, [entry]);
    }
    return [...groups];
  }, [logs, filteredActorId, categoryFilter, actionFilter]);

  // Réserver l'espace et aligner les dimensions/espacements sur le menu principal du bas.
  useLayoutEffect(() => {
    if (hidden) return;
    const updateBottomDockDims = () => {
      const bottomBar = document.querySelector<HTMLElement>('.view-control-bar-dock .view-control-bar')
        ?? document.querySelector<HTMLElement>('.view-control-bar-dock');
      if (bottomBar) {
        const rect = bottomBar.getBoundingClientRect();
        if (rect.width > 0) {
          setBottomDockWidth(Math.round(rect.width));
        }
        setBottomDockHeight(Math.max(0, window.innerHeight - rect.top));
      }
    };
    const targetElements = Array.from(document.querySelectorAll<HTMLElement>('.view-control-bar-dock, .view-control-bar-dock .view-control-bar'));
    const observer = new ResizeObserver(updateBottomDockDims);
    targetElements.forEach(el => observer.observe(el));
    window.addEventListener('resize', updateBottomDockDims);
    updateBottomDockDims();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateBottomDockDims);
    };
  }, [hidden, isMobile]);

  // Décaler la barre droite et le minigraphe Perf sous une bannière haute (ex. mode Démo).
  useLayoutEffect(() => {
    if (hidden) {
      setTopBannerBottom(0);
      return;
    }
    const banner = document.querySelector<HTMLElement>('[data-top-hud-banner]');
    if (!banner) {
      setTopBannerBottom(0);
      return;
    }
    const updateBannerBottom = () => {
      setTopBannerBottom(Math.ceil(banner.getBoundingClientRect().bottom));
    };
    const observer = new ResizeObserver(updateBannerBottom);
    observer.observe(banner);
    window.addEventListener('resize', updateBannerBottom);
    updateBannerBottom();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateBannerBottom);
    };
  }, [hidden, demoMode]);

  const selectLogActor = useCallback((id: string) => {
    setActorFilter({ id });
    setCategoryFilter('');
    setActionFilter('');
  }, []);

  if (hidden) return null;

  const availableHeight = topBannerBottom > 0
    ? `calc(100dvh - ${bottomDockHeight}px - ${topBannerBottom + 16}px)`
    : `calc(100dvh - ${bottomDockHeight}px - ${isStackedTop ? 'env(safe-area-inset-top) - 62px' : isMobile ? 'env(safe-area-inset-top) - 16px' : '32px'})`;
  const panelWidth = Math.min(bottomDockWidth ?? (isMobile ? 260 : 280), isMobile ? 260 : 280);
  const dockRightOffset = isMobile ? 8 : 12;
  const actorColor = getLogActor(filteredActorId ?? logActor.id)?.color ?? '#6c757d';
  const consoleClass = open ? `${TOOLBAR_BASE_CLASS} rounded-3 w-100 flex-column align-items-stretch` : TOOLBAR_CLASS;

  return (
    <div
      className="app-console position-fixed ui-panel-top d-flex flex-column align-items-end gap-1"
      style={{
        top: topBannerBottom > 0
          ? topBannerBottom + 8
          : isStackedTop
            ? 'calc(env(safe-area-inset-top) + 54px)'
            : isMobile
              ? 'calc(env(safe-area-inset-top) + 8px)'
              : 12,
        right: dockRightOffset,
        left: open && !hideUI ? (isMobile ? 8 : 288) : 'auto',
        maxHeight: availableHeight,
        maxWidth: `calc(100vw - ${dockRightOffset}px - 8px)`,
        zIndex: 1000,
        pointerEvents: 'none',
      }}
    >
      <div className={`d-flex flex-column align-items-end gap-1 mw-100 ${open && !hideUI ? 'w-100 flex-grow-1' : ''} ${hideUI ? 'd-none' : ''}`} style={{ minHeight: 0 }}>
      {/* Barre globale haut-droite : Plan 2D, Météo/Heure, Inventaire, Masquer UI */}
      <div
        className={`app-console__toolbar ${TOOLBAR_CLASS} flex-shrink-0 align-self-end`}
        style={{
          pointerEvents: 'auto',
          width: 'fit-content',
        }}
        role="toolbar"
        aria-label="Contrôles globaux"
      >
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${showMinimap ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
          onClick={() => setShowMinimap(v => !v)}
          title="Plan 2D (Touche M)"
          aria-expanded={showMinimap}
        >
          <i className="bi bi-map-fill" aria-hidden="true" />
        </button>

        <EnvironmentButton hideUI={hideUI} />

        {isIdle && (
          <span
            className="badge text-warning-emphasis bg-warning-subtle border border-warning-subtle py-1 px-2 fw-semibold user-select-none d-flex align-items-center gap-1"
            title="Application en veille (rendu 3D suspendu)"
          >
            <i className="bi bi-moon-stars-fill" aria-hidden="true" />
            <span>En veille</span>
          </span>
        )}

        {onOpenInventory && (
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary view-control-bar__outline--red`}
            onClick={onOpenInventory}
            title="Ouvrir l'inventaire (I) · Studio animations (Maj+I)"
            aria-label="Ouvrir l'inventaire (I)"
          >
            <i className="bi bi-box-seam-fill" aria-hidden="true" />
          </button>
        )}

        {onToggleHideUI && (
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
            onClick={onToggleHideUI}
            title={`${hideUI ? 'Afficher' : 'Masquer'} l'interface 2D (0)`}
            aria-label={`${hideUI ? 'Afficher' : 'Masquer'} l'interface 2D (0)`}
          >
            <i className={`bi ${hideUI ? 'bi-eye' : 'bi-eye-slash'}`} aria-hidden="true" />
          </button>
        )}
      </div>

      {topRightSlot}

      {(showConsoleBar || open) && (
      <div
        className={`${consoleClass} mw-100 overflow-hidden`}
        style={{
          pointerEvents: 'auto',
          ...(open ? { height: availableHeight, minHeight: 0 } : {}),
        }}
        role="region"
        aria-label="Console applicative"
      >
        <div
          className={`d-flex ${open ? 'flex-wrap flex-shrink-0' : 'flex-nowrap flex-grow-1 flex-shrink-1'} align-items-center justify-content-between gap-1 mw-100 user-select-none`}
          style={{ cursor: 'pointer', minWidth: 0 }}
          onClick={toggleConsole}
          title={open ? `Fermer la console (B) [${__COMMIT_HASH__}]` : `Ouvrir la console (B) [${__COMMIT_HASH__}]`}
        >
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} flex-shrink-0 ${open ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleConsole();
            }}
            title={open ? `Fermer la console (B) [${__COMMIT_HASH__}]` : `Ouvrir la console (B) [${__COMMIT_HASH__}]`}
            aria-expanded={open}
          >
            <i className="bi bi-terminal" aria-hidden="true" />
            <span>Console</span>
          </button>

          <div className={`d-flex align-items-center gap-1 flex-wrap ${open ? 'flex-shrink-1' : 'flex-shrink-0'} mw-100`} onClick={(e) => e.stopPropagation()}>
            {open && (
              <>
                <select
                  aria-label="Filtrer par catégorie de log"
                  className="form-select form-select-sm py-0 ps-1 pe-4 w-auto mw-100 small"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value as '' | AppLogCategory);
                    setActionFilter('');
                  }}
                  title="Filtrer les logs par catégorie"
                >
                  <option value="">Toutes cat.</option>
                  {(Object.entries(LOG_CATEGORY_LABELS) as [AppLogCategory, string][]).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>

                <select
                  aria-label="Filtrer par action de log"
                  className="form-select form-select-sm py-0 ps-1 pe-4 w-auto mw-100 small"
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  title="Filtrer les logs par action"
                >
                  <option value="">Toutes actions</option>
                  {availableActions.map(act => (
                    <option key={act} value={act}>{act}</option>
                  ))}
                </select>

                <button
                  type="button"
                  className={`${TOOLBAR_BUTTON_CLASS} ${actorFilter ? 'shadow-sm' : 'btn-outline-secondary'}`}
                  style={
                    actorFilter
                      ? { backgroundColor: actorColor, borderColor: actorColor, color: getContrastTextColor(actorColor) }
                      : { borderColor: actorColor, color: actorColor }
                  }
                  onClick={() => setActorFilter(actorFilter ? null : 'active')}
                  aria-pressed={actorFilter !== null}
                  title={actorFilter ? 'Afficher les logs de tous les Sims' : `Filtrer les logs pour ${logActor.label}`}
                >
                  {filteredActorLabel ? `✓ ${filteredActorLabel}` : 'Filtrer'}
                </button>

                <button
                  type="button"
                  className={`${TOOLBAR_BUTTON_CLASS} ${isPaused ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsPaused(p => !p);
                  }}
                  title={isPaused ? 'Reprendre le défilement' : 'Mettre le défilement en pause'}
                  aria-label={isPaused ? 'Reprendre le défilement' : 'Mettre le défilement en pause'}
                  aria-pressed={isPaused}
                >
                  <i className={`bi ${isPaused ? 'bi-play-fill' : 'bi-pause-fill'}`} aria-hidden="true" />
                </button>
              </>
            )}

            <button
              type="button"
              className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
              onClick={toggleConsole}
              title={open ? 'Fermer la console' : 'Ouvrir la console'}
              aria-label={open ? 'Fermer la console' : 'Ouvrir la console'}
            >
              {open ? '▼' : '▲'}
            </button>
          </div>
        </div>

        {open && (
          <div
            ref={logAreaRef}
            className="overflow-auto px-1 pt-1 d-flex flex-column gap-1 user-select-text bg-transparent flex-grow-1 border-top border-light-subtle"
            style={{ minHeight: 0, fontSize: '11px' }}
          >
            {logGroups.length === 0 && (
              <div className="text-muted fst-italic py-1 px-1">
                {filteredActorLabel
                  ? `Aucun log pour ${filteredActorLabel}…`
                  : 'En attente de logs…'}
              </div>
            )}
            {logGroups.map(([key, entries]) => (
              <ConsoleLogGroup key={key} entries={entries} filteredActorId={filteredActorId}
                onSelectActor={selectLogActor} />
            ))}
          </div>
        )}
      </div>
      )}

      {/* Panneaux empilés sous la barre globale */}
      {showMinimap && (
        <div
          className="glass-card shadow-lg rounded-2 p-1 align-self-end overflow-hidden"
          style={{
            pointerEvents: 'auto',
            width: `${panelWidth}px`,
            maxWidth: 'calc(100vw - 16px)',
          }}
        >
          <Minimap embedded showGroup={false} />
        </div>
      )}
      </div>

      {showPerf && (
        <div
          className="glass-card shadow-lg rounded-2 p-1 align-self-end overflow-hidden flex-shrink-0"
          style={{
            pointerEvents: 'auto',
            width: 190,
            maxWidth: 'calc(100vw - 16px)',
          }}
        >
          <DevToolsGroups Group={({ children }: any) => <>{children}</>} compact headerless />
        </div>
      )}
    </div>
  );
}
