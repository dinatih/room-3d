import { useEffect, useMemo, useState } from 'react';
import { useSceneStore } from '../../store/useSceneStore';
import {
  loadPetInteractionsCatalog,
  PET_CATEGORY_LABELS,
  type PetInteractionsCatalog,
} from './petInteractionsCatalog';
import { petInteractionManager, type PetActorId } from './petInteractionManager';

type TabKey =
  | 'all_ready'
  | 'affection'
  | 'play'
  | 'care'
  | 'training'
  | 'carry'
  | 'dog2dog'
  | 'walk'
  | 'puppy'
  | 'vet'
  | 'react'
  | 'object'
  | 'simSolo'
  | 'thumbnail';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'all_ready', label: 'Scène (prêts)' },
  { key: 'affection', label: PET_CATEGORY_LABELS.affection },
  { key: 'play', label: PET_CATEGORY_LABELS.play },
  { key: 'care', label: PET_CATEGORY_LABELS.care },
  { key: 'training', label: PET_CATEGORY_LABELS.training },
  { key: 'carry', label: PET_CATEGORY_LABELS.carry },
  { key: 'dog2dog', label: PET_CATEGORY_LABELS.dog2dog },
  { key: 'walk', label: PET_CATEGORY_LABELS.walk },
  { key: 'react', label: PET_CATEGORY_LABELS.react },
  { key: 'object', label: PET_CATEGORY_LABELS.object },
  { key: 'simSolo', label: PET_CATEGORY_LABELS.simSolo },
  { key: 'puppy', label: PET_CATEGORY_LABELS.puppy },
  { key: 'vet', label: PET_CATEGORY_LABELS.vet },
  { key: 'thumbnail', label: PET_CATEGORY_LABELS.thumbnail },
];

interface Entry {
  id: string;
  label: string;
  meta: string;
  kind: 'pair' | 'dogSolo' | 'simSolo';
  badge?: string;
  category: string;
  sceneReady: boolean;
}

export function PetCatalogModal() {
  const [openPet, setOpenPet] = useState<PetActorId | null>(null);
  const [catalog, setCatalog] = useState<PetInteractionsCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('all_ready');
  const [query, setQuery] = useState('');
  const [sessionsVersion, setSessionsVersion] = useState(0);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const petId = (e as CustomEvent<{ petId?: PetActorId }>).detail?.petId ?? 'ushiro';
      setOpenPet(petId);
      setError(null);
      loadPetInteractionsCatalog()
        .then(setCatalog)
        .catch(err => setError(err instanceof Error ? err.message : String(err)));
    };
    document.addEventListener('pet-catalog-open', onOpen);
    const unsub = petInteractionManager.subscribe(() => setSessionsVersion(v => v + 1));
    return () => {
      document.removeEventListener('pet-catalog-open', onOpen);
      unsub();
    };
  }, []);

  const entries = useMemo<Entry[]>(() => {
    if (!catalog) return [];
    const list: Entry[] = [];
    for (const seq of catalog.sequences) {
      list.push({
        id: seq.id,
        label: seq.label,
        meta: `${seq.steps.length} étapes · ${seq.spacingCm} cm`,
        kind: 'pair',
        badge: seq.prefix === 'al2al' ? 'Chien↔Chien' : 'Séquence',
        category: seq.category,
        sceneReady: seq.sceneReady,
      });
    }
    for (const pair of catalog.interactions) {
      list.push({
        id: pair.id,
        label: pair.label,
        meta: `${pair.duration.toFixed(1)} s · ${pair.spacingCm} cm · ${pair.prefix}`,
        kind: 'pair',
        badge: pair.prefix === 'al2al' ? 'Chien↔Chien' : pair.context !== 'ground' ? pair.context : undefined,
        category: pair.category,
        sceneReady: pair.sceneReady,
      });
    }
    for (const clip of catalog.dogReactSolo) {
      list.push({
        id: clip.id,
        label: clip.label,
        meta: `${clip.duration.toFixed(1)} s · solo`,
        kind: 'dogSolo',
        badge: 'Réaction',
        category: 'react',
        sceneReady: true,
      });
    }
    for (const clip of catalog.dogObjectClips) {
      list.push({
        id: clip.id,
        label: clip.label,
        meta: `${clip.duration.toFixed(1)} s · ${clip.objectCategory ?? 'objet'}`,
        kind: 'dogSolo',
        badge: 'Objet',
        category: 'object',
        sceneReady: false,
      });
    }
    for (const clip of catalog.simSoloPetClips) {
      list.push({
        id: clip.id,
        label: clip.label,
        meta: `${clip.duration.toFixed(1)} s · ${clip.sourceCategory ?? ''} · ${clip.posture ?? ''}`,
        kind: 'simSolo',
        badge: 'Sim seul',
        category: 'simSolo',
        sceneReady: clip.posture === 'standing',
      });
    }
    return list;
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter(entry => {
      if (tab === 'all_ready' && !entry.sceneReady) return false;
      if (tab !== 'all_ready' && entry.category !== tab) return false;
      if (!q) return true;
      return entry.label.toLowerCase().includes(q)
        || entry.id.toLowerCase().includes(q)
        || entry.meta.toLowerCase().includes(q);
    });
  }, [entries, tab, query]);

  const activeSessions = useMemo(
    () => petInteractionManager.getActiveSessions(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionsVersion, openPet],
  );

  if (!openPet) return null;

  const pets = petInteractionManager.listPets();
  const petLabel = pets.find(p => p.id === openPet)?.label ?? (openPet === 'ulotte' ? 'Ulotte' : 'Ushiro');

  const trigger = (entry: Entry) => {
    const simId = useSceneStore.getState().activeSimId ?? 'dinatih';
    if (entry.kind === 'pair') {
      void petInteractionManager.startPairOrSequence({ interactionId: entry.id, petAId: openPet, simId });
    } else if (entry.kind === 'dogSolo' && catalog) {
      const clip = catalog.dogReactSolo.find(c => c.id === entry.id)
        ?? catalog.dogObjectClips.find(c => c.id === entry.id);
      if (clip) void petInteractionManager.startDogSoloClip(openPet, clip);
    } else if (entry.kind === 'simSolo' && catalog) {
      const clip = catalog.simSoloPetClips.find(c => c.id === entry.id);
      if (clip) void petInteractionManager.startSimSoloClip(simId, clip);
    }
  };

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3 bg-dark bg-opacity-50"
      style={{ zIndex: 1090 }}
      onClick={() => setOpenPet(null)}
      onPointerDown={e => e.stopPropagation()}
    >
      <div
        className="card glass-card text-light w-100 d-flex flex-column overflow-hidden shadow-lg"
        style={{ maxWidth: 820, maxHeight: '85dvh' }}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => e.stopPropagation()}
      >
        <div className="card-header d-flex align-items-center justify-content-between gap-2 py-2">
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <span className="fw-bold">Catalogue Sims 4 — {petLabel}</span>
            {pets.length > 1 && (
              <div className="btn-group btn-group-sm">
                {pets.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    className={`btn btn-sm ${openPet === p.id ? 'btn-primary' : 'btn-outline-light'}`}
                    onClick={() => setOpenPet(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
            {catalog && (
              <small className="text-secondary">
                {catalog.stats.pairs} paires · {catalog.stats.sequences} séq. · {catalog.stats.dog2dogPairs} chien↔chien · {catalog.stats.dogReactSolo} réact. · {catalog.stats.dogObjectClips} obj. · {catalog.stats.simSoloPetClips} Sim
                {catalog.allSpecies ? ` · ${catalog.allSpecies.totalClips} clips sur ${catalog.allSpecies.rigs} rigs (chien/grand chien/chat/chiot/chaton)` : ''}
              </small>
            )}
          </div>
          <button type="button" className="btn-close btn-close-white" aria-label="Fermer" onClick={() => setOpenPet(null)} />
        </div>

        <div className="card-body d-flex flex-column gap-2 overflow-hidden p-2">
          {activeSessions.length > 0 && (
            <div className="d-flex flex-wrap gap-1 align-items-center bg-body-tertiary bg-opacity-25 rounded p-1 px-2">
              <small className="fw-bold me-1">En cours :</small>
              {activeSessions.map(s => (
                <button
                  key={s.id}
                  type="button"
                  className="btn btn-sm btn-warning rounded-pill py-0 px-2"
                  onClick={() => petInteractionManager.cancelSession(s.id)}
                >
                  ⏹ {s.label} ({s.phase})
                </button>
              ))}
            </div>
          )}

          <input
            type="search"
            className="form-control form-control-sm"
            placeholder="Rechercher une interaction, un clip (pet, wrestle, brush, shake, fight, nuzzle, bath, ball, catwand…)"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />

          <div className="d-flex flex-wrap gap-1">
            {TABS.map(item => (
              <button
                key={item.key}
                type="button"
                className={`btn btn-sm rounded-pill py-0 px-2 ${tab === item.key ? 'btn-primary' : 'btn-outline-light'}`}
                onClick={() => setTab(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {error && <div className="alert alert-danger py-1 px-2 small mb-0">{error}</div>}
          {!catalog && !error && <div className="text-center small text-secondary py-4">Chargement du catalogue Sims 4…</div>}

          {catalog && (
            <div className="overflow-auto d-flex flex-column gap-1 flex-grow-1 pe-1">
              {filtered.length === 0 && (
                <div className="text-center small text-secondary py-3">Aucune interaction ne correspond.</div>
              )}
              {filtered.map(entry => (
                <button
                  key={`${entry.kind}:${entry.id}`}
                  type="button"
                  className="btn btn-sm btn-outline-light text-start d-flex align-items-center justify-content-between gap-2 py-1 px-2"
                  onClick={() => trigger(entry)}
                >
                  <div className="d-flex flex-column text-truncate">
                    <span className="fw-semibold text-truncate">{entry.label}</span>
                    <small className="text-secondary text-truncate">{entry.id} · {entry.meta}</small>
                  </div>
                  <div className="d-flex align-items-center gap-1 flex-shrink-0">
                    {entry.badge && <span className="badge text-bg-info">{entry.badge}</span>}
                    {!entry.sceneReady && <span className="badge text-bg-secondary">Lab</span>}
                    <span className="badge text-bg-primary">▶</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
