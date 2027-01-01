import { groupSims4CatalogClips } from './sims4MultiActors';
import { Sims4SourceFilter } from './Sims4SourceFilter';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  SIMS4_PREFIX_LABELS,
  resolveSims4PartnerClip,
  sims4CatalogClipKey,
  sims4CatalogSearchText,
  type Sims4ActorPrefix,
  type Sims4CatalogClip,
} from './sims4Types';
import {
  buildSims4ClipTagMap,
  countSims4Tags,
  type Sims4TagId,
} from './sims4Tags';
import { Sims4ClipRowContent, Sims4TagFilter } from './Sims4TagFilter';
import { useSims4Catalog } from './useSims4Catalog';
import { Sims4AnomalyButton, Sims4FavoriteButton, Sims4ToDeleteButton } from './Sims4FavoriteButton';
import { useSims4Anomalies, useSims4Favorites, useSims4ToDelete } from './sims4Favorites';
import { getPlayableAudioClipSet, loadSims4AudioManifest } from './sims4Audio';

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
  onSelectFirstClip?: (clip: Sims4CatalogClip) => void;
  category?: string;
  onCategoryChange?: (category: string) => void;
  tags?: Sims4TagId[];
  onTagsChange?: (tags: Sims4TagId[]) => void;
  search?: string;
  onSearchChange?: (search: string) => void;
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
  onSelectFirstClip,
  category: controlledCategory,
  onCategoryChange,
  tags: controlledTags,
  onTagsChange,
  search: controlledSearch,
  onSearchChange,
  importedClips = NO_IMPORTED_CLIPS,
  listMaxHeight,
}: Sims4CatalogPanelProps) {
  const { clips: eaClips, clipNames, multiActorPairs, clipObjects, loading, error } = useSims4Catalog(true);
  const { clips, partnerByLead } = useMemo(
    () => groupSims4CatalogClips([...eaClips, ...importedClips].filter(clip => !clip.name.includes('_curtain')), clipNames, multiActorPairs),
    [eaClips, importedClips, clipNames, multiActorPairs]
  );
  const prefixCounts = useMemo(() => {
    const counts: Record<Sims4ActorPrefix | 'all', number> = {
      all: clips.length,
      a: 0,
      a2a: 0,
      a2o: 0,
    };
    for (const clip of clips) counts[clip.prefix]++;
    return counts;
  }, [clips]);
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
  const [localSearch, setLocalSearch] = useState<string>('');
  const search = controlledSearch ?? localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;
  const [onlyWithObject, setOnlyWithObject] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyToDelete, setOnlyToDelete] = useState(false);
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const { favorites, toggleFavorite } = useSims4Favorites();
  const { toDelete, toggleToDelete } = useSims4ToDelete();
  const { anomalies, toggleAnomaly } = useSims4Anomalies();
  const [page, setPage] = useState<number>(0);
  const [audioClipSet, setAudioClipSet] = useState<ReadonlySet<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const activeRowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    void loadSims4AudioManifest().then(manifest => {
      if (!active || !manifest) return;
      setAudioClipSet(getPlayableAudioClipSet(manifest));
    });
    return () => { active = false; };
  }, []);

  const clipTagsMap = useMemo(
    () =>
      buildSims4ClipTagMap(clips, (clip) => {
        const hasPartner =
          partnerByLead.has(clip.name) ||
          (clip.sceneId !== undefined && clip.prefix === 'a2a');
        const objectKeys = clipObjects[clip.name];
        const propCount = clip.propCount ?? 0;
        const objectCount = (objectKeys?.length ?? (hasObjectForClip?.(clip) ? 1 : 0)) + propCount;
        const hasAudio = audioClipSet.has(clip.name) || Boolean(clip.actorClipNames?.some(name => audioClipSet.has(name)));
        return { hasPartner, objectCount, objectKeys, hasSceneProps: propCount > 0, hasAudio };
      }),
    [clips, partnerByLead, clipObjects, hasObjectForClip, audioClipSet]
  );

  const isClipMarked = useCallback(
    (clip: Sims4CatalogClip, set: ReadonlySet<string>) => {
      const key = sims4CatalogClipKey(clip);
      const partner = partnerByLead.get(clip.name);
      return set.has(key) || (partner ? set.has(partner) : false);
    },
    [partnerByLead]
  );

  const toggleClipMark = useCallback(
    (clip: Sims4CatalogClip, set: ReadonlySet<string>, toggle: (k: string) => void) => {
      const key = sims4CatalogClipKey(clip);
      const partner = partnerByLead.get(clip.name);
      const keys = partner ? [key, partner] : [key];
      const activeKeys = keys.filter((k) => set.has(k));
      if (activeKeys.length > 0) {
        for (const k of activeKeys) toggle(k);
      } else {
        toggle(key);
      }
    },
    [partnerByLead]
  );

  const favoriteCount = useMemo(
    () => clips.reduce((count, clip) => count + (isClipMarked(clip, favorites) ? 1 : 0), 0),
    [clips, favorites, isClipMarked]
  );
  const toDeleteCount = useMemo(
    () => clips.reduce((count, clip) => count + (isClipMarked(clip, toDelete) ? 1 : 0), 0),
    [clips, toDelete, isClipMarked]
  );
  const anomalyCount = useMemo(
    () => clips.reduce((count, clip) => count + (isClipMarked(clip, anomalies) ? 1 : 0), 0),
    [clips, anomalies, isClipMarked]
  );

  const matchesClipBase = useCallback(
    (c: Sims4CatalogClip, tokens: readonly string[]) => {
      if (prefix !== 'all' && c.prefix !== prefix) return false;
      if (onlyWithObject && hasObjectForClip && !hasObjectForClip(c)) return false;
      if (onlyFavorites && !isClipMarked(c, favorites)) return false;
      if (onlyToDelete && !isClipMarked(c, toDelete)) return false;
      if (onlyAnomalies && !isClipMarked(c, anomalies)) return false;
      if (tokens.length > 0) {
        const hay = sims4CatalogSearchText(c);
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    },
    [prefix, onlyWithObject, hasObjectForClip, onlyFavorites, favorites, onlyToDelete, toDelete, onlyAnomalies, anomalies, isClipMarked]
  );

  const matchingClips = useMemo(() => {
    const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return clips.filter((c) => matchesClipBase(c, tokens));
  }, [clips, matchesClipBase, search]);

  const baseFiltered = useMemo(
    () => source === 'all' ? matchingClips : matchingClips.filter(clip => clip.source === source),
    [matchingClips, source]
  );

  const matchesSelectedTags = useCallback(
    (clip: Sims4CatalogClip) => selectedTags.every(tag => clipTagsMap.get(clip)?.includes(tag)),
    [selectedTags, clipTagsMap]
  );

  const matchesCategory = useCallback(
    (clip: Sims4CatalogClip, cat: string) => {
      if (cat !== 'all' && clip.category !== cat) return false;
      if (prefix === 'a2a' && cat === 'bed' &&
          !resolveSims4PartnerClip(clip.name, name => clipNames.has(name), multiActorPairs)) return false;
      return true;
    },
    [prefix, clipNames, multiActorPairs]
  );

  const selectFirstClip = (
    nextSource: string,
    nextCategory: string,
    nextTags: readonly Sims4TagId[],
    nextSearch = search,
  ) => {
    if (!onSelectFirstClip) return;
    const sameSearch = nextSearch === search;
    const tokens = sameSearch ? [] : nextSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const pool = sameSearch ? matchingClips : clips;
    const first = pool.find((clip) => {
      if (!sameSearch && !matchesClipBase(clip, tokens)) return false;
      if (nextSource !== 'all' && clip.source !== nextSource) return false;
      if (!matchesCategory(clip, nextCategory)) return false;
      const tags = clipTagsMap.get(clip);
      return nextTags.every(tag => tags?.includes(tag));
    });
    if (
      first &&
      sims4CatalogClipKey(first) !== activeClipKey &&
      partnerByLead.get(first.name) !== activeClipKey
    ) {
      onSelectFirstClip(first);
    }
  };

  const toggleTag = (tag: Sims4TagId) => {
    const next = selectedTags.includes(tag)
      ? selectedTags.filter((item) => item !== tag)
      : [...selectedTags, tag];
    setSelectedTags(next);
    setPage(0);
    selectFirstClip(source, category, next);
  };

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of clips) {
      if (prefix !== 'all' && c.prefix !== prefix) continue;
      if (source !== 'all' && c.source !== source) continue;
      if (onlyWithObject && hasObjectForClip && !hasObjectForClip(c)) continue;
      if (onlyFavorites && !isClipMarked(c, favorites)) continue;
      if (onlyToDelete && !isClipMarked(c, toDelete)) continue;
      if (onlyAnomalies && !isClipMarked(c, anomalies)) continue;
      if (!matchesSelectedTags(c)) continue;
      counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }, [clips, matchesSelectedTags, prefix, source, onlyWithObject, hasObjectForClip, onlyFavorites, favorites, onlyToDelete, toDelete, onlyAnomalies, anomalies, isClipMarked]);

  const filtered = useMemo(
    () => baseFiltered.filter((c) => matchesCategory(c, category) && matchesSelectedTags(c)),
    [baseFiltered, matchesCategory, category, matchesSelectedTags]
  );

  const tagCounts = useMemo(
    () => countSims4Tags(baseFiltered.filter((c) => matchesCategory(c, category)), clipTagsMap, selectedTags),
    [baseFiltered, matchesCategory, category, clipTagsMap, selectedTags]
  );

  useEffect(() => {
    onFilteredClipsChange?.(filtered);
  }, [filtered, onFilteredClipsChange]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const activeClip = useMemo(() => {
    if (!activeClipKey) return null;
    return (
      clips.find(
        (clip) =>
          sims4CatalogClipKey(clip) === activeClipKey ||
          partnerByLead.get(clip.name) === activeClipKey
      ) ?? null
    );
  }, [clips, activeClipKey, partnerByLead]);
  const activeIndex = filtered.findIndex(
    (clip) =>
      sims4CatalogClipKey(clip) === activeClipKey ||
      partnerByLead.get(clip.name) === activeClipKey
  );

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
        Chargement du catalogue Les Sims 4 (clips adultes)…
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
        selectFirstClip(value, 'all', selectedTags);
      }} />

      <Sims4TagFilter
        selectedTags={selectedTags}
        counts={tagCounts}
        onToggleTag={toggleTag}
        onClear={() => {
          setSelectedTags([]);
          setPage(0);
          selectFirstClip(source, category, []);
        }}
      />

      <div className="row g-2 align-items-center">
        <div className={compact ? 'col-12 col-sm-6' : 'col-12 col-md-5'}>
          <input
            type="search"
            className="form-control form-control-sm"
            placeholder="Rechercher (ex: dance, walk, hug, guitar, cry)…"
            value={search}
            onChange={(e) => {
              const nextSearch = e.target.value;
              setSearch(nextSearch);
              setPage(0);
              selectFirstClip(source, category, selectedTags, nextSearch);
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
              title="Filtrer uniquement les clips ayant un objet 3D extrait (lit, guitare, douche, piano…)"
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
            title="Afficher uniquement les clips mis en favoris"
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
            title="Afficher uniquement les clips marqués « To delete »"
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
          <label
            className="form-check-label small d-inline-flex align-items-center gap-1"
            title="Afficher uniquement les clips marqués avec anomalie"
          >
            <input
              type="checkbox"
              className="form-check-input mt-0"
              checked={onlyAnomalies}
              onChange={(e) => {
                setOnlyAnomalies(e.target.checked);
                setPage(0);
              }}
            />
            <i
              className={`bi ${onlyAnomalies ? 'bi-exclamation-triangle-fill' : 'bi-exclamation-triangle'} text-warning-emphasis`}
              aria-hidden="true"
            />
            Anomalies ({anomalyCount})
          </label>
        </div>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-secondary">
        <div className="d-flex flex-column overflow-hidden">
          <span>
            <strong>{filtered.length.toLocaleString('fr-FR')}</strong> clip{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''}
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
            title="Choisir un clip aléatoire parmi la sélection"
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
            Aucune entrée ne correspond à ces filtres.
          </div>
        ) : (
          pageItems.map((clip) => {
            const key = sims4CatalogClipKey(clip);
            const active = activeClipKey === key || partnerByLead.get(clip.name) === activeClipKey;
            const hasObj = hasObjectForClip ? hasObjectForClip(clip) : false;
            const isFavorite = isClipMarked(clip, favorites);
            const isToDelete = isClipMarked(clip, toDelete);
            const isAnomaly = isClipMarked(clip, anomalies);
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
                  onToggle={() => toggleClipMark(clip, favorites, toggleFavorite)}
                />
                <Sims4ToDeleteButton
                  active={isToDelete}
                  label={clipLabel}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isToDelete ? (active ? 'bg-danger text-white' : 'text-danger') : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleClipMark(clip, toDelete, toggleToDelete)}
                />
                <Sims4AnomalyButton
                  active={isAnomaly}
                  label={clipLabel}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isAnomaly ? (active ? 'bg-warning text-dark' : 'text-warning-emphasis') : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleClipMark(clip, anomalies, toggleAnomaly)}
                />
                <button
                  type="button"
                  className="btn btn-sm border-0 rounded-0 py-1 pe-2 ps-1 d-flex flex-column align-items-stretch gap-1 flex-grow-1 overflow-hidden text-start text-reset"
                  onClick={() => onSelectClip(clip)}
                >
                  <Sims4ClipRowContent
                    label={clipLabel}
                    duration={clip.duration}
                    tags={clipTagsMap.get(clip) ?? []}
                    category={clip.category}
                    hasObject={hasObj}
                    active={active}
                    monospace
                  />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
