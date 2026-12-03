import { useState } from 'react';
import { Sims4CatalogPanel } from './Sims4CatalogPanel';
import { getSims4CacheMixamoPath, type Sims4CatalogClip } from './sims4Types';

export interface Sims4CatalogModalProps {
  onSelectClip: (clip: Sims4CatalogClip, mixamoPath: string) => void;
  onClose: () => void;
}

export function Sims4CatalogModal({ onSelectClip, onClose }: Sims4CatalogModalProps) {
  const [activeClip, setActiveClip] = useState<string | null>(null);

  return (
    <div
      className="position-fixed top-50 start-50 translate-middle bg-light text-dark rounded-3 border shadow-lg p-3"
      style={{ width: 'min(94vw, 760px)', maxHeight: '82vh', zIndex: 10050, overflowY: 'auto' }}
      role="dialog"
      aria-label="Catalogue Les Sims 4 (23 080 animations adultes)"
    >
      <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
        <div>
          <h2 className="h6 mb-0 fw-bold">
            <i className="bi bi-diamond-fill text-success me-2" aria-hidden="true" />
            Catalogue Les Sims 4 · 23 080 animations adultes
          </h2>
          <span className="small text-secondary">
            Extraction &amp; conversion Mixamo à la demande (mises en cache automatiquement).
          </span>
        </div>
        <button type="button" className="btn-close" aria-label="Fermer" onClick={onClose} />
      </div>

      <Sims4CatalogPanel
        compact
        activeClipName={activeClip}
        onSelectClip={(clip) => {
          setActiveClip(clip.name);
          onSelectClip(clip, getSims4CacheMixamoPath(clip.name));
        }}
      />
    </div>
  );
}
