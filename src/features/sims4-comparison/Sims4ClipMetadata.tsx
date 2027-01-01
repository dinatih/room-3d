import type { LocalMultiActorScene } from './wickedWhimsScenes';
import { Sims4NativeClipMetadata } from './Sims4NativeClipMetadata';

export interface Sims4ClipMetadataProps {
  clipName: string;
  hasNativeSource: boolean;
  scene?: LocalMultiActorScene;
}

export function Sims4ClipMetadata({
  clipName,
  hasNativeSource,
  scene,
}: Sims4ClipMetadataProps) {
  return (
    <details open className="border-top pt-2 small">
      <summary className="fw-semibold text-secondary">
        Métadonnées clip / scène
      </summary>
      <div className="d-flex flex-column gap-2 mt-2">
        <dl className="row g-1 mb-0">
          <dt className="col-4 text-secondary">Clip</dt>
          <dd className="col-8 mb-0 font-monospace text-break">{clipName}</dd>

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

        </dl>

        {hasNativeSource && <Sims4NativeClipMetadata clipName={clipName} />}

        {scene && scene.actors.length > 0 && (
          <div>
            <div className="fw-semibold text-secondary mb-1">Acteurs ({scene.actors.length})</div>
            <div className="d-flex flex-column gap-1">
              {scene.actors.map(actor => (
                <div key={`${actor.id}-${actor.asset}`} className="bg-light border rounded p-2 font-monospace text-break">
                  <div className="fw-semibold">#{actor.id} · {actor.clip}</div>
                  <div className="text-secondary">
                    pos [{actor.position.join(', ')}] · yaw {actor.yaw} · {actor.duration} s ({actor.ticks} ticks)
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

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

        {scene && (
          <details>
            <summary className="text-secondary">JSON du manifeste importé</summary>
            <pre className="bg-light border rounded p-2 mt-1 mb-0 font-monospace text-break overflow-auto">
              {JSON.stringify(scene, null, 2)}
            </pre>
          </details>
        )}
      </div>
    </details>
  );
}
