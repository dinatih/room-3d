import { Sims4SourceFilter } from './Sims4SourceFilter';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  SIMS4_PREFIX_LABELS,
  resolveSims4PartnerClip,
  sims4CatalogClipKey,
  sims4CatalogSearchText,
  type Sims4ActorPrefix,
  type Sims4CatalogClip,
} from './sims4Types';
import {
  SIMS4_TAG_META,
  SIMS4_TAG_ORDER,
  buildSims4ClipTagMap,
  type Sims4TagId,
} from './sims4Tags';
import { useSims4Catalog } from './useSims4Catalog';
import { Sims4FavoriteButton, Sims4ToDeleteButton } from './Sims4FavoriteButton';
import { useSims4Favorites, useSims4ToDelete } from './sims4Favorites';

const PAGE_SIZE = 60;
const NO_IMPORTED_CLIPS: Sims4CatalogClip[] = [];

export interface Sims4CatalogPanelProps {
  activeClipKey: string | null;
  onSelectClip: (clip: Sims4CatalogClip) => void;
  onFilteredClipsChange?: (clips: Sims4CatalogClip[]) => void;
  hasObjectForClip?: (clip: Sims4CatalogClip) => boolean;
  compact?: boolean;
  initialPrefix?: Sims4ActorPrefix | 'all';
  source?: string;
  onSourceChange?: (source: string) => void;
  category?: string;
  onCategoryChange?: (category: string) => void;
  tags?: Sims4TagId[];
  onTagsChange?: (tags: Sims4TagId[]) => void;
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
  source: controlledSource,
  onSourceChange,
  category: controlledCategory,
  onCategoryChange,
  tags: controlledTags,
  onTagsChange,
  importedClips = NO_IMPORTED_CLIPS,
  listMaxHeight,
}: Sims4CatalogPanelProps) {
  const { clips: eaClips, clipNames, multiActorPairs, prefixCounts: eaCounts, loading, error } = useSims4Catalog(true);
  const clips = useMemo(() => [...eaClips, ...importedClips], [eaClips, importedClips]);
  const prefixCounts = useMemo(() => {
    const counts = { ...eaCounts, all: eaCounts.all + importedClips.length };
    for (const clip of importedClips) counts[clip.prefix]++;
    return counts;
  }, [eaCounts, importedClips]);
  const [prefix, setPrefix] = useState(initialPrefix);
  const [localSource, setLocalSource] = useState('all');
  const source = controlledSource ?? localSource;
  const setSource = onSourceChange ?? setLocalSource;
  const sources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const clip of clips) {
      if (prefix !== 'all' && clip.prefix !== prefix) continue;
      counts.set(clip.source, (counts.get(clip.source) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [clips, prefix]);
  const [localCategory, setLocalCategory] = useState<string>('all');
  const category = controlledCategory ?? localCategory;
  const setCategory = onCategoryChange ?? setLocalCategory;
  const [localTags, setLocalTags] = useState<Sims4TagId[]>([]);
  const selectedTags = controlledTags ?? localTags;
  const setSelectedTags = onTagsChange ?? setLocalTags;
  const [search, setSearch] = useState<string>('');
  const [onlyWithObject, setOnlyWithObject] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyToDelete, setOnlyToDelete] = useState(false);
  const { favorites, toggleFavorite } = useSims4Favorites();
  const { toDelete, toggleToDelete } = useSims4ToDelete();
  const [page, setPage] = useState<number>(0);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);

  const clipTagsMap = useMemo(() => buildSims4ClipTagMap(clips), [clips]);

  const toggleTag = (tag: Sims4TagId) => {
    const next = selectedTags.includes(tag)
      ? selectedTags.filter((item) => item !== tag)
      : [...selectedTags, tag];
    setSelectedTags(next);
    setPage(0);
  };

  const favoriteCount = useMemo(
    () => clips.reduce((count, clip) => count + (favorites.has(sims4CatalogClipKey(clip)) ? 1 : 0), 0),
    [clips, favorites]
  );
  const toDeleteCount = useMemo(
    () => clips.reduce((count, clip) => count + (toDelete.has(sims4CatalogClipKey(clip)) ? 1 : 0), 0),
    [clips, toDelete]
  );

  const baseFiltered = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return clips.filter((c) => {
      const clipKey = sims4CatalogClipKey(c);
      if (prefix !== 'all' && c.prefix !== prefix) return false;
      if (source !== 'all' && c.source !== source) return false;
      if (onlyWithObject && hasObjectForClip && !hasObjectForClip(c)) return false;
      if (onlyFavorites && !favorites.has(clipKey)) return false;
      if (onlyToDelete && !toDelete.has(clipKey)) return false;
      if (tokens.length > 0) {
        const hay = sims4CatalogSearchText(c);
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }, [clips, prefix, source, onlyWithObject, hasObjectForClip, onlyFavorites, favorites, onlyToDelete, toDelete, search]);

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of clips) {
      const clipKey = sims4CatalogClipKey(c);
      if (prefix !== 'all' && c.prefix !== prefix) continue;
      if (source !== 'all' && c.source !== source) continue;
      if (onlyWithObject && hasObjectForClip && !hasObjectForClip(c)) continue;
      if (onlyFavorites && !favorites.has(clipKey)) continue;
      if (onlyToDelete && !toDelete.has(clipKey)) continue;
      if (selectedTags.length > 0) {
        const tags = clipTagsMap.get(c) ?? [];
        if (!selectedTags.every((t) => tags.includes(t))) continue;
      }
      counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [clips, clipTagsMap, prefix, source, selectedTags, onlyWithObject, hasObjectForClip, onlyFavorites, favorites, onlyToDelete, toDelete]);

  const filtered = useMemo(() => {
    return baseFiltered.filter((c) => {
      if (category !== 'all' && c.category !== category) return false;
      if (prefix === 'a2a' && category === 'bed' &&
          !resolveSims4PartnerClip(c.name, name => clipNames.has(name), multiActorPairs)) return false;
      if (selectedTags.length > 0) {
        const tags = clipTagsMap.get(c) ?? [];
        if (!selectedTags.every((t) => tags.includes(t))) return false;
      }
      return true;
    });
  }, [baseFiltered, clipTagsMap, clipNames, multiActorPairs, prefix, category, selectedTags]);

  const tagCounts = useMemo(() => {
    const counts: Record<Sims4TagId, number> = {
      seated: 0,
      discussion: 0,
      woohoo: 0,
      lying: 0,
      cleaning: 0,
      object: 0,
      dance: 0,
    };
    for (const c of baseFiltered) {
      if (category !== 'all' && c.category !== category) continue;
      if (prefix === 'a2a' && category === 'bed' &&
          !resolveSims4PartnerClip(c.name, name => clipNames.has(name), multiActorPairs)) continue;
      const tags = clipTagsMap.get(c) ?? [];
      if (selectedTags.length > 0 && !selectedTags.every((t) => tags.includes(t))) continue;
      for (const tag of tags) counts[tag]++;
    }
    return counts;
  }, [baseFiltered, clipTagsMap, clipNames, multiActorPairs, prefix, category, selectedTags]);

  useEffect(() => {
    onFilteredClipsChange?.(filtered);
  }, [filtered, onFilteredClipsChange]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const activeClip = useMemo(
    () => (activeClipKey ? clips.find((clip) => sims4CatalogClipKey(clip) === activeClipKey) ?? null : null),
    [clips, activeClipKey]
  );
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

      <div className="d-flex flex-wrap gap-1 align-items-center" role="group" aria-label="Tags d’animations">
        {SIMS4_TAG_ORDER.map((tagId) => {
          const meta = SIMS4_TAG_META[tagId];
          const isSelected = selectedTags.includes(tagId);
          const count = tagCounts[tagId];
          return (
            <button
              key={tagId}
              type="button"
              aria-pressed={isSelected}
              title={meta.description}
              disabled={!isSelected && count === 0}
              className={`btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1 ${
                isSelected ? meta.activeButtonClass : meta.inactiveButtonClass
              }`}
              onClick={() => toggleTag(tagId)}
            >
              <i className={`bi ${meta.icon}`} aria-hidden="true" />
              <span>{meta.shortLabel}</span>
              <span className={`badge rounded-pill ${isSelected ? 'text-bg-light text-dark' : 'bg-secondary-subtle text-dark'}`}>
                {count}
              </span>
            </button>
          );
        })}
        {selectedTags.length > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-link text-decoration-none py-0 px-1 small"
            onClick={() => {
              setSelectedTags([]);
              setPage(0);
            }}
          >
            Réinitialiser
          </button>
        )}
      </div>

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
          <label
            className="form-check-label small d-inline-flex align-items-center gap-1"
            title="Afficher uniquement les animations mises en favoris"
          >
            <input
              type="checkbox"
              className="form-check-input mt-0"
              checked={onlyFavorites}
              onChange={(e) => {
                setOnlyFavorites(e.target.checked);
                setPage(0);
              }}
            />
            <i
              className={`bi ${onlyFavorites ? 'bi-star-fill' : 'bi-star'} text-warning`}
              aria-hidden="true"
            />
            Favoris ({favoriteCount})
          </label>
          <label
            className="form-check-label small d-inline-flex align-items-center gap-1"
            title="Afficher uniquement les animations marquées « To delete »"
          >
            <input
              type="checkbox"
              className="form-check-input mt-0"
              checked={onlyToDelete}
              onChange={(e) => {
                setOnlyToDelete(e.target.checked);
                setPage(0);
              }}
            />
            <i
              className={`bi ${onlyToDelete ? 'bi-trash-fill' : 'bi-trash'} text-danger`}
              aria-hidden="true"
            />
            To delete ({toDeleteCount})
          </label>
        </div>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-secondary">
        <div className="d-flex flex-column overflow-hidden">
          <span>
            <strong>{filtered.length.toLocaleString('fr-FR')}</strong> animation{filtered.length > 1 ? 's' : ''} affichée{filtered.length > 1 ? 's' : ''}
          </span>
          {activeClip && (
            <span
              className="text-truncate font-monospace"
              title={`${activeClip.displayName ?? activeClip.name} · ${activeClip.source}`}
            >
              {activeClip.displayName ?? activeClip.name} · {activeClip.source}
            </span>
          )}
        </div>
        <div className="d-flex align-items-center gap-1 flex-shrink-0">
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
            const isFavorite = favorites.has(key);
            const isToDelete = toDelete.has(key);
            const clipLabel = clip.displayName ?? clip.name;
            return (
              <div
                key={key}
                ref={active ? activeRowRef : null}
                aria-current={active ? 'true' : undefined}
                className={`list-group-item list-group-item-action p-0 d-flex align-items-stretch ${
                  active ? 'active' : ''
                }`}
              >
                <Sims4FavoriteButton
                  active={isFavorite}
                  label={clipLabel}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isFavorite ? 'text-warning' : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleFavorite(key)}
                />
                <Sims4ToDeleteButton
                  active={isToDelete}
                  label={clipLabel}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isToDelete ? (active ? 'bg-danger text-white' : 'text-danger') : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleToDelete(key)}
                />
                <button
                  type="button"
                  className="btn btn-sm border-0 rounded-0 py-1 pe-2 ps-1 d-flex justify-content-between align-items-center gap-2 flex-grow-1 overflow-hidden text-start text-reset"
                  onClick={() => onSelectClip(clip)}
                >
                  <span className="font-monospace text-truncate" title={clipLabel}>
                    {clipLabel}
                  </span>
                  <span className="d-inline-flex align-items-center gap-1 flex-shrink-0">
                    {(clipTagsMap.get(clip) ?? []).map((tagId) => {
                      const meta = SIMS4_TAG_META[tagId];
                      return (
                        <span
                          key={tagId}
                          className={`badge ${active ? 'text-bg-light text-dark' : meta.badgeClass}`}
                          title={meta.description}
                        >
                          <i className={`bi ${meta.icon} me-1`} aria-hidden="true" />
                          {meta.shortLabel}
                        </span>
                      );
                    })}
                    {hasObj && (
                      <span
                        className={`badge ${active ? 'text-bg-success' : 'text-bg-info text-dark'}`}
                        title="Objet 3D Sims 4 disponible"
                      >
                        3D
                      </span>
                    )}
                    <span className={`badge ${active ? 'border border-light text-light' : 'text-bg-light text-secondary border'}`}>
                      {clip.category}
                    </span>
                    <span className={`badge font-monospace ${active ? 'text-bg-warning text-dark' : 'text-bg-dark'}`}>
                      {clip.duration.toFixed(2)} s
                    </span>
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
