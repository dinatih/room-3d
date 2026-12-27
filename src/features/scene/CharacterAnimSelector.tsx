/**
 * CharacterAnimSelector.tsx — Sélecteur d'animations humaines dans la preview 3D (fiche Personnages).
 * Partage exactement le même catalogue et les mêmes catégories que Inventaire > Animations.
 */
import { useState, useRef, useEffect, useMemo } from 'react';
import { getAnimationDef } from './animations/animationResolver';
import { resetAppIdle } from './idleState';
import { useIsMobile } from '@shared/hooks/useIsMobile';
import { useAnimPreviewStore } from '@features/inventory/useAnimPreviewStore';
import {
  APP_ANIMATIONS_CATALOG,
  APP_ANIMATION_CATEGORIES,
  findAppAnimation,
  normalizeAnimSearch,
} from '@features/inventory/appAnimationsCatalog';

const CATEGORY_ICONS: Record<string, string> = {
  base: 'bi-person-standing',
  sims_walk: 'bi-person-walking',
  kitchen: 'bi-cup-hot',
  bathroom: 'bi-droplet',
  lounge: 'bi-sun',
  seating_sleep: 'bi-moon',
  social: 'bi-people',
  exercise: 'bi-music-note-beamed',
  yoga: 'bi-flower1',
};

export const ANIM_CATEGORIES = APP_ANIMATION_CATEGORIES.map(cat => ({
  key: cat.id,
  label: cat.label,
  icon: CATEGORY_ICONS[cat.id] ?? 'bi-film',
}));

const VALID_CATEGORY_KEYS = new Set(ANIM_CATEGORIES.map(c => c.key));

export function getAnimCategory(val: string): string {
  return findAppAnimation(val)?.category ?? getAnimationDef(val)?.category ?? 'base';
}

export const normalizeSearchStr = normalizeAnimSearch;

/** Options d'animations dérivées directement du catalogue humain de Inventaire > Animations */
export const ENHANCED_ANIM_OPTIONS = APP_ANIMATIONS_CATALOG.map(entry => {
  const catObj = ANIM_CATEGORIES.find(c => c.key === entry.category);
  return {
    value: entry.clipId,
    label: entry.label,
    aliases: entry.aliases,
    defId: entry.aliases?.[0],
    defPath: undefined as string | undefined,
    category: entry.category,
    catIcon: catObj?.icon,
    catLabel: entry.categoryLabel,
    duration: entry.duration,
    isPose: false,
    filename: entry.clipId,
    searchIndex: entry.searchIndex,
  };
});

export function getFilteredAnimOptions(search: string, categories: string[], sortByDuration = false) {
  const q = normalizeSearchStr(search).trim();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const activeCategories = categories.filter(c => VALID_CATEGORY_KEYS.has(c));
  const filtered = ENHANCED_ANIM_OPTIONS.filter(a => {
    if (activeCategories.length > 0 && !activeCategories.includes(a.category)) return false;
    if (tokens.length === 0) return true;
    return tokens.every(token => a.searchIndex.includes(token));
  });
  if (sortByDuration) {
    filtered.sort((a, b) => {
      if (a.duration === undefined) return b.duration === undefined ? 0 : 1;
      if (b.duration === undefined) return -1;
      return b.duration - a.duration;
    });
  }
  return filtered;
}

const CATEGORY_COUNTS = ENHANCED_ANIM_OPTIONS.reduce<Record<string, number>>((acc, a) => {
  acc[a.category] = (acc[a.category] || 0) + 1;
  return acc;
}, {});

export interface CharacterAnimSelectorProps {
  activeAnimValue?: string;
  onSelectAnim: (animValue: string, keepOpen?: boolean) => void;
  maxHeight?: string | number;
  listMaxHeight?: string | number;
  isMobile?: boolean;
  onClose?: () => void;
  title?: string;
  autoFocus?: boolean;
}

export function CharacterAnimSelector({
  activeAnimValue = 'idle_standing',
  onSelectAnim,
  maxHeight = '70vh',
  listMaxHeight = '50vh',
  isMobile: isMobileProp,
  onClose,
  title,
  autoFocus = false,
}: CharacterAnimSelectorProps) {
  const isMobileHook = useIsMobile();
  const isMobile = isMobileProp !== undefined ? isMobileProp : isMobileHook;

  const animSearch = useAnimPreviewStore(state => state.animSearch);
  const rawSelectedCategories = useAnimPreviewStore(state => state.selectedCategories);
  const selectedCategories = useMemo(
    () => rawSelectedCategories.filter(c => VALID_CATEGORY_KEYS.has(c)),
    [rawSelectedCategories]
  );
  const sortByDuration = useAnimPreviewStore(state => state.sortByDuration);
  const setAnimSearch = useAnimPreviewStore(state => state.setAnimSearch);
  const setSelectedCategories = useAnimPreviewStore(state => state.setSelectedCategories);
  const setSortByDuration = useAnimPreviewStore(state => state.setSortByDuration);

  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [copiedAnim, setCopiedAnim] = useState<string | null>(null);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const animsContainerRef = useRef<HTMLDivElement>(null);

  const handleSelect = (val: string) => {
    resetAppIdle();
    onSelectAnim(val);
  };

  const handleCopy = (val: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    navigator.clipboard.writeText(val);
    setCopiedAnim(val);
    setTimeout(() => setCopiedAnim(null), 2000);
  };

  useEffect(() => {
    if (!categoryDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (categoryDropdownRef.current && !categoryDropdownRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [categoryDropdownOpen]);

  useEffect(() => {
    if (autoFocus && searchInputRef.current) {
      searchInputRef.current.focus();
      searchInputRef.current.select();
    }
  }, [autoFocus]);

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

  useEffect(() => {
    if (activeAnimValue && animsContainerRef.current) {
      animsContainerRef.current.querySelector('.active-anim-item')?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeAnimValue]);

  const filteredAnims = useMemo(
    () => getFilteredAnimOptions(animSearch, selectedCategories, sortByDuration),
    [animSearch, selectedCategories, sortByDuration]
  );

  const activeEntry = useMemo(() => findAppAnimation(activeAnimValue), [activeAnimValue]);

  const selectNextAnim = (dir: 1 | -1) => {
    resetAppIdle();
    if (!filteredAnims.length) return;
    const targetVal = activeEntry?.clipId ?? activeAnimValue;
    const idx = filteredAnims.findIndex(a => a.value === targetVal);
    const nextIdx = idx === -1 ? 0 : (idx + dir + filteredAnims.length) % filteredAnims.length;
    onSelectAnim(filteredAnims[nextIdx].value, true);
  };

  const playRandomAnim = () => {
    resetAppIdle();
    const targetVal = activeEntry?.clipId ?? activeAnimValue;
    const pool = filteredAnims.filter(a => a.value !== targetVal);
    const list = pool.length ? pool : filteredAnims;
    if (list.length) handleSelect(list[Math.floor(Math.random() * list.length)].value);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      selectNextAnim(e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  return (
    <div
      ref={categoryDropdownRef}
      className="d-flex flex-column bg-transparent overflow-hidden text-dark"
      style={{ maxHeight, minHeight: 0, outline: 'none' }}
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {(title || onClose) && (
        <div className="d-flex flex-shrink-0 align-items-center justify-content-between p-2 border-bottom">
          {title && <span className="fw-semibold small text-truncate"><i className="bi bi-film text-primary" aria-hidden="true" /> {title}</span>}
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
      )}

      <div className="p-2 border-bottom flex-shrink-0">
        <div className="input-group input-group-sm mb-1.5">
          <span className="input-group-text bg-light text-muted border-end-0"><i className="bi bi-search" aria-hidden="true" /></span>
          <input
            ref={searchInputRef}
            type="text"
            className="form-control border-start-0 ps-0"
            placeholder="Filtrer texte ou flèches..."
            value={animSearch}
            onChange={e => setAnimSearch(e.target.value)}
            onFocus={e => e.currentTarget.select()}
            onKeyDown={handleKeyDown}
            style={{ fontSize: isMobile ? '13px' : '11px' }}
          />
          {animSearch && (
            <button className="btn btn-outline-secondary border-start-0" type="button" onClick={() => setAnimSearch('')} aria-label="Effacer la recherche" style={{ fontSize: '10px' }}>
              <i className="bi bi-x-lg" aria-hidden="true" />
            </button>
          )}
          <button
            className="btn btn-warning text-dark fw-bold border-start-0 px-2"
            type="button"
            onClick={playRandomAnim}
            title="Jouer une animation au hasard parmi la sélection"
            style={{ fontSize: '10px' }}
          >
            <i className="bi bi-shuffle" aria-hidden="true" /> Aléatoire
          </button>
        </div>

        <div className="mb-1.5">
          <div className="btn-group btn-group-sm w-100" role="group" aria-label="Filtres de catégories">
            <button
              type="button"
              className={`btn flex-grow-1 overflow-hidden text-start d-flex justify-content-between align-items-center py-1 px-2 ${
                selectedCategories.length > 0 ? 'btn-primary' : 'btn-outline-secondary bg-white text-dark'
              }`}
              style={{ fontSize: isMobile ? '12px' : '11px' }}
              onClick={() => setCategoryDropdownOpen(v => !v)}
              aria-expanded={categoryDropdownOpen}
            >
              <span className="text-truncate">
                <i className="bi bi-folder" aria-hidden="true" /> <strong>Catégories :</strong> {selectedCategories.length === 0
                  ? `Toutes (${ANIM_CATEGORIES.length})`
                  : `${selectedCategories.map(k => ANIM_CATEGORIES.find(c => c.key === k)?.label).join(', ')} (${selectedCategories.length})`
                }
              </span>
              <i className={`bi ${categoryDropdownOpen ? 'bi-chevron-up' : 'bi-chevron-down'} ms-1 opacity-75`} aria-hidden="true" />
            </button>

            {selectedCategories.length > 0 && (
              <button
                type="button"
                className="btn btn-primary px-2 flex-shrink-0"
                style={{ fontSize: '10px' }}
                onClick={() => setSelectedCategories([])}
                title="Réinitialiser toutes les catégories"
                aria-label="Tout désélectionner"
              >
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="text-muted small px-1 d-flex align-items-center justify-content-between gap-1" style={{ fontSize: '9px' }}>
          <span>{filteredAnims.length} animation{filteredAnims.length > 1 ? 's' : ''}</span>
          <button
            type="button"
            className={`btn btn-sm py-0 px-1 ${sortByDuration ? 'btn-primary' : 'btn-outline-secondary bg-white text-dark'}`}
            aria-pressed={sortByDuration}
            title="Trier par durée : de la plus longue à la plus courte"
            onClick={() => setSortByDuration(!sortByDuration)}
          >
            <i className="bi bi-sort-numeric-down-alt" aria-hidden="true" /> Durée
          </button>
          <span className="text-muted"><i className="bi bi-arrow-down-up" aria-hidden="true" /> Flèches Clavier</span>
        </div>
      </div>

      {categoryDropdownOpen && (
        <div
          className="p-2 overflow-auto flex-grow-1"
          style={{ maxHeight: listMaxHeight, minHeight: 0 }}
        >
          <div className="d-flex justify-content-between align-items-center mb-1.5 pb-1 border-bottom">
            <button
              type="button"
              className="btn btn-link btn-sm p-0 text-decoration-none fw-semibold"
              style={{ fontSize: '10.5px' }}
              onClick={() => setSelectedCategories(ANIM_CATEGORIES.map(c => c.key))}
            >
              <i className="bi bi-check-all" aria-hidden="true" /> Tout cocher
            </button>
            <button
              type="button"
              className="btn btn-link btn-sm p-0 text-decoration-none text-secondary fw-semibold"
              style={{ fontSize: '10.5px' }}
              onClick={() => setSelectedCategories([])}
            >
              <i className="bi bi-x-lg" aria-hidden="true" /> Tout décocher
            </button>
          </div>

          <div className="d-flex flex-column gap-1">
            {ANIM_CATEGORIES.map(cat => {
              const isChecked = selectedCategories.includes(cat.key);
              return (
                <label
                  key={cat.key}
                  className={`d-flex align-items-center justify-content-between px-2 py-1 rounded cursor-pointer mb-0 ${
                    isChecked ? 'bg-primary-subtle text-primary-emphasis fw-semibold' : 'hover-bg-light text-dark'
                  }`}
                  style={{ fontSize: '11px', cursor: 'pointer', userSelect: 'none' }}
                >
                  <span className="d-flex align-items-center gap-1.5">
                    <input
                      type="checkbox"
                      className="form-check-input mt-0 me-1.5"
                      checked={isChecked}
                      onChange={() => setSelectedCategories(
                        isChecked ? selectedCategories.filter(k => k !== cat.key) : [...selectedCategories, cat.key]
                      )}
                    />
                    <span><i className={`bi ${cat.icon}`} aria-hidden="true" /> {cat.label}</span>
                  </span>
                  <span className={`badge ${isChecked ? 'bg-primary text-white' : 'bg-secondary-subtle text-secondary-emphasis'}`} style={{ fontSize: '9px' }}>
                    {CATEGORY_COUNTS[cat.key] || 0}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div ref={animsContainerRef} className={categoryDropdownOpen ? 'd-none' : 'overflow-auto flex-grow-1'} style={{ maxHeight: listMaxHeight, minHeight: 0, position: 'relative', scrollBehavior: 'smooth' }}>
        {filteredAnims.length === 0 ? (
          <div className="p-3 text-center text-muted small">
            Aucune animation ne correspond aux filtres actuels
          </div>
        ) : (
          filteredAnims.map(anim => {
            const isActive = (activeEntry?.clipId ?? activeAnimValue) === anim.value || anim.aliases?.includes(activeAnimValue);

            return (
              <div
                key={anim.value}
                className={`d-flex align-items-center justify-content-between border-bottom px-2 py-2 ${
                  isActive ? 'active-anim-item bg-danger text-white fw-bold shadow-sm' : 'bg-transparent hover-bg-light text-dark'
                }`}
                style={{ fontSize: isMobile ? '13px' : '11px', cursor: 'pointer', transition: 'all 0.15s ease' }}
                onClick={() => handleSelect(anim.value)}
              >
                <div className="d-flex flex-column flex-grow-1 overflow-hidden me-2">
                  <div className="d-flex align-items-center flex-wrap gap-1">
                    {isActive && <i className="bi bi-play-fill" aria-hidden="true" />}
                    <span className="text-wrap text-break" title={anim.label}>{anim.label}</span>
                    {anim.catIcon && (
                      <span
                        className={`badge ${isActive ? 'bg-white bg-opacity-25 text-white' : 'bg-secondary-subtle text-secondary-emphasis'} ms-1 fw-normal`}
                        style={{ fontSize: '8px', letterSpacing: '0.02em', flexShrink: 0 }}
                        title={`Catégorie: ${anim.catLabel}`}
                      >
                        <i className={`bi ${anim.catIcon}`} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <code className={`text-truncate ${isActive ? 'text-white-50' : 'text-muted'}`} style={{ fontSize: '10px' }}>
                    {anim.value}
                  </code>
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${isActive ? 'btn-light text-danger border-0' : 'btn-outline-secondary border-0'} p-1 shrink-0`}
                  style={{ fontSize: '10px', lineHeight: 1 }}
                  onClick={(e) => handleCopy(anim.value, e)}
                  title={`Copier "${anim.value}"`}
                >
                  <i className={`bi ${copiedAnim === anim.value ? 'bi-check-lg' : 'bi-clipboard'}`} aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
