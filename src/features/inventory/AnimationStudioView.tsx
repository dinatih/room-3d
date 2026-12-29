import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { AppLogAnimationRef } from '@features/ui/AppConsole';
import { resolveMultiActorPreviewParticipants } from '@features/scene/animations/multiActorAnimations';
import { CHARACTERS } from '@features/scene/characterConfig';
import { listLocalAurigMultiActors } from '@features/sims4-comparison/localAurigScenes';
import { isSims4MultiActorScene, listSims4MultiActorScenes } from '@features/sims4-comparison/sims4MultiActors';
import { getSims4ComparisonAurigUrl } from '@features/sims4-comparison/sims4Types';
import { useSims4Catalog } from '@features/sims4-comparison/useSims4Catalog';
import { useWickedWhimsLoops } from '@features/sims4-comparison/wickedWhimsScenes';
import { INVENTORY } from './inventoryData';
import { updateUrlInventory, type InventoryAnimationTarget, type InventoryUrlTarget } from './inventoryUrlParams';
import { InventoryPreview } from './InventoryPreview';
import { AnimFrameController } from './AnimFrameController';
import { DevAnnotationPanel } from './DevAnnotationPanel';
import { ANNOTATION_STATUSES, useItemAnnotations } from './useItemAnnotations';
import { useAnimPreviewStore } from './useAnimPreviewStore';
import {
  APP_ANIMATION_CATEGORIES,
  EA_OTHER_CATEGORY,
  EMPTY_APP_ANIMATION_FILTERS,
  MULTI_ACTOR_CATEGORY,
  adjacentAppAnimation,
  appAnimationActorCount,
  extendAppAnimationCatalog,
  filterAppAnimations,
  findAppAnimation,
  type AppAnimationEntry,
  type AppAnimationFilters,
} from './appAnimationsCatalog';

const DEFAULT_HUMAN_ID = 'dinatih';
const PAGE_SIZE = 60;
const HAS_LOCAL_SIMS4_CATALOGS = import.meta.env.MODE !== 'pages';
const localMultiActors = listLocalAurigMultiActors().filter(isSims4MultiActorScene);

function animationTarget(entry: AppAnimationEntry): InventoryAnimationTarget {
  const count = appAnimationActorCount(entry);
  return { type: 'animation', id: entry.id, mode: count > 2 ? 'multi' : count === 2 ? 'multi-actor' : 'solo' };
}

const humanActors = INVENTORY.filter(item => item.category === 'characters');

export function AnimationStudioView({
  initialTarget,
  externalTarget,
  isMobile = false,
  listWidth = 380,
  onResizeStart,
  onCountChange,
  onSelectionChange,
}: {
  initialTarget?: InventoryUrlTarget;
  externalTarget?: AppLogAnimationRef;
  isMobile?: boolean;
  listWidth?: number;
  onResizeStart?: (event: MouseEvent) => void;
  onCountChange?: (count: number) => void;
  onSelectionChange?: (target: InventoryAnimationTarget | undefined) => void;
}) {
  const { allAnnotations } = useItemAnnotations();

  const ea = useSims4Catalog(HAS_LOCAL_SIMS4_CATALOGS);
  const imported = useWickedWhimsLoops(HAS_LOCAL_SIMS4_CATALOGS);
  const loadingCatalog = ea.loading || imported.loading;
  const catalogError = [ea.error, imported.error].filter(Boolean).join(' · ');
  const nativeScenes = useMemo(
    () => listSims4MultiActorScenes(ea.clips, ea.clipNames, ea.multiActorPairs),
    [ea.clips, ea.clipNames, ea.multiActorPairs]
  );
  const catalog = useMemo(
    () => extendAppAnimationCatalog(
      [...nativeScenes, ...imported.loops.filter(isSims4MultiActorScene), ...localMultiActors],
      ea.clips,
    ),
    [nativeScenes, imported.loops, ea.clips]
  );
  const [selectedId, setSelectedId] = useState(
    () => externalTarget?.id ?? (initialTarget?.type === 'animation' ? initialTarget.id : '')
  );
  const [filters, setFilters] = useState<AppAnimationFilters>({ ...EMPTY_APP_ANIMATION_FILTERS });
  const [humanActorId, setHumanActorId] = useState<string>(() =>
    externalTarget?.actorId && humanActors.some(item => item.id === externalTarget.actorId)
      ? externalTarget.actorId
      : DEFAULT_HUMAN_ID
  );
  const [partnerActorId, setPartnerActorId] = useState<string>('');

  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const results = useMemo(
    () => filterAppAnimations(catalog, filters, allAnnotations),
    [catalog, filters, allAnnotations]
  );
  const requested = useMemo(() => findAppAnimation(selectedId, catalog), [selectedId, catalog]);
  const missingTarget = Boolean(selectedId && !requested);
  const active = missingTarget ? undefined : requested && results.includes(requested) ? requested : results[0];
  const activeIndex = active ? results.indexOf(active) : -1;
  const page = Math.max(0, Math.floor(activeIndex / PAGE_SIZE));
  const pageCount = Math.ceil(results.length / PAGE_SIZE);
  const pageEntries = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const isFiltered = Boolean(filters.search || filters.category || filters.source || filters.status || filters.sort !== 'catalog');
  const categoryBase = useMemo(
    () => filterAppAnimations(catalog, { ...filters, category: '', sort: 'catalog' }, allAnnotations),
    [catalog, filters.search, filters.source, filters.status, allAnnotations]
  );
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { [MULTI_ACTOR_CATEGORY]: 0 };
    for (const entry of categoryBase) {
      if (appAnimationActorCount(entry) > 1) counts[MULTI_ACTOR_CATEGORY]++;
      if (entry.category !== MULTI_ACTOR_CATEGORY) counts[entry.category] = (counts[entry.category] ?? 0) + 1;
    }
    return counts;
  }, [categoryBase]);
  const sourceBase = useMemo(
    () => filterAppAnimations(catalog, { ...filters, source: '', sort: 'catalog' }, allAnnotations),
    [catalog, filters.search, filters.category, filters.status, allAnnotations]
  );
  const sources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of sourceBase) {
      counts.set(entry.source, (counts.get(entry.source) ?? 0) + 1);
    }
    if (filters.source && !counts.has(filters.source)) counts.set(filters.source, 0);
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0], 'fr'))
      .map(([name, count]) => ({ name, count }));
  }, [sourceBase, filters.source]);

  useEffect(() => {
    onCountChange?.(results.length);
  }, [results.length, onCountChange]);

  useEffect(() => {
    const target = active ? animationTarget(active) : undefined;
    onSelectionChange?.(target);
    if (!missingTarget) {
      updateUrlInventory(true, 'animations', target, 'replace');
    } else if (!loadingCatalog && selectedId) {
      const mode = externalTarget?.id === selectedId
        ? (externalTarget.mode ?? 'solo')
        : initialTarget?.type === 'animation' && initialTarget.id === selectedId
          ? initialTarget.mode
          : 'solo';
      updateUrlInventory(true, 'animations', { type: 'animation', id: selectedId, mode }, 'replace');
    }
  }, [active, missingTarget, loadingCatalog, selectedId, externalTarget, initialTarget, onSelectionChange]);

  // Apply external selection coming from AppConsole
  useEffect(() => {
    if (!externalTarget) return;
    setSelectedId(externalTarget.id);
    setFilters({ ...EMPTY_APP_ANIMATION_FILTERS });
    if (externalTarget.actorId && humanActors.some(item => item.id === externalTarget.actorId)) {
      setHumanActorId(externalTarget.actorId);
    }
    const transport = useAnimPreviewStore.getState();
    transport.seekToTime(0);
    transport.play();
  }, [externalTarget]);

  // Reset timeline on animation switch
  useEffect(() => {
    const transport = useAnimPreviewStore.getState();
    transport.seekToTime(0);
    if (active) transport.play();
    else transport.pause();
  }, [active?.id]);

  // Scroll selected row into view
  useEffect(() => {
    if (!active || !listRef.current) return;
    const row = listRef.current.querySelector<HTMLElement>(`[data-animation-id="${CSS.escape(active.id)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [active?.id]);

  const selectAnimation = useCallback((entry: AppAnimationEntry | undefined) => {
    if (!entry) return;
    setSelectedId(entry.id);
    updateUrlInventory(true, 'animations', animationTarget(entry));
    const transport = useAnimPreviewStore.getState();
    transport.seekToTime(0);
    transport.play();
  }, []);

  const navigate = useCallback((direction: 1 | -1) => {
    selectAnimation(adjacentAppAnimation(results, active?.id, direction));
  }, [results, active?.id, selectAnimation]);

  const selectRandom = useCallback(() => {
    const pool = results.filter(a => a.id !== active?.id);
    selectAnimation(pool.length ? pool[Math.floor(Math.random() * pool.length)] : active);
  }, [results, active, selectAnimation]);

  const updateFilters = (patch: Partial<AppAnimationFilters>) => {
    setFilters(prev => ({ ...prev, ...patch }));
  };

  const handleKeys = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const element = event.target as HTMLElement;
    if (element?.tagName === 'CANVAS' || element?.closest('canvas')) return;
    const typing = element.matches('input, textarea, select') || element.isContentEditable;
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && (!typing || element === searchRef.current)) {
      event.preventDefault();
      event.stopPropagation();
      navigate(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (typing) return;
    const transport = useAnimPreviewStore.getState();
    if (event.code === 'Space') transport.togglePlay();
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      transport.stepFrame((event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 5 : 1));
    } else if (event.key === 'Home') transport.seekToFrame(0);
    else if (event.key.toLowerCase() === 'd') selectRandom();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const previewItem = useMemo(
    () => INVENTORY.find(i => i.id === humanActorId) ?? INVENTORY.find(i => i.id === DEFAULT_HUMAN_ID) ?? null,
    [humanActorId]
  );
  const isMultiActor = Boolean(active && appAnimationActorCount(active) > 1);
  const partnerId = isMultiActor && previewItem
    ? resolveMultiActorPreviewParticipants(previewItem.id, partnerActorId).partnerId
    : undefined;

  if (missingTarget && loadingCatalog) {
    return <p className="p-4 mb-0" role="status">Chargement du catalogue d’animations…</p>;
  }

  if (missingTarget) {
    return (
      <div className="p-4" role="alert">
        {catalogError || (
          <>
            Animation <code className="text-dark bg-light px-1 rounded border">{selectedId}</code> introuvable dans le catalogue de l’application.
          </>
        )}{' '}
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary ms-2"
          onClick={() => {
            setSelectedId('');
            updateUrlInventory(true, 'animations');
          }}
        >
          Revenir à la liste
        </button>
      </div>
    );
  }

  return (
    <div
      className={`animation-studio w-100 h-100 overflow-hidden ${isMobile ? 'animation-studio--mobile' : ''}`}
      style={isMobile ? undefined : { gridTemplateColumns: `${listWidth}px 5px minmax(0, 1fr)` }}
      onKeyDown={handleKeys}
    >
      {/* LISTE DES ANIMATIONS HUMAINES */}
      <div className="animation-studio__list d-flex flex-column border-end bg-white overflow-hidden">
        <div className="p-2 border-bottom flex-shrink-0 d-flex flex-column gap-2">
          <div className="input-group input-group-sm">
            <span className="input-group-text bg-white text-muted border-end-0">
              <i className="bi bi-search" aria-hidden="true" />
            </span>
            <input
              ref={searchRef}
              type="text"
              className="form-control border-start-0"
              aria-label="Rechercher une animation"
              placeholder="Nom, clip, usage…"
              value={filters.search}
              onChange={e => updateFilters({ search: e.target.value })}
            />
            {filters.search && (
              <button
                type="button"
                className="btn btn-outline-secondary px-2"
                aria-label="Effacer la recherche"
                title="Effacer la recherche"
                onClick={() => {
                  updateFilters({ search: '' });
                  searchRef.current?.focus();
                }}
              >
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            aria-label="Catégorie d’animation"
            className="form-select form-select-sm"
            value={filters.category}
            onChange={e => updateFilters({ category: e.target.value })}
          >
            <option value="">Toutes catégories ({categoryBase.length})</option>
            {(filters.category === MULTI_ACTOR_CATEGORY || (categoryCounts[MULTI_ACTOR_CATEGORY] ?? 0) > 0) && (
              <option value={MULTI_ACTOR_CATEGORY}>Multi-acteurs ({categoryCounts[MULTI_ACTOR_CATEGORY] ?? 0})</option>
            )}
            {APP_ANIMATION_CATEGORIES.filter(c => c.id === filters.category || (categoryCounts[c.id] ?? 0) > 0).map(c => (
              <option key={c.id} value={c.id}>
                {c.label} ({categoryCounts[c.id] ?? 0})
              </option>
            ))}
            {(filters.category === EA_OTHER_CATEGORY || (categoryCounts[EA_OTHER_CATEGORY] ?? 0) > 0) && (
              <option value={EA_OTHER_CATEGORY}>Autres (catalogue EA) ({categoryCounts[EA_OTHER_CATEGORY] ?? 0})</option>
            )}
          </select>

          <select
            aria-label="Source d’animation"
            className="form-select form-select-sm"
            value={filters.source}
            onChange={e => updateFilters({ source: e.target.value })}
          >
            <option value="">Toutes sources ({sourceBase.length})</option>
            {sources.map(({ name, count }) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>

          <div className="d-flex gap-1">
            <select
              aria-label="Trier les animations"
              className="form-select form-select-sm"
              value={filters.sort}
              onChange={e => updateFilters({ sort: e.target.value as AppAnimationFilters['sort'] })}
            >
              <option value="catalog">Ordre de l’app</option>
              <option value="name">Nom A → Z</option>
              <option value="id">Clip ID A → Z</option>
            </select>
            <select
              aria-label="Statut d’annotation"
              className="form-select form-select-sm"
              value={filters.status}
              onChange={e => updateFilters({ status: e.target.value as AppAnimationFilters['status'] })}
            >
              <option value="">Tous statuts</option>
              <option value="unannotated">Sans annotation</option>
              {Object.entries(ANNOTATION_STATUSES).map(([key, status]) => (
                <option key={key} value={key}>{status.label}</option>
              ))}
            </select>
          </div>

          <div className="d-flex justify-content-between align-items-center small text-muted gap-2">
            <span aria-live="polite" className="text-nowrap">
              {results.length} / {catalog.length} anims
            </span>
            <div className="d-flex align-items-center gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-primary py-0 px-2 text-nowrap"
                title="Lancer une animation au hasard (D)"
                disabled={!results.length}
                onClick={selectRandom}
              >
                <i className="bi bi-shuffle me-1" aria-hidden="true" />Au hasard
              </button>
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-decoration-none"
                disabled={!isFiltered}
                onClick={() => setFilters({ ...EMPTY_APP_ANIMATION_FILTERS })}
              >
                Réinitialiser
              </button>
            </div>
          </div>
        </div>

        {loadingCatalog && <div className="small text-muted px-2 py-1 border-bottom" role="status">Chargement des scènes Sims 4…</div>}
        {catalogError && <p className="small text-danger px-2 py-1 mb-0 border-bottom" role="alert">{catalogError}</p>}
        <div
          ref={listRef}
          tabIndex={-1}
          className="animation-studio__results overflow-auto flex-grow-1"
          role="listbox"
          aria-label="Animations humaines utilisées dans l’application"
        >
          {!results.length && (
            <p className="p-3 small text-muted mb-0">Aucune animation ne correspond aux filtres.</p>
          )}
          {pageEntries.map((entry, idx) => {
            const actorCount = appAnimationActorCount(entry);
            const isSelected = entry.id === active?.id;
            const annotation = allAnnotations[entry.annotationId];
            return (
              <button
                key={entry.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                aria-setsize={results.length}
                aria-posinset={page * PAGE_SIZE + idx + 1}
                data-animation-id={entry.id}
                title={`${entry.label} (${entry.multiActor?.id ?? entry.id})`}
                className={`animation-studio__row w-100 text-start border-0 border-bottom px-2 py-1 d-flex flex-column justify-content-center ${isSelected ? 'bg-danger-subtle fw-semibold' : 'bg-transparent'}`}
                onClick={() => selectAnimation(entry)}
              >
                <span className="d-flex align-items-center justify-content-between gap-2 w-100">
                  <span className="text-truncate small">{entry.label}</span>
                  {actorCount > 1 && <span className="badge text-bg-primary ms-auto flex-shrink-0">{actorCount === 2 ? 'MultiActor' : `${actorCount} acteurs`}</span>}
                  <span className="badge bg-light text-secondary border flex-shrink-0">{entry.categoryLabel}</span>
                </span>
                <span className="d-flex align-items-center gap-1 mt-1 small text-muted overflow-hidden w-100">
                  <code className="text-truncate text-secondary small">{entry.multiActor?.id ?? entry.id}</code>
                  {entry.duration !== undefined && (
                    <span className="badge bg-light text-secondary border ms-auto flex-shrink-0">
                      {entry.duration.toFixed(1)}s
                    </span>
                  )}
                  {annotation?.status && (
                    <span className={`badge text-bg-${ANNOTATION_STATUSES[annotation.status].color} flex-shrink-0`}>
                      {ANNOTATION_STATUSES[annotation.status].label}
                    </span>
                  )}
                  {annotation?.tags.slice(0, 2).map(tag => (
                    <span key={tag} className="badge bg-secondary-subtle text-dark flex-shrink-0">#{tag}</span>
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        {pageCount > 1 && (
          <nav className="d-flex align-items-center justify-content-between p-2 border-top small" aria-label="Pages des animations">
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page === 0}
              onClick={() => selectAnimation(results[(page - 1) * PAGE_SIZE])}>
              Page précédente
            </button>
            <span>{page + 1} / {pageCount}</span>
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page + 1 === pageCount}
              onClick={() => selectAnimation(results[(page + 1) * PAGE_SIZE])}>
              Page suivante
            </button>
          </nav>
        )}
        {import.meta.env.MODE !== 'pages' && <div className="p-2 border-top bg-light d-flex flex-wrap gap-1 align-items-center justify-content-between small flex-shrink-0">
          <span className="text-muted">Catalogues complets :</span>
          <div className="d-flex gap-1">
            <a className="btn btn-sm btn-outline-secondary py-0 px-2" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">Sims 4</a>
            <a className="btn btn-sm btn-outline-secondary py-0 px-2" href="/sims4-multi-actor-astra.html" target="_blank" rel="noopener noreferrer">Multi-acteurs</a>
          </div>
        </div>}
      </div>

      {!isMobile && (
        <div
          className="animation-studio__splitter bg-secondary bg-opacity-25"
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionner la liste des animations"
          onMouseDown={onResizeStart}
          title="Glisser pour redimensionner la liste"
        />
      )}

      {/* APERÇU 3D + CONTRÔLES */}
      <div className="animation-studio__workspace bg-light">
        <div className="w-100 position-relative">
          {active && previewItem ? (
            <InventoryPreview
              item={previewItem}
              height="100%"
              hideFooter
              showPhotoGallery={false}
              defaultAutoRotate={false}
              hideAnimFrameController
              preserveStateOnItemChange
              initialAnim={active.clipId}
              resolveClipUrl={active.eaCatalog ? getSims4ComparisonAurigUrl : undefined}
              initialMultiActorAnim={active.multiActor}
              multiActorScene={active.scene}
              initialMultiActorPartner={partnerId}
              onSelectItemId={setHumanActorId}
              toolbarPrefix={
                <>
                  <select
                    aria-label="Personnage de prévisualisation"
                    className="form-select form-select-sm w-auto"
                    value={previewItem.id}
                    onChange={e => setHumanActorId(e.target.value)}
                  >
                    {humanActors.map(char => (
                      <option key={char.id} value={char.id}>{char.name}</option>
                    ))}
                  </select>
                  {isMultiActor && (
                    <select
                      aria-label="Second acteur de prévisualisation"
                      className="form-select form-select-sm w-auto"
                      value={partnerId ?? ''}
                      onChange={e => setPartnerActorId(e.target.value)}
                    >
                      {CHARACTERS.filter(char => char.id !== previewItem.id).map(char => (
                        <option key={char.id} value={char.id}>{char.name}</option>
                      ))}
                    </select>
                  )}
                </>
              }
            />
          ) : (
            <div className="h-100 d-flex align-items-center justify-content-center text-muted p-3">
              Modifiez les filtres pour sélectionner une animation.
            </div>
          )}
        </div>

        <div className="animation-studio__tools">
          <div className="animation-studio__transport p-2 border-top bg-white">
            <div className="d-flex flex-wrap gap-2 align-items-center mb-1">
              <div className="btn-group btn-group-sm flex-shrink-0" role="group" aria-label="Parcourir les résultats filtrés">
                <button
                  type="button"
                  className="btn btn-outline-secondary py-0 px-1"
                  aria-label="Animation précédente"
                  title="Précédente (↑)"
                  disabled={!active}
                  onClick={() => navigate(-1)}
                >
                  <i className="bi bi-chevron-up" />
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary py-0 px-1"
                  aria-label="Animation suivante"
                  title="Suivante (↓)"
                  disabled={!active}
                  onClick={() => navigate(1)}
                >
                  <i className="bi bi-chevron-down" />
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary py-0 px-1"
                  aria-label="Animation aléatoire filtrée"
                  title="Aléatoire dans les résultats (D)"
                  disabled={!active}
                  onClick={selectRandom}
                >
                  <i className="bi bi-shuffle" />
                </button>
              </div>
              <span className="small text-muted text-nowrap">
                {activeIndex >= 0 ? activeIndex + 1 : 0} / {results.length}
              </span>
              <span className="small fw-semibold text-truncate" title={active?.label}>
                {active?.label ?? 'Aucune sélection'}
              </span>
              {active && (
                <code
                  className="text-dark bg-light px-1 rounded border small user-select-all flex-shrink-0"
                  title="Double-cliquer pour copier l’identifiant"
                >
                  {active.multiActor?.id ?? active.id}
                </code>
              )}
              {active && (
                <span className="badge bg-light text-secondary border ms-auto text-wrap text-start">
                  {active.usage}
                </span>
              )}
            </div>

            {active && previewItem && (
              <AnimFrameController
                compact
                keyboardEnabled={false}
                showAnimationSelectors={false}
                animName={active.label}
                animKey={active.multiActor?.id ?? active.id}
                isHumanCharacter
                characterId={previewItem.id}
                multiActorAnimDef={active.multiActor}
                multiActorPartnerId={partnerId}
                style={{ position: 'relative', zIndex: 'auto', inset: 'auto', width: '100%', margin: 0 }}
              />
            )}
          </div>

          {active && (
            <div className="animation-studio__annotations p-2 border-top bg-light">
              <DevAnnotationPanel key={active.annotationId} targetId={active.annotationId} targetName={active.label} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
