import { useEffect, useState } from 'react';
import { useSceneStore } from '../scene/store/useSceneStore';
import { SIMS4_META_PATH, getSims4CacheMixamoPath, sims4ClipToProjectAnimId, type Sims4ClipMeta, type Sims4ReferenceMeta } from './sims4Types';

export interface Sims4StudioHudProps {
  animationName: string;
  playing: boolean;
  showSkeleton: boolean;
  onSelectAnimation: (name: string) => void;
  onTogglePlaying: () => void;
  onToggleSkeleton: () => void;
  onOpenCatalog: () => void;
  onClose: () => void;
}

export function Sims4StudioHud({
  animationName,
  playing,
  showSkeleton,
  onSelectAnimation,
  onTogglePlaying,
  onToggleSkeleton,
  onOpenCatalog,
  onClose,
}: Sims4StudioHudProps) {
  const [clips, setClips] = useState<Sims4ClipMeta[]>([]);

  useEffect(() => {
    let alive = true;
    fetch(SIMS4_META_PATH)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Sims4ReferenceMeta | null) => {
        if (!alive || !data?.clips?.length) return;
        setClips(data.clips);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const step = (delta: number) => {
    if (clips.length === 0) return;
    const idx = clips.findIndex((c) => c.name === animationName);
    const next = clips[(idx + delta + clips.length) % clips.length];
    onSelectAnimation(next.name);
  };

  return (
    <div
      className="position-fixed bottom-0 start-0 m-2 p-2 bg-dark bg-opacity-75 text-light rounded border border-secondary shadow d-flex flex-wrap align-items-center gap-2 small"
      style={{ zIndex: 9998 }}
    >
      <span className="badge text-bg-success">
        <i className="bi bi-diamond-fill me-1" aria-hidden="true" />
        Sims 4
      </span>
      <button type="button" className="btn btn-sm btn-outline-light" onClick={() => step(-1)} title="Animation précédente">
        <i className="bi bi-chevron-left" aria-hidden="true" />
      </button>
      <select
        aria-label="Animation Sims 4"
        className="form-select form-select-sm w-auto"
        value={animationName}
        onChange={(e) => onSelectAnimation(e.target.value)}
      >
        {clips.length > 0 ? (
          clips.map((c) => (
            <option key={c.name} value={c.name}>
              {c.label} ({c.duration.toFixed(1)} s)
            </option>
          ))
        ) : (
          <option value={animationName}>{animationName}</option>
        )}
      </select>
      <button type="button" className="btn btn-sm btn-outline-light" onClick={() => step(1)} title="Animation suivante">
        <i className="bi bi-chevron-right" aria-hidden="true" />
      </button>
      <button type="button" className="btn btn-sm btn-primary" onClick={onTogglePlaying}>
        <i className={`bi ${playing ? 'bi-pause-fill' : 'bi-play-fill'}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`btn btn-sm ${showSkeleton ? 'btn-info' : 'btn-outline-light'}`}
        onClick={onToggleSkeleton}
        title="Afficher le squelette auRig"
      >
        Os
      </button>
      <button
        type="button"
        className="btn btn-sm btn-warning text-dark fw-semibold"
        onClick={() => {
          const isPreset = clips.some((c) => c.name === animationName);
          const animId = isPreset ? sims4ClipToProjectAnimId(animationName) : getSims4CacheMixamoPath(animationName);
          const gridWasOff = !useSceneStore.getState().layers.characterGrid;
          if (gridWasOff) useSceneStore.getState().toggleLayer('characterGrid');
          const apply = () => document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'character-anim-lara', value: animId } }));
          if (gridWasOff) window.setTimeout(apply, 60);
          else apply();
        }}
        title="Jouer cette animation Sims 4 sur nos personnages (active la Grille Personnages si besoin)"
      >
        Jouer sur nos persos
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-warning"
        onClick={onOpenCatalog}
        title="Explorer les 23 080 animations adultes Les Sims 4"
      >
        Catalogue 23k
      </button>
      <a className="btn btn-sm btn-outline-success" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
        Comparateur
      </a>
      <button type="button" className="btn btn-sm btn-outline-danger" onClick={onClose} title="Masquer Sims 4">
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
    </div>
  );
}
