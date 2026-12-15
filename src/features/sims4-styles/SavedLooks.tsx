import { useEffect, useState } from 'react';
import type { Actor } from './stylesCatalog';
import { DEFAULT_FACE_SHAPE, isFaceShape, type FaceShape } from './faceShape';

interface SavedLook {
  name: string;
  partIds: string[];
  faceShape?: FaceShape;
}

function isSavedLook(value: unknown): value is SavedLook {
  if (!value || typeof value !== 'object') return false;
  const { name, partIds, faceShape } = value as Partial<SavedLook>;
  return typeof name === 'string' && name.trim() !== ''
    && Array.isArray(partIds) && partIds.length > 0
    && partIds.every(id => typeof id === 'string')
    && new Set(partIds).size === partIds.length
    && (faceShape === undefined || isFaceShape(faceShape));
}

function readLooks(key: string): SavedLook[] {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  const looks: unknown = JSON.parse(raw);
  if (!Array.isArray(looks) || !looks.every(isSavedLook)
    || new Set(looks.map(look => look.name)).size !== looks.length) {
    throw new Error('Données de looks invalides.');
  }
  return looks;
}

function loadLooks(key: string) {
  try {
    return { looks: readLooks(key), error: '' };
  } catch {
    return { looks: [], error: 'Impossible de lire les looks enregistrés dans ce navigateur.' };
  }
}

export function SavedLooks({ actor, partIds, faceShape, onApply }: {
  actor: Actor;
  partIds?: string[];
  faceShape: FaceShape;
  onApply: (ids: string[], faceShape: FaceShape) => void;
}) {
  const key = `room-3d:sims4-styles:looks:${actor}`;
  const [{ looks, error: loadError }, setStored] = useState(() => loadLooks(key));
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) {
        setStored(loadLooks(key));
        setStatus('');
        setError('');
      }
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function updateLooks(update: (current: SavedLook[]) => SavedLook[] | undefined, success: string) {
    setStatus('');
    setError('');
    try {
      const next = update(readLooks(key));
      if (!next) return false;
      localStorage.setItem(key, JSON.stringify(next));
      setStored({ looks: next, error: '' });
      setStatus(success);
      return true;
    } catch {
      setError('Impossible d’enregistrer la modification dans ce navigateur.');
      return false;
    }
  }

  return (
    <div className="border-top mt-3 pt-3">
      <h3 className="h6 mb-2">Looks enregistrés</h3>
      <form className="d-flex flex-wrap align-items-end gap-2" onSubmit={event => {
        event.preventDefault();
        const label = name.trim();
        if (!partIds?.length || !label) return;
        if (updateLooks(current => {
          if (current.some(look => look.name === label)) {
            setError('Un look porte déjà ce nom pour ce personnage.');
            return;
          }
          return [...current, { name: label, partIds, faceShape }];
        }, `« ${label} » enregistré.`)) setName('');
      }}>
        <label className="small flex-grow-1">
          Nom du look
          <input className="form-control form-control-sm" value={name} onChange={event => setName(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-sm style-accent" disabled={!partIds?.length || !name.trim()}>
          Enregistrer le look
        </button>
      </form>
      {looks.length > 0 && <ul className="list-unstyled d-grid gap-2 mt-3 mb-0">
        {looks.map(look => (
          <li key={look.name} className="d-flex flex-wrap align-items-center gap-2">
            <span className="small fw-semibold text-break me-auto">{look.name}</span>
            <button type="button" className="btn btn-sm style-outline" disabled={!partIds}
              aria-label={`Porter « ${look.name} »`} onClick={() => {
                setError('');
                setStatus('');
                try {
                  onApply(look.partIds, look.faceShape ?? DEFAULT_FACE_SHAPE);
                  setStatus(`« ${look.name} » appliqué.`);
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : String(reason));
                }
              }}>
              Porter
            </button>
            <button type="button" className="btn btn-sm style-outline"
              aria-label={`Supprimer « ${look.name} »`}
              onClick={() => updateLooks(current => current.filter(item => item.name !== look.name), `« ${look.name} » supprimé.`)}>
              Supprimer
            </button>
          </li>
        ))}
      </ul>}
      {(error || loadError) && <p className="small text-danger mt-2 mb-0" role="alert">{error || loadError}</p>}
      {status && <p className="small mt-2 mb-0" role="status">{status}</p>}
    </div>
  );
}
