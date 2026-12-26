import { useState, useRef, useEffect, useMemo } from 'react';
import { MULTI_ACTOR_ANIMATIONS, type MultiActorAnimationDef } from './animations/multiActorAnimations';
import { resetAppIdle } from './idleState';
import { useIsMobile } from '@shared/hooks/useIsMobile';

export interface MultiActorAnimSelectorProps {
  activeMultiActorId?: string;
  onSelectMultiActorAnim: (animDef: MultiActorAnimationDef | undefined, keepOpen?: boolean) => void;
  onClose?: () => void;
  title?: string;
  autoFocus?: boolean;
  maxHeight?: string | number;
  listMaxHeight?: string | number;
  isMobile?: boolean;
}

export function MultiActorAnimSelector({
  activeMultiActorId,
  onSelectMultiActorAnim,
  onClose,
  title = 'Animations MultiActor',
  autoFocus = false,
  maxHeight = '70vh',
  listMaxHeight = '50vh',
  isMobile: isMobileProp,
}: MultiActorAnimSelectorProps) {
  const isMobileHook = useIsMobile();
  const isMobile = isMobileProp !== undefined ? isMobileProp : isMobileHook;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'combat' | 'social'>('all');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const combatCount = useMemo(() => MULTI_ACTOR_ANIMATIONS.filter(a => a.isCombat).length, []);
  const socialCount = useMemo(() => MULTI_ACTOR_ANIMATIONS.filter(a => !a.isCombat).length, []);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return MULTI_ACTOR_ANIMATIONS.filter(a => {
      if (filter === 'combat' && !a.isCombat) return false;
      if (filter === 'social' && a.isCombat) return false;
      if (!q) return true;
      return (
        a.label.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        a.animA.toLowerCase().includes(q) ||
        a.animB.toLowerCase().includes(q) ||
        a.tags?.some(tag => tag.toLowerCase().includes(q))
      );
    });
  }, [search, filter]);

  // Focus automatique et sélection complète du texte pour saisie/écrasement direct
  useEffect(() => {
    if (autoFocus && searchInputRef.current) {
      searchInputRef.current.focus();
      searchInputRef.current.select();
    }
  }, [autoFocus]);

  // Échap pour fermer
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Défilement automatique vers l'élément sélectionné
  useEffect(() => {
    if (activeMultiActorId && containerRef.current) {
      containerRef.current.querySelector('.active-anim-item')?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeMultiActorId, search, filter]);

  const handleSelect = (anim: MultiActorAnimationDef, keepOpen = false) => {
    resetAppIdle();
    onSelectMultiActorAnim(anim, keepOpen);
    if (!keepOpen) onClose?.();
  };

  const handleClearMultiActor = () => {
    resetAppIdle();
    onSelectMultiActorAnim(undefined);
    onClose?.();
  };

  const handleRandom = () => {
    resetAppIdle();
    const pool = filteredList.filter(a => a.id !== activeMultiActorId);
    const list = pool.length > 0 ? pool : filteredList;
    if (list.length > 0) {
      const rand = list[Math.floor(Math.random() * list.length)];
      handleSelect(rand);
    }
  };

  const selectNextMultiActor = (direction: 1 | -1) => {
    if (!filteredList.length) return;
    const index = filteredList.findIndex(anim => anim.id === activeMultiActorId);
    const nextIndex = index === -1
      ? (direction === 1 ? 0 : filteredList.length - 1)
      : (index + direction + filteredList.length) % filteredList.length;
    handleSelect(filteredList[nextIndex], true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      selectNextMultiActor(e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  return (
    <div
      className="d-flex flex-column bg-transparent overflow-hidden text-dark"
      style={{ maxHeight, minHeight: 0, outline: 'none' }}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* En-tête */}
      <div className="d-flex flex-shrink-0 align-items-center justify-content-between p-2 border-bottom">
        <span className="fw-semibold small text-truncate">
          <i className="bi bi-people-fill text-primary" aria-hidden="true" /> {title}
        </span>
        {onClose && (
          <button
            type="button"
            className="btn btn-sm btn-close ms-auto"
            onClick={onClose}
            aria-label="Fermer"
            style={{ fontSize: '10px' }}
          />
        )}
      </div>

      {/* Barre de recherche et actions rapides */}
      <div className="p-2 border-bottom flex-shrink-0">
        <div className="input-group input-group-sm mb-1.5">
          <span className="input-group-text bg-light text-muted border-end-0">
            <i className="bi bi-search" aria-hidden="true" />
          </span>
          <input
            ref={searchInputRef}
            type="text"
            className="form-control border-start-0 ps-0"
            placeholder="Filtrer texte ou flèches..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            onFocus={e => e.currentTarget.select()}
            style={{ fontSize: isMobile ? '13px' : '11px' }}
          />
          {search && (
            <button
              className="btn btn-outline-secondary border-start-0"
              type="button"
              onClick={() => setSearch('')}
              aria-label="Effacer la recherche"
              style={{ fontSize: '10px' }}
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </button>
          )}
          <button
            className="btn btn-warning text-dark fw-bold border-start-0 px-2"
            type="button"
            onClick={handleRandom}
            title="Choisir une animation multi-acteurs au hasard"
            style={{ fontSize: '10px' }}
          >
            <i className="bi bi-shuffle" aria-hidden="true" /> Aléatoire
          </button>
        </div>

        {/* Filtres Catégories */}
        <div className="btn-group btn-group-sm w-100 mb-1" role="group" aria-label="Filtres multiActor">
          <button
            type="button"
            className={`btn py-1 px-2 ${filter === 'all' ? 'btn-primary' : 'btn-outline-secondary bg-white text-dark'}`}
            style={{ fontSize: isMobile ? '12px' : '10.5px' }}
            onClick={() => setFilter('all')}
          >
            Toutes ({MULTI_ACTOR_ANIMATIONS.length})
          </button>
          <button
            type="button"
            className={`btn py-1 px-2 ${filter === 'combat' ? 'btn-primary' : 'btn-outline-secondary bg-white text-dark'}`}
            style={{ fontSize: isMobile ? '12px' : '10.5px' }}
            onClick={() => setFilter('combat')}
          >
            Combat 🥋 ({combatCount})
          </button>
          <button
            type="button"
            className={`btn py-1 px-2 ${filter === 'social' ? 'btn-primary' : 'btn-outline-secondary bg-white text-dark'}`}
            style={{ fontSize: isMobile ? '12px' : '10.5px' }}
            onClick={() => setFilter('social')}
          >
            Danse & MultiActor 💃 ({socialCount})
          </button>
        </div>

        {/* Info & action Quitter */}
        <div className="d-flex align-items-center gap-2 my-2">
          <div className="btn-group btn-group-sm" role="group" aria-label="Parcourir les animations multiActor">
            <button type="button" className="btn btn-outline-secondary" disabled={!filteredList.length} onClick={() => selectNextMultiActor(-1)} aria-label="Animation multi-acteurs précédente" title="Animation précédente (flèche haut)">
              <i className="bi bi-arrow-up" aria-hidden="true" /> Précédente
            </button>
            <button type="button" className="btn btn-outline-secondary" disabled={!filteredList.length} onClick={() => selectNextMultiActor(1)} aria-label="Animation multi-acteurs suivante" title="Animation suivante (flèche bas)">
              Suivante <i className="bi bi-arrow-down" aria-hidden="true" />
            </button>
          </div>
          <span className="small text-muted">↑ / ↓</span>
        </div>
        <div className="d-flex align-items-center justify-content-between px-1 text-muted small" style={{ fontSize: '10px' }}>
          <span>{filteredList.length} animation{filteredList.length > 1 ? 's' : ''} multiActor</span>
          {activeMultiActorId && (
            <button
              type="button"
              className="btn btn-link btn-sm p-0 text-danger text-decoration-none fw-semibold"
              style={{ fontSize: '10px' }}
              onClick={handleClearMultiActor}
            >
              <i className="bi bi-x-circle me-1" aria-hidden="true" />Quitter la scène multi-acteurs
            </button>
          )}
        </div>
      </div>

      {/* Liste des animations */}
      <div
        ref={containerRef}
        className="overflow-auto flex-grow-1"
        style={{ maxHeight: listMaxHeight, minHeight: 0, scrollBehavior: 'smooth' }}
      >
        {filteredList.length === 0 ? (
          <div className="p-3 text-center text-muted small">
            Aucune animation multi-acteurs ne correspond au filtre
          </div>
        ) : (
          filteredList.map(anim => {
            const isActive = activeMultiActorId === anim.id;

            return (
              <div
                key={anim.id}
                className={`d-flex align-items-center justify-content-between border-bottom px-2 py-2 ${
                  isActive
                    ? 'active-anim-item bg-primary text-white fw-bold shadow-sm'
                    : 'bg-transparent hover-bg-light text-dark'
                }`}
                style={{ fontSize: isMobile ? '13px' : '11px', cursor: 'pointer', transition: 'all 0.15s ease' }}
                onClick={() => handleSelect(anim)}
              >
                <div className="d-flex align-items-center flex-wrap flex-grow-1 gap-1.5 me-2">
                  {isActive && <i className="bi bi-play-fill" aria-hidden="true" />}
                  <span className="fs-6 me-1 flex-shrink-0" role="img" aria-label={anim.label}>
                    {anim.icon}
                  </span>
                  <span className="text-wrap text-break" title={anim.label}>
                    {anim.label}
                  </span>
                  <span
                    className={`badge ${
                      isActive ? 'bg-light text-dark' : 'bg-secondary-subtle text-secondary-emphasis'
                    } flex-shrink-0 ms-1`}
                    style={{ fontSize: '8.5px' }}
                  >
                    <i className="bi bi-stopwatch" aria-hidden="true" /> {anim.duration.toFixed(1)}s
                  </span>
                  <span
                    className={`badge ${
                      isActive
                        ? 'bg-white bg-opacity-25 text-white'
                        : anim.isCombat
                        ? 'bg-warning-subtle text-dark'
                        : 'bg-info-subtle text-dark'
                    } flex-shrink-0 ms-1`}
                    style={{ fontSize: '8.5px' }}
                  >
                    {anim.isCombat ? 'Combat' : 'Danse'}
                  </span>
                </div>

                {isActive && (
                  <i className="bi bi-check-lg fs-6 text-white flex-shrink-0 ms-2" aria-hidden="true" />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
