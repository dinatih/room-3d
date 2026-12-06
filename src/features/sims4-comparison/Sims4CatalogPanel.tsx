import { Sims4SourceFilter } from './Sims4SourceFilter';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  SIMS4_PREFIX_LABELS,
  resolveSims4DuoPartnerClip,
  sims4CatalogClipKey,
  sims4CatalogSearchText,
  type Sims4ActorPrefix,
  type Sims4CatalogClip,
} from './sims4Types';
import { useSims4Catalog } from './useSims4Catalog';

const PAGE_SIZE = 60;
const NO_IMPORTED_CLIPS: Sims4CatalogClip[] = [];

export interface Sims4CatalogPanelProps {
  activeClipKey: string | null;
  onSelectClip: (clip: Sims4CatalogClip) => void;
  onFilteredClipsChange?: (clips: Sims4CatalogClip[]) => void;
  hasObjectForClip?: (clip: Sims4CatalogClip) => boolean;
  compact?: boolean;
  initialPrefix?: Sims4ActorPrefix | 'all';
  importedClips?: Sims4CatalogClip[];
  listMaxHeight?: string;
}

export function Sims4CatalogPanel({
  activeClipKey,
  onSelectClip,
  onFilteredClipsChange,
  hasObjectForClip,
  compact = false,
  initialPrefix = 'a',
  importedClips = NO_IMPORTED_CLIPS,
  listMaxHeight,
}: Sims4CatalogPanelProps) {
  const { clips: eaClips, clipNames, prefixCounts: eaCounts, loading, error } = useSims4Catalog(true);
  const clips = useMemo(() => [...eaClips, ...importedClips], [eaClips, importedClips]);
  const prefixCounts = useMemo(() => {
    const counts = { ...eaCounts, all: eaCounts.all + importedClips.length };
    for (const clip of importedClips) counts[clip.prefix]++;
    return counts;
  }, [eaCounts, importedClips]);
  const [prefix, setPrefix] = useState(initialPrefix);
  const [source, setSource] = useState('all');
  const sources = useMemo(() => [...new Set(clips.map(clip => clip.source))].sort(), [clips]);
  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [hideShortPoses, setHideShortPoses] = useState<boolean>(true);
  const [onlyWithObject, setOnlyWithObject] = useState(false);
  const [page, setPage] = useState<number>(0);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRowRef = useRef<HTMLButtonElement>(null);

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of clips) {
      if (prefix !== 'all' && c.prefix !== prefix) continue;
      if (source !== 'all' && c.source !== source) continue;
      if (hideShortPoses && c.ticks <= 5) continue;
      if (onlyWithObject && hasObjectForClip && !hasObjectForClip(c)) continue;
      counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [clips, prefix, source, hideShortPoses, onlyWithObject, hasObjectForClip]);

  const filtered = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return clips.filter((c) => {
      if (prefix !== 'all' && c.prefix !== prefix) return false;
      if (source !== 'all' && c.source !== source) return false;
      if (category !== 'all' && c.category !== category) return false;
      if (prefix === 'a2a' && category === 'bed' &&
          resolveSims4DuoPartnerClip(c.name, name => clipNames.has(name)) === c.name) return false;
      if (hideShortPoses && c.ticks <= 5) return false;
      if (onlyWithObject && hasObjectForClip && !hasObjectForClip(c)) return false;
      if (tokens.length > 0) {
        const hay = sims4CatalogSearchText(c);
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [clips, clipNames, prefix, source, category, hideShortPoses, onlyWithObject, hasObjectForClip, search]);

  useEffect(() => {
    onFilteredClipsChange?.(filtered);
  }, [filtered, onFilteredClipsChange]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const activeIndex = filtered.findIndex(clip => sims4CatalogClipKey(clip) === activeClipKey);

  useLayoutEffect(() => {
    if (activeIndex >= 0) setPage(Math.floor(activeIndex / PAGE_SIZE));
  }, [activeClipKey, activeIndex]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const row = activeRowRef.current;
    if (!list || !row) return;
    const area = list.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < area.top) list.scrollTop += item.top - area.top;
    if (item.bottom > area.bottom) list.scrollTop += item.bottom - area.bottom;
  }, [activeClipKey, activeIndex, safePage, loading]);

  if (loading) {
    return (
      <div className="p-3 text-center small text-secondary">
        Chargement du catalogue Les Sims 4 (23 080 animations)…
      </div>
    );
  }

  if (error) {
    return <div className="alert alert-warning small mb-0">{error}</div>;
  }

  const visiblePrefixes = (['all', 'a', 'a2a', 'a2o'] as const).filter(
    (p) => p === 'all' || (prefixCounts[p] ?? 0) > 0
  );

  return (
    <div className="d-flex flex-column gap-2">
      <div className="d-flex flex-wrap gap-1 align-items-center">
        {visiblePrefixes.map((p) => (
          <button
            key={p}
            type="button"
            className={`btn btn-sm ${prefix === p ? 'btn-success' : 'btn-outline-secondary'}`}
            onClick={() => {
              setPrefix(p);
              setCategory('all');
              setPage(0);
            }}
          >
            {SIMS4_PREFIX_LABELS[p]}{' '}
            <span className="badge text-bg-light text-dark ms-1">{prefixCounts[p]}</span>
          </button>
        ))}
      </div>

      <Sims4SourceFilter sources={sources} value={source} onChange={value => {
        setSource(value);
        setCategory('all');
        setPage(0);
      }} />
      <div className="row g-2 align-items-center">
        <div className={compact ? 'col-12 col-sm-6' : 'col-12 col-md-5'}>
          <input
            type="search"
            className="form-control form-control-sm"
            placeholder="Rechercher (ex: dance, walk, hug, guitar, cry)…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
          />
        </div>
        <div className={compact ? 'col-12 col-sm-6' : 'col-12 col-md-4'}>
          <select
            aria-label="Sous-catégorie Sims 4"
            className="form-select form-select-sm"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">Toutes les sous-catégories ({availableCategories.length})</option>
            {availableCategories.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name} ({cat.count})
              </option>
            ))}
          </select>
        </div>
        <div className={compact ? 'col-12 d-flex flex-wrap gap-3' : 'col-12 col-md-3 d-flex flex-wrap gap-3'}>
          <label className="form-check-label small d-inline-flex align-items-center gap-1">
            <input
              type="checkbox"
              className="form-check-input mt-0"
              checked={hideShortPoses}
              onChange={(e) => {
                setHideShortPoses(e.target.checked);
                setPage(0);
              }}
            />
            Masquer poses ≤ 5 ticks
          </label>
          {hasObjectForClip && (
            <label
              className="form-check-label small d-inline-flex align-items-center gap-1"
              title="Filtrer uniquement les animations ayant un objet 3D extrait (lit, guitare, douche, piano…)"
            >
              <input
                type="checkbox"
                className="form-check-input mt-0"
                checked={onlyWithObject}
                onChange={(e) => {
                  setOnlyWithObject(e.target.checked);
                  setPage(0);
                }}
              />
              Avec objet 3D
            </label>
          )}
        </div>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-secondary">
        <span>
          <strong>{filtered.length.toLocaleString('fr-FR')}</strong> animation{filtered.length > 1 ? 's' : ''} affichée{filtered.length > 1 ? 's' : ''}
        </span>
        <div className="d-flex align-items-center gap-1">
          <button
            type="button"
            className="btn btn-sm btn-warning text-dark fw-semibold"
            disabled={filtered.length === 0}
            onClick={() => {
              if (filtered.length === 0) return;
              const pick = filtered[Math.floor(Math.random() * filtered.length)];
              onSelectClip(pick);
            }}
            title="Choisir une animation aléatoire parmi la sélection"
          >
            <i className="bi bi-shuffle me-1" aria-hidden="true" />
            Aléatoire
          </button>
          <div className="btn-group btn-group-sm">
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Préc.
          </button>
          <span className="btn btn-outline-secondary disabled font-monospace">
            {safePage + 1} / {pageCount}
          </span>
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          >
            Suiv.
          </button>
          </div>
        </div>
      </div>

      <div
        ref={listRef}
        className="list-group overflow-auto border rounded"
        style={{ maxHeight: listMaxHeight ?? (compact ? '34vh' : '220px') }}
      >
        {pageItems.length === 0 ? (
          <div className="p-3 text-center small text-secondary">
            Aucune animation ne correspond à ces filtres.
          </div>
        ) : (
          pageItems.map((clip) => {
            const key = sims4CatalogClipKey(clip);
            const active = activeClipKey === key;
            const hasObj = hasObjectForClip ? hasObjectForClip(clip) : false;
            return (
              <button
                key={key}
                ref={active ? activeRowRef : null}
                aria-current={active ? 'true' : undefined}
                type="button"
                className={`list-group-item list-group-item-action py-1 px-2 d-flex justify-content-between align-items-center gap-2 small ${
                  active ? 'active' : ''
                }`}
                onClick={() => onSelectClip(clip)}
              >
                <span className="font-monospace text-truncate" title={clip.displayName ?? clip.name}>
                  {clip.displayName ?? clip.name}
                </span>
                <span className="d-inline-flex align-items-center gap-1 flex-shrink-0">
                  {hasObj && (
                    <span
                      className={`badge ${active ? 'text-bg-success' : 'text-bg-info text-dark'}`}
                      title="Objet 3D Sims 4 disponible"
                    >
                      3D
                    </span>
                  )}
                  <span className={`badge ${active ? 'text-bg-light text-dark' : 'text-bg-secondary'}`}>
                    {clip.category}
                  </span>
                  <span className={`badge font-monospace ${active ? 'text-bg-warning text-dark' : 'text-bg-dark'}`}>
                    {clip.duration.toFixed(2)} s
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
