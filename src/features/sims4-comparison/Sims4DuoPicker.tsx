import { useState } from 'react';
import type { Sims4DuoLoop } from './sims4Duos';
import { Sims4FavoriteButton } from './Sims4FavoriteButton';
import { useSims4Favorites } from './sims4Favorites';
import { sims4CatalogClipKey, sims4CatalogSearchText } from './sims4Types';

export function Sims4DuoPicker({ loops, categories, category, activeClipKey, onCategory, onSelect }: {
  loops: Sims4DuoLoop[];
  categories: string[];
  category: string;
  activeClipKey: string;
  onCategory: (category: string) => void;
  onSelect: (loop: Sims4DuoLoop) => void;
}) {
  const [query, setQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const { favorites, toggleFavorite } = useSims4Favorites();
  const search = query.trim().toLowerCase();
  const favoriteCount = loops.reduce((count, loop) => count + (favorites.has(sims4CatalogClipKey(loop.x)) ? 1 : 0), 0);
  const matching = loops.filter(loop =>
    (!onlyFavorites || favorites.has(sims4CatalogClipKey(loop.x))) &&
    (loop.label.toLowerCase().includes(search) || sims4CatalogSearchText(loop.x).includes(search))
  );
  const isActiveFavorite = favorites.has(activeClipKey);
  return (
    <>
      <label className="form-label small mb-0 fw-semibold" htmlFor="sims4-duo-category">Catégorie</label>
      <select id="sims4-duo-category" className="form-select form-select-sm" value={category}
        onChange={event => onCategory(event.target.value)}>
        <option value="all">Toutes</option>
        {categories.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
      <input type="search" className="form-control form-control-sm" aria-label="Rechercher une boucle"
        placeholder="Rechercher une boucle" value={query} onChange={event => setQuery(event.target.value)} />
      <label className="form-check-label small d-inline-flex align-items-center gap-1">
        <input
          type="checkbox"
          className="form-check-input mt-0"
          checked={onlyFavorites}
          onChange={event => setOnlyFavorites(event.target.checked)}
        />
        <i className={`bi ${onlyFavorites ? 'bi-star-fill' : 'bi-star'} text-warning`} aria-hidden="true" />
        Favoris ({favoriteCount})
      </label>
      <label className="form-label small mb-0 fw-semibold" htmlFor="sims4-duo">Animation</label>
      <div className="input-group input-group-sm">
        <Sims4FavoriteButton
          active={isActiveFavorite}
          disabled={!activeClipKey}
          onToggle={() => toggleFavorite(activeClipKey)}
        />
        <select id="sims4-duo" className="form-select form-select-sm"
          value={matching.some(loop => sims4CatalogClipKey(loop.x) === activeClipKey) ? activeClipKey : ''}
          disabled={matching.length === 0} onChange={event => {
            const loop = matching.find(loop => sims4CatalogClipKey(loop.x) === event.target.value);
            if (loop) onSelect(loop);
          }}>
          <option value="" disabled>{matching.length ? 'Choisir une boucle' : 'Aucune boucle trouvée'}</option>
          {matching.map(loop => {
            const key = sims4CatalogClipKey(loop.x);
            return <option key={key} value={key}>{favorites.has(key) ? `★ ${loop.label}` : loop.label}</option>;
          })}
        </select>
      </div>
    </>
  );
}
