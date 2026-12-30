import { useMemo, useState } from 'react';
import type { Sims4MultiActorLoop } from './sims4MultiActors';
import { Sims4AnomalyButton, Sims4FavoriteButton, Sims4ToDeleteButton } from './Sims4FavoriteButton';
import { useSims4Anomalies, useSims4Favorites, useSims4ToDelete } from './sims4Favorites';
import { sims4CatalogClipKey, sims4CatalogSearchText } from './sims4Types';
import { buildSims4ClipTagMap, countSims4Tags, type Sims4TagId } from './sims4Tags';
import { Sims4ClipRowContent, Sims4TagFilter } from './Sims4TagFilter';

const PAGE_SIZE = 60;

function getLoopActorCount(loop: Sims4MultiActorLoop): number {
  return loop.scene ? loop.scene.actors.length : (loop.y ? 2 : 1);
}

export function Sims4MultiActorPicker({
  loops,
  categories,
  category,
  activeClipKey,
  tags: controlledTags,
  onTagsChange,
  search: controlledSearch,
  onSearchChange,
  onCategory,
  onSelect,
}: {
  loops: Sims4MultiActorLoop[];
  categories: string[];
  category: string;
  activeClipKey: string;
  tags?: Sims4TagId[];
  onTagsChange?: (tags: Sims4TagId[]) => void;
  search?: string;
  onSearchChange?: (search: string) => void;
  onCategory: (category: string) => void;
  onSelect: (loop: Sims4MultiActorLoop) => void;
}) {
  const [localQuery, setLocalQuery] = useState('');
  const query = controlledSearch ?? localQuery;
  const setQuery = onSearchChange ?? setLocalQuery;
  const [localTags, setLocalTags] = useState<Sims4TagId[]>([]);
  const selectedTags = controlledTags ?? localTags;
  const setSelectedTags = onTagsChange ?? setLocalTags;
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyToDelete, setOnlyToDelete] = useState(false);
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [actorCountFilter, setActorCountFilter] = useState<'all' | number>('all');
  const [page, setPage] = useState(0);
  const [durationOrder, setDurationOrder] = useState(0);
  const { favorites, toggleFavorite } = useSims4Favorites();
  const { toDelete, toggleToDelete } = useSims4ToDelete();
  const { anomalies, toggleAnomaly } = useSims4Anomalies();
  const search = query.trim().toLowerCase();
  const clipTagsMap = useMemo(() => {
    const loopByClip = new Map(loops.map(loop => [loop.x, loop]));
    return buildSims4ClipTagMap(loops.map(loop => loop.x), (clip) => {
      const loop = loopByClip.get(clip);
      const propCount = clip.propCount ?? loop?.scene?.props?.length ?? 0;
      return {
        hasPartner: Boolean(loop?.y || (loop?.scene?.actors?.length ?? 0) >= 2),
        objectCount: propCount,
        hasSceneProps: propCount > 0,
      };
    });
  }, [loops]);
  const actorCounts = Array.from(new Set(loops.map(getLoopActorCount))).sort((a, b) => a - b);
  const favoriteCount = loops.reduce((count, loop) => count + (favorites.has(sims4CatalogClipKey(loop.x)) ? 1 : 0), 0);
  const toDeleteCount = loops.reduce((count, loop) => count + (toDelete.has(sims4CatalogClipKey(loop.x)) ? 1 : 0), 0);
  const anomalyCount = loops.reduce((count, loop) => count + (anomalies.has(sims4CatalogClipKey(loop.x)) ? 1 : 0), 0);
  const matchesLoopBase = (loop: Sims4MultiActorLoop, searchText: string) => {
    const key = sims4CatalogClipKey(loop.x);
    return (
      (!onlyFavorites || favorites.has(key)) &&
      (!onlyToDelete || toDelete.has(key)) &&
      (!onlyAnomalies || anomalies.has(key)) &&
      (actorCountFilter === 'all' || getLoopActorCount(loop) === actorCountFilter) &&
      (loop.label.toLowerCase().includes(searchText) || sims4CatalogSearchText(loop.x).includes(searchText))
    );
  };
  const baseMatching = useMemo(
    () => loops.filter(loop => matchesLoopBase(loop, search)),
    [loops, onlyFavorites, favorites, onlyToDelete, toDelete, onlyAnomalies, anomalies, actorCountFilter, search]
  );
  const tagCounts = useMemo(
    () => countSims4Tags(baseMatching.map(loop => loop.x), clipTagsMap, selectedTags),
    [baseMatching, clipTagsMap, selectedTags]
  );
  const matching = baseMatching.filter(loop => {
    if (selectedTags.length === 0) return true;
    const tags = clipTagsMap.get(loop.x) ?? [];
    return selectedTags.every(tag => tags.includes(tag));
  });
  if (durationOrder !== 0) {
    matching.sort((a, b) => durationOrder * (a.x.duration - b.x.duration));
  }
  const toggleTag = (tag: Sims4TagId) => {
    const next = selectedTags.includes(tag)
      ? selectedTags.filter(item => item !== tag)
      : [...selectedTags, tag];
    setSelectedTags(next);
    setPage(0);
  };
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = matching.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  return (
    <>
      <Sims4TagFilter
        selectedTags={selectedTags}
        counts={tagCounts}
        onToggleTag={toggleTag}
        onClear={() => {
          setSelectedTags([]);
          setPage(0);
        }}
      />
      <label className="form-label small mb-0 fw-semibold" htmlFor="sims4-multiActor-category">Catégorie</label>
      <select id="sims4-multiActor-category" className="form-select form-select-sm" value={category}
        onChange={event => {
          onCategory(event.target.value);
          setPage(0);
        }}>
        <option value="all">Toutes</option>
        {categories.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      {actorCounts.length > 1 && (
        <>
          <label className="form-label small mb-0 fw-semibold" htmlFor="sims4-multiActor-actors">Nombre d’acteurs</label>
          <select
            id="sims4-multiActor-actors"
            className="form-select form-select-sm"
            value={actorCountFilter}
            onChange={event => {
              const val = event.target.value;
              setActorCountFilter(val === 'all' ? 'all' : Number(val));
              setPage(0);
            }}
          >
            <option value="all">Tous</option>
            {actorCounts.map(count => (
              <option key={count} value={count}>
                {count} {count > 1 ? 'personnages' : 'personnage'}
              </option>
            ))}
          </select>
        </>
      )}
      <input type="search" className="form-control form-control-sm" aria-label="Rechercher une boucle"
        placeholder="Rechercher une boucle" value={query} onChange={event => {
          const nextQuery = event.target.value;
          setQuery(nextQuery);
          setPage(0);
          const nextSearch = nextQuery.trim().toLowerCase();
          const candidates = loops.filter(loop => {
            if (!matchesLoopBase(loop, nextSearch)) return false;
            if (selectedTags.length === 0) return true;
            const tags = clipTagsMap.get(loop.x) ?? [];
            return selectedTags.every(tag => tags.includes(tag));
          });
          if (durationOrder !== 0) {
            candidates.sort((a, b) => durationOrder * (a.x.duration - b.x.duration));
          }
          const first = candidates[0];
          if (first && sims4CatalogClipKey(first.x) !== activeClipKey) onSelect(first);
        }} />
      <div className="d-flex flex-wrap gap-3">
        <label className="form-check-label small d-inline-flex align-items-center gap-1">
          <input
            type="checkbox"
            className="form-check-input mt-0"
            checked={onlyFavorites}
            onChange={event => {
              setOnlyFavorites(event.target.checked);
              setPage(0);
            }}
          />
          <i className={`bi ${onlyFavorites ? 'bi-star-fill' : 'bi-star'} text-warning`} aria-hidden="true" />
          Favoris ({favoriteCount})
        </label>
        <label className="form-check-label small d-inline-flex align-items-center gap-1" title="Afficher uniquement les animations marquées « To delete »">
          <input
            type="checkbox"
            className="form-check-input mt-0"
            checked={onlyToDelete}
            onChange={event => {
              setOnlyToDelete(event.target.checked);
              setPage(0);
            }}
          />
          <i className={`bi ${onlyToDelete ? 'bi-trash-fill' : 'bi-trash'} text-danger`} aria-hidden="true" />
          To delete ({toDeleteCount})
        </label>
        <label className="form-check-label small d-inline-flex align-items-center gap-1" title="Afficher uniquement les animations marquées avec anomalie">
          <input
            type="checkbox"
            className="form-check-input mt-0"
            checked={onlyAnomalies}
            onChange={event => {
              setOnlyAnomalies(event.target.checked);
              setPage(0);
            }}
          />
          <i className={`bi ${onlyAnomalies ? 'bi-exclamation-triangle-fill' : 'bi-exclamation-triangle'} text-warning-emphasis`} aria-hidden="true" />
          Anomalies ({anomalyCount})
        </label>
      </div>
      <div className="d-flex justify-content-between align-items-center gap-2">
        <span className="form-label small mb-0 fw-semibold">
          Animation <span className="fw-normal text-secondary">({matching.length})</span>
        </span>
        <select
          className="form-select form-select-sm w-auto"
          aria-label="Tri des animations"
          value={durationOrder}
          onChange={event => {
            setDurationOrder(Number(event.target.value));
            setPage(0);
          }}
        >
          <option value={0}>Ordre du catalogue</option>
          <option value={1}>Durée croissante</option>
          <option value={-1}>Durée décroissante</option>
        </select>
        <div className="btn-group btn-group-sm">
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={safePage === 0}
            onClick={() => setPage(p => Math.max(0, p - 1))}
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
            onClick={() => setPage(p => Math.min(pageCount - 1, p + 1))}
          >
            Suiv.
          </button>
        </div>
      </div>
      <div
        className="list-group overflow-auto border rounded"
        style={{ maxHeight: '32vh' }}
      >
        {pageItems.length === 0 ? (
          <div className="p-3 text-center small text-secondary">
            Aucune boucle trouvée.
          </div>
        ) : (
          pageItems.map(loop => {
            const key = sims4CatalogClipKey(loop.x);
            const active = activeClipKey === key;
            const isFavorite = favorites.has(key);
            const isToDelete = toDelete.has(key);
            const isAnomaly = anomalies.has(key);
            return (
              <div
                key={key}
                aria-current={active ? 'true' : undefined}
                className={`list-group-item list-group-item-action p-0 d-flex align-items-stretch ${
                  active ? 'active' : ''
                }`}
              >
                <Sims4FavoriteButton
                  active={isFavorite}
                  label={loop.label}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isFavorite ? 'text-warning' : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleFavorite(key)}
                />
                <Sims4ToDeleteButton
                  active={isToDelete}
                  label={loop.label}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isToDelete ? (active ? 'bg-danger text-white' : 'text-danger') : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleToDelete(key)}
                />
                <Sims4AnomalyButton
                  active={isAnomaly}
                  label={loop.label}
                  className={`btn btn-sm border-0 rounded-0 px-2 flex-shrink-0 ${
                    isAnomaly ? (active ? 'bg-warning text-dark' : 'text-warning-emphasis') : active ? 'text-white-50' : 'text-secondary'
                  }`}
                  onToggle={() => toggleAnomaly(key)}
                />
                <button
                  type="button"
                  className="btn btn-sm border-0 rounded-0 py-1 pe-2 ps-1 d-flex flex-column align-items-stretch gap-1 flex-grow-1 overflow-hidden text-start text-reset"
                  onClick={() => onSelect(loop)}
                >
                  <Sims4ClipRowContent
                    label={loop.label}
                    duration={loop.x.duration}
                    tags={clipTagsMap.get(loop.x) ?? []}
                    category={loop.x.category}
                    active={active}
                  />
                </button>
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
