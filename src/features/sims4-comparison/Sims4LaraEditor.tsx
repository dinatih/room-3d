import { useEffect, useState } from 'react';
import { SIMS4_LARA_DEFAULT_LOOK, sims4LaraLookPath, type Sims4LaraLook } from './sims4Lara';
import { SIMS4_LUCIA_GLB_PATH } from './sims4Lucia';
import { SIMS4_CLOTHING_INDEX_PATH, type Sims4ClothingIndexJson } from './sims4Types';

const MORPHS: Record<Sims4LaraLook['morph'], string> = {
  standard: 'Standard',
  thin: 'Mince',
  curvy: 'Ronde',
  fit: 'Athlétique',
};

const PARTS = { top: 'Haut', bottom: 'Bas', fullBody: 'Tenue', shoes: 'Chaussures', hair: 'Coiffure' };

function itemLabel(name: string) {
  return name.replace(/^yf(?:Top|Bottom|Body|Shoes|Hair)_/i, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
}

export function Sims4LaraEditor({ look, disabled, onApply, onClose }: {
  look: Sims4LaraLook;
  disabled: boolean;
  onApply: (look: Sims4LaraLook, path: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(look);
  const [categories, setCategories] = useState<Sims4ClothingIndexJson['categories']>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void fetch(SIMS4_CLOTHING_INDEX_PATH, { signal: request.signal }).then(async response => {
      if (!response.ok) throw new Error(`Catalogue Sims 4 indisponible (${response.status}).`);
      setCategories(((await response.json()) as Sims4ClothingIndexJson).categories);
    }).catch((failure: unknown) => {
      if (!request.signal.aborted) setError(String(failure));
    });
    return () => request.abort();
  }, []);

  async function apply() {
    if (!categories) return;
    setSaving(true);
    setError('');
    try {
      const path = sims4LaraLookPath(draft, categories);
      const response = await fetch(path);
      if (!response.ok) throw new Error(`Le Studio n’a pas pu générer cette tenue (${response.status}).`);
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67) {
        throw new Error('Le Studio n’a pas reçu de modèle Sims 4.');
      }
      onApply(draft, path);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  }

  const slots = draft.kind === 't' ? ['top', 'bottom', 'shoes', 'hair'] as const : ['fullBody', 'shoes', 'hair'] as const;
  return (
    <section aria-label="Personnaliser Lara Sim" className="w-100 border-top border-secondary pt-2">
      <fieldset disabled={disabled || saving || !categories} className="d-flex flex-column gap-2">
        <div className="row g-2">
          <label className="col-6">Morphologie
            <select className="form-select form-select-sm" value={draft.morph} onChange={event => {
              const morph = event.target.value as Sims4LaraLook['morph'];
              setDraft(current => ({ ...current, morph }));
            }}>
              {Object.entries(MORPHS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="col-6">Type de tenue
            <select className="form-select form-select-sm" value={draft.kind} onChange={event => {
              const kind = event.target.value as Sims4LaraLook['kind'];
              setDraft(current => ({ ...current, kind, fullBody: current.fullBody || categories?.fullBody[0] || '' }));
            }}>
              <option value="t">Haut et bas</option>
              <option value="f">Tenue complète</option>
            </select>
          </label>
          {slots.map(slot => <label key={slot} className="col-6">{PARTS[slot]}
            <select className="form-select form-select-sm" value={draft[slot]} onChange={event => {
              const value = event.target.value;
              setDraft(current => ({ ...current, [slot]: value }));
            }}>
              {categories?.[slot].map(name => <option key={name} value={name}>{itemLabel(name)}</option>)}
            </select>
          </label>)}
        </div>
        <div className="d-flex flex-wrap gap-3">
          <label className="form-check mb-0">
            <input className="form-check-input" type="checkbox" checked={draft.glasses} onChange={event => setDraft({ ...draft, glasses: event.target.checked })} />
            Lunettes
          </label>
          <label className="form-check mb-0">
            <input className="form-check-input" type="checkbox" checked={draft.gloves} onChange={event => setDraft({ ...draft, gloves: event.target.checked })} />
            Mitaines
          </label>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm btn-success" onClick={() => void apply()}>Appliquer à Lara Sim</button>
          <button type="button" className="btn btn-sm btn-outline-light" onClick={() => setDraft(SIMS4_LARA_DEFAULT_LOOK)}>Rétablir la tenue Lara</button>
          <button type="button" className="btn btn-sm btn-outline-info" onClick={() => onApply({ ...draft, morph: 'fit' }, SIMS4_LUCIA_GLB_PATH)}>Charger Lucia Sim</button>
        </div>
      </fieldset>
      {saving && <p className="mb-0 mt-2" role="status">Assemblage de Lara Sim…</p>}
      {error && <p className="mb-0 mt-2 text-warning" role="alert">{error}</p>}
      <button type="button" className="btn btn-sm btn-link link-light p-0 mt-1" disabled={saving} onClick={onClose}>Fermer la personnalisation</button>
    </section>
  );
}
