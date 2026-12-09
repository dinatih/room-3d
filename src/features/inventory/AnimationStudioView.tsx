import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { isExtraCharacter } from '@features/scene/characterConfig';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import type { AppLogAnimationRef } from '@features/ui/AppConsole';
import { INVENTORY } from './inventoryData';
import { updateUrlInventory, type InventoryUrlTarget } from './inventoryUrlParams';
import { InventoryPreview } from './InventoryPreview';
import { AnimFrameController } from './AnimFrameController';
import { DevAnnotationPanel } from './DevAnnotationPanel';
import { ANNOTATION_STATUSES, useItemAnnotations } from './useItemAnnotations';
import { useAnimPreviewStore } from './useAnimPreviewStore';
import {
  APP_ANIMATIONS_CATALOG,
  APP_ANIMATION_CATEGORIES,
  EMPTY_APP_ANIMATION_FILTERS,
  adjacentAppAnimation,
  filterAppAnimations,
  findAppAnimation,
  type AnimationActorGroup,
  type AppAnimationEntry,
  type AppAnimationFilters,
} from './appAnimationsCatalog';

const DEFAULT_HUMAN_ID = 'sims-native';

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
  onSelectionChange?: (animId: string | undefined) => void;
}) {
  const extraCharacters = useSceneStore(state => state.layers.extraCharacters ?? false);
  const { allAnnotations } = useItemAnnotations();

  const initialRequestedId = initialTarget?.type === 'animation' ? initialTarget.id : undefined;
  const initialEntry = initialRequestedId ? findAppAnimation(initialRequestedId) : undefined;
  const [missingTarget, setMissingTarget] = useState(Boolean(initialRequestedId && !initialEntry));
  const [filters, setFilters] = useState<AppAnimationFilters>({ ...EMPTY_APP_ANIMATION_FILTERS });
  const [selectedId, setSelectedId] = useState<string>(initialEntry?.id ?? APP_ANIMATIONS_CATALOG[0]?.id ?? '');
  const [humanActorId, setHumanActorId] = useState<string>(DEFAULT_HUMAN_ID);

  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const humanActors = useMemo(() => {
    const chars = INVENTORY.filter(
      item => item.category === 'characters' && (extraCharacters || !isExtraCharacter(item.id) || item.id === humanActorId)
    );
    const h2 = INVENTORY.find(item => item.id === 'unitree-h2');
    return h2 ? [...chars, h2] : chars;
  }, [extraCharacters, humanActorId]);

  const results = useMemo(
    () => filterAppAnimations(APP_ANIMATIONS_CATALOG, filters, allAnnotations),
    [filters, allAnnotations]
  );

  const active = missingTarget
    ? undefined
    : results.find(a => a.id === selectedId) ?? results[0];
  const activeIndex = active ? results.indexOf(active) : -1;

  const isFiltered = Boolean(
    filters.search || filters.actorGroup || filters.category || filters.status || filters.sort !== 'catalog'
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entry of APP_ANIMATIONS_CATALOG) {
      if (filters.actorGroup && entry.actorGroup !== filters.actorGroup) continue;
      counts[entry.category] = (counts[entry.category] ?? 0) + 1;
    }
    return counts;
  }, [filters.actorGroup]);

  useEffect(() => {
    onCountChange?.(results.length);
  }, [results.length, onCountChange]);

  useEffect(() => {
    onSelectionChange?.(active?.id);
  }, [active?.id, onSelectionChange]);

  useEffect(() => {
    if (!missingTarget) {
      updateUrlInventory(
        true,
        'animations',
        active ? { type: 'animation', id: active.id, mode: 'solo' } : undefined,
        'replace'
      );
    }
  }, [active?.id, missingTarget]);

  // Apply external selection coming from AppConsole
  useEffect(() => {
    if (!externalTarget) return;
    const found = findAppAnimation(externalTarget.id);
    setMissingTarget(false);
    setFilters({ ...EMPTY_APP_ANIMATION_FILTERS });
    if (found) {
      setSelectedId(found.id);
      if (externalTarget.actorId && INVENTORY.some(i => i.id === externalTarget.actorId && i.category === 'characters')) {
        setHumanActorId(externalTarget.actorId);
      }
      const transport = useAnimPreviewStore.getState();
      transport.seekToTime(0);
      transport.play();
    } else if (externalTarget.id) {
      setFilters(prev => ({ ...prev, search: externalTarget.id }));
    }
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
    setMissingTarget(false);
    setSelectedId(entry.id);
    updateUrlInventory(true, 'animations', { type: 'animation', id: entry.id, mode: 'solo' });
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

  // Resolve target item + initial props for InventoryPreview
  const effectiveHumanId = active?.actorGroup === 'human'
    ? (humanActorId === 'unitree-h2' && !active.supportsH2 ? DEFAULT_HUMAN_ID : humanActorId)
    : DEFAULT_HUMAN_ID;
  const previewItemId = active
    ? (active.actorGroup === 'human' ? effectiveHumanId : active.defaultItemId)
    : DEFAULT_HUMAN_ID;
  const previewItem = useMemo(
    () => INVENTORY.find(i => i.id === previewItemId) ?? null,
    [previewItemId]
  );

  const previewKey = active
    ? (active.actorGroup === 'human'
      ? (effectiveHumanId === 'unitree-h2' ? 'unitree-h2' : 'human')
      : active.defaultItemId)
    : 'human';

  const initialAnim = active && !active.actionKey
    ? (effectiveHumanId === 'unitree-h2' ? (active.aliases?.[0] ?? active.clipId) : active.clipId)
    : undefined;
  const initialActionState = useMemo(
    () => (active?.actionKey ? { [active.actionKey]: active.clipId } : undefined),
    [active?.actionKey, active?.clipId]
  );

  const availableHumanSelectOptions = useMemo(() => {
    if (!active || active.actorGroup !== 'human') return [];
    return active.supportsH2 ? humanActors : humanActors.filter(c => c.id !== 'unitree-h2');
  }, [active, humanActors]);

  if (missingTarget) {
    return (
      <div className="p-4" role="alert">
        Animation introuvable dans le catalogue de l’application.{' '}
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary ms-2"
          onClick={() => {
            setMissingTarget(false);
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
      {/* LISTE DES ANIMATIONS */}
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

          <div className="d-flex gap-1">
            <select
              aria-label="Type d’acteur"
              className="form-select form-select-sm"
              value={filters.actorGroup}
              onChange={e => updateFilters({ actorGroup: e.target.value as '' | AnimationActorGroup, category: '' })}
            >
              <option value="">Tous acteurs ({APP_ANIMATIONS_CATALOG.length})</option>
              <option value="human">Humains · auRig</option>
              <option value="dog">Chien · Ushiro</option>
              <option value="robot">Robots & Drones</option>
            </select>
            <select
              aria-label="Catégorie d’animation"
              className="form-select form-select-sm"
              value={filters.category}
              onChange={e => updateFilters({ category: e.target.value })}
            >
              <option value="">Toutes catégories</option>
              {APP_ANIMATION_CATEGORIES.filter(c => (categoryCounts[c.id] ?? 0) > 0).map(c => (
                <option key={c.id} value={c.id}>
                  {c.label} ({categoryCounts[c.id]})
                </option>
              ))}
            </select>
          </div>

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
              {results.length} / {APP_ANIMATIONS_CATALOG.length} anims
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

        <div
          ref={listRef}
          tabIndex={-1}
          className="animation-studio__results overflow-auto flex-grow-1"
          role="listbox"
          aria-label="Animations utilisées dans l’application"
        >
          {!results.length && (
            <p className="p-3 small text-muted mb-0">Aucune animation ne correspond aux filtres.</p>
          )}
          {results.map((entry, idx) => {
            const isSelected = entry.id === active?.id;
            const annotation = allAnnotations[entry.annotationId];
            return (
              <button
                key={entry.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                aria-setsize={results.length}
                aria-posinset={idx + 1}
                data-animation-id={entry.id}
                title={`${entry.label} (${entry.clipId})`}
                className={`animation-studio__row w-100 text-start border-0 border-bottom px-2 py-1 d-flex flex-column justify-content-center ${isSelected ? 'bg-danger-subtle fw-semibold' : 'bg-transparent'}`}
                onClick={() => selectAnimation(entry)}
              >
                <span className="d-flex align-items-center justify-content-between gap-2 w-100">
                  <span className="text-truncate small">{entry.label}</span>
                  <span className="badge bg-light text-secondary border flex-shrink-0">{entry.categoryLabel}</span>
                </span>
                <span className="d-flex align-items-center gap-1 mt-1 small text-muted overflow-hidden w-100">
                  <code className="text-truncate text-secondary small">{entry.clipId}</code>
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

        <div className="p-2 border-top bg-light d-flex flex-wrap gap-1 align-items-center justify-content-between small flex-shrink-0">
          <span className="text-muted">Catalogues complets :</span>
          <div className="d-flex gap-1">
            <a className="btn btn-sm btn-outline-secondary py-0 px-2" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">Sims 4</a>
            <a className="btn btn-sm btn-outline-secondary py-0 px-2" href="/sims4-duo-comparison.html" target="_blank" rel="noopener noreferrer">Duos</a>
            <a className="btn btn-sm btn-outline-secondary py-0 px-2" href="/dog-comparison.html" target="_blank" rel="noopener noreferrer">Chiens</a>
          </div>
        </div>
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
              key={previewKey}
              item={previewItem}
              height="100%"
              hideFooter
              showPhotoGallery={false}
              defaultAutoRotate={false}
              hideAnimFrameController
              preserveStateOnItemChange={previewKey === 'human'}
              initialAnim={initialAnim}
              initialActionState={initialActionState}
              onSelectItemId={active.actorGroup === 'human' ? setHumanActorId : undefined}
              toolbarPrefix={
                active.actorGroup === 'human' ? (
                  <select
                    aria-label="Personnage de prévisualisation"
                    className="form-select form-select-sm w-auto"
                    value={effectiveHumanId}
                    onChange={e => setHumanActorId(e.target.value)}
                  >
                    {availableHumanSelectOptions.map(char => (
                      <option key={char.id} value={char.id}>{char.name}</option>
                    ))}
                  </select>
                ) : (
                  <span className="badge bg-secondary-subtle text-dark border">{active.actorLabel}</span>
                )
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
                  {active.clipId}
                </code>
              )}
              {active && (
                <span className="badge bg-light text-secondary border ms-auto text-wrap text-start">
                  {active.usage}
                </span>
              )}
            </div>

            {active && previewItem && active.supportsTimeline && (
              <AnimFrameController
                key={previewKey}
                compact
                keyboardEnabled={false}
                showAnimationSelectors={false}
                animName={active.label}
                animKey={initialAnim}
                isHumanCharacter
                characterId={previewItem.id}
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
