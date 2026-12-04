import { useState } from 'react';
import { CUDDLE_DUO } from './sims4Asm';
import type { Sims4Duo } from './sims4Duos';

export function Sims4DuoPicker({ duos, selected, onSelect }: {
  duos: Sims4Duo[];
  selected: Sims4Duo;
  onSelect: (duo: Sims4Duo) => void;
}) {
  const [query, setQuery] = useState('');
  const matching = duos.filter(duo => duo === selected || duo.id.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <input type="search" className="form-control form-control-sm" aria-label="Rechercher un duo"
        placeholder="Rechercher un duo" value={query} onChange={event => setQuery(event.target.value)} />
      <label className="form-label small mb-0 fw-semibold" htmlFor="sims4-duo">Interaction</label>
      <select id="sims4-duo" className="form-select form-select-sm" value={selected.id} onChange={event => {
        const duo = duos.find(duo => duo.id === event.target.value);
        if (duo) onSelect(duo);
      }}>
        {matching.map(duo => (
          <option key={duo.id} value={duo.id}>
            {duo.id === CUDDLE_DUO ? 'Cuddle endormi au lit' : duo.id.slice('a2a_'.length).replace(/_/g, ' ')}
            {duo.phases.length > 1 ? ` · ${duo.phases.length} phases` : ''}
          </option>
        ))}
      </select>
    </>
  );
}
