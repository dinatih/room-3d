import type { LocalMultiActorScene } from './wickedWhimsScenes';
import type { Sims4CatalogClip } from './sims4Types';

export interface Sims4ClipMetadataProps {
  clipName: string;
  catalogClip: Sims4CatalogClip | null;
  scene?: LocalMultiActorScene;
  partnerClipNames: string[];
  activeObjectCategory: string | null;
  secondaryObjectCategories: string[];
  activeObjectClip: string | null;
  declaredObjects: string[];
  missingObjects: string[];
  audio?: {
    expected: boolean;
    present: boolean;
    missing: boolean;
  };
}

interface UnifiedActor {
  id: number | string;
  asset: string;
  clip?: string;
  position?: [number, number, number];
  yaw?: number;
  duration?: number;
  ticks?: number;
}

export function Sims4ClipMetadata({
  clipName,
  catalogClip,
  scene,
  partnerClipNames,
  activeObjectCategory,
  secondaryObjectCategories,
  activeObjectClip,
  declaredObjects,
  missingObjects,
  audio,
}: Sims4ClipMetadataProps) {
  const actors: UnifiedActor[] = scene?.actors?.length
    ? scene.actors
    : [clipName, ...partnerClipNames].map((asset, index) => ({
      id: index,
      asset,
      duration: index === 0 ? catalogClip?.duration : undefined,
      ticks: index === 0 ? catalogClip?.ticks : undefined,
    }));

  const rawMeta = {
    clipName,
    catalogClip,
    scene: scene ?? null,
    actors,
    clipObjects: declaredObjects,
    missingObjects,
    detectedObjects: {
      main: activeObjectCategory,
      secondary: secondaryObjectCategories,
      objectClip: activeObjectClip,
    },
    audio: audio ?? null,
  };

  return (
    <details open className="border-top pt-2 small">
      <summary className="fw-semibold text-secondary">
        Métadonnées clip / scène
      </summary>
      <div className="d-flex flex-column gap-2 mt-2">
        <dl className="row g-1 mb-0">
          <dt className="col-4 text-secondary">Clip</dt>
          <dd className="col-8 mb-0 font-monospace text-break">{clipName}</dd>

          {catalogClip && (
            <>
              <dt className="col-4 text-secondary">Source</dt>
              <dd className="col-8 mb-0 text-break">{catalogClip.source}</dd>
              <dt className="col-4 text-secondary">Catégorie</dt>
              <dd className="col-8 mb-0">
                <span className="badge text-bg-light border me-1">{catalogClip.prefix}</span>
                {catalogClip.category}
              </dd>
              <dt className="col-4 text-secondary">Durée</dt>
              <dd className="col-8 mb-0 font-monospace">
                {catalogClip.duration.toFixed(2)} s · {catalogClip.ticks} ticks
              </dd>
              {catalogClip.displayName && (
                <>
                  <dt className="col-4 text-secondary">Libellé</dt>
                  <dd className="col-8 mb-0 text-break">{catalogClip.displayName}</dd>
                </>
              )}
              {catalogClip.locations && catalogClip.locations.length > 0 && (
                <>
                  <dt className="col-4 text-secondary">Lieux</dt>
                  <dd className="col-8 mb-0 text-break">{catalogClip.locations.join(', ')}</dd>
                </>
              )}
            </>
          )}

          {scene && (
            <>
              <dt className="col-4 text-secondary">Scène ID</dt>
              <dd className="col-8 mb-0 font-monospace text-break">{scene.id}</dd>
              <dt className="col-4 text-secondary">Scène</dt>
              <dd className="col-8 mb-0 text-break">{scene.label}</dd>
              {scene.sourcePackage && (
                <>
                  <dt className="col-4 text-secondary">Package</dt>
                  <dd className="col-8 mb-0 font-monospace text-break">{scene.sourcePackage}</dd>
                </>
              )}
              <dt className="col-4 text-secondary">Durée scène</dt>
              <dd className="col-8 mb-0 font-monospace">{scene.duration.toFixed(2)} s</dd>
              {scene.locations.length > 0 && (
                <>
                  <dt className="col-4 text-secondary">Lieux scène</dt>
                  <dd className="col-8 mb-0 text-break">{scene.locations.join(', ')}</dd>
                </>
              )}
              {scene.customLocations && scene.customLocations.length > 0 && (
                <>
                  <dt className="col-4 text-secondary">Custom loc.</dt>
                  <dd className="col-8 mb-0 font-monospace text-break text-warning-emphasis">{scene.customLocations.join(', ')}</dd>
                </>
              )}
              {scene.objectClip && (
                <>
                  <dt className="col-4 text-secondary">Object clip</dt>
                  <dd className="col-8 mb-0 font-monospace text-break">{scene.objectClip}</dd>
                </>
              )}
              {scene.placementEstimated !== undefined && (
                <>
                  <dt className="col-4 text-secondary">Placement</dt>
                  <dd className="col-8 mb-0">{scene.placementEstimated ? 'Estimé' : 'Exact'}</dd>
                </>
              )}
            </>
          )}

          {(activeObjectCategory || secondaryObjectCategories.length > 0 || activeObjectClip) && (
            <>
              <dt className="col-4 text-secondary">Objets</dt>
              <dd className="col-8 mb-0 font-monospace text-break">
                {[activeObjectCategory, ...secondaryObjectCategories].filter(Boolean).join(', ')}
                {activeObjectClip ? ` (${activeObjectClip})` : ''}
              </dd>
            </>
          )}
          {declaredObjects.length > 0 && (
            <>
              <dt className="col-4 text-secondary">Déclarés (CLIP)</dt>
              <dd className="col-8 mb-0 font-monospace text-break">{declaredObjects.join(', ')}</dd>
            </>
          )}
          {missingObjects.length > 0 && (
            <>
              <dt className="col-4 text-secondary">Manquants</dt>
              <dd className="col-8 mb-0 font-monospace text-break text-warning-emphasis">{missingObjects.join(', ')}</dd>
            </>
          )}
        </dl>

        <div>
          <div className="fw-semibold text-secondary mb-1">Acteurs ({actors.length})</div>
          <div className="d-flex flex-column gap-1">
            {actors.map((actor) => (
              <div key={`${actor.id}-${actor.asset}`} className="bg-light border rounded p-2 font-monospace text-break">
                <div className="fw-semibold">#{actor.id} · {actor.asset}</div>
                {actor.clip && <div className="text-secondary">{actor.clip}</div>}
                {(actor.position || actor.duration !== undefined) && (
                  <div className="text-secondary">
                    {actor.position && `pos [${actor.position.map((v) => v.toFixed(1)).join(', ')}] · yaw ${(actor.yaw ?? 0).toFixed(3)}`}
                    {actor.position && actor.duration !== undefined ? ' · ' : ''}
                    {actor.duration !== undefined && `${actor.duration.toFixed(2)} s${actor.ticks !== undefined ? ` (${actor.ticks} ticks)` : ''}`}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {scene && scene.props.length > 0 && (
          <div>
            <div className="fw-semibold text-secondary mb-1">Props ({scene.props.length})</div>
            <div className="d-flex flex-column gap-1">
              {scene.props.map((prop, index) => (
                <div key={`${prop.prop_id ?? index}-${prop.prop_guids ?? ''}`} className="bg-light border rounded p-2 font-monospace text-break">
                  {Object.entries(prop).map(([key, value]) => (
                    <div key={key}>
                      <span className="text-secondary">{key}:</span> {value}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {scene?.contacts && scene.contacts.length > 0 && (
          <div>
            <div className="fw-semibold text-secondary mb-1">Contacts ({scene.contacts.length})</div>
            <pre className="bg-light border rounded p-2 mb-0 font-monospace text-break overflow-auto">
              {JSON.stringify(scene.contacts, null, 2)}
            </pre>
          </div>
        )}

        <details>
          <summary className="text-secondary">JSON brut</summary>
          <pre className="bg-light border rounded p-2 mt-1 mb-0 font-monospace text-break overflow-auto">
            {JSON.stringify(rawMeta, null, 2)}
          </pre>
        </details>
      </div>
    </details>
  );
}
