import type { RefObject } from 'react';
import { FACE_PRESETS } from './facePresets';
import { FACE_FEATURES, FACE_RANGE, FACE_REGIONS, type FaceFeature, type FaceRegion, type FaceShape } from './faceShape';

export function FaceEditor({ region, onRegionChange, surfaces, modelPath, shape, onPreset, onChange, onReset }: {
  region: FaceRegion;
  onRegionChange: (region: FaceRegion) => void;
  surfaces: RefObject<Map<number, HTMLCanvasElement>>;
  modelPath?: string;
  shape: FaceShape;
  onPreset: (preset: FaceShape) => void;
  onChange: (feature: FaceFeature, value: number) => void;
  onReset: () => void;
}) {
  const { label, features } = FACE_FEATURES[region];
  const { options, features: presetFeatures } = FACE_PRESETS[region];
  return (
    <section aria-labelledby="style-face-title">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h3 id="style-face-title" className="h6 mb-0">Édition du visage</h3>
        <button type="button" className="btn btn-sm style-outline"
          disabled={!Object.keys(shape).length} onClick={onReset}>
          Réinitialiser les traits
        </button>
      </div>
      <div className="d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Zone à modifier">
        {FACE_REGIONS.map(id => (
          <button key={id} type="button" className="btn btn-sm style-category"
            aria-pressed={id === region} onClick={() => onRegionChange(id)}>
            {FACE_FEATURES[id].label}
          </button>
        ))}
      </div>
      <div key={`${modelPath}/${region}`} className="style-card-grid mb-3" role="group" aria-label={`Préréglages · ${label}`}>
        {options.map((preset, index) => {
          const active = presetFeatures.every(id => (shape[id] ?? 0) === (preset.shape[id] ?? 0));
          return (
            <button type="button" className="style-catalogue-card h-100 text-start" key={preset.label}
              aria-pressed={active} onClick={() => onPreset(preset.shape)}>
              <span className={`style-card-art style-face-preset-art${region === 'face' ? ' style-face-preset-portrait' : ''}`}>
                <canvas aria-hidden="true" ref={surface => {
                  if (surface) {
                    surfaces.current.set(index, surface);
                    return () => { surfaces.current.delete(index); };
                  }
                }} />
                {active && <span className="style-card-check" aria-hidden="true"><i className="bi bi-check2" /></span>}
              </span>
              <span className="d-block small fw-semibold px-2 py-1">{preset.label}</span>
            </button>
          );
        })}
      </div>
      <fieldset className="border rounded-3 p-3">
        <legend className="float-none w-auto h6 mb-0 px-1">Réglages fins</legend>
        <div className="row gx-3">
          {features.map(({ id: feature, label }) => {
            const value = shape[feature] ?? 0;
            const id = `style-face-${feature}`;
            return (
              <div className="col-12 col-sm-6 col-md-12 col-lg-6" key={feature}>
                <div className="d-flex justify-content-between gap-2 small">
                  <label htmlFor={id}>{label}</label>
                  <span aria-hidden="true">{value > 0 ? '+' : ''}{value}</span>
                </div>
                <input id={id} type="range" className="form-range" min={-FACE_RANGE} max={FACE_RANGE} value={value}
                  onChange={event => onChange(feature, event.target.valueAsNumber)} />
              </div>
            );
          })}
        </div>
      </fieldset>
    </section>
  );
}
