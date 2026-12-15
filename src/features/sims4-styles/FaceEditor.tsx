import { FACE_FEATURES, FACE_RANGE, type FaceFeature, type FaceShape } from './faceShape';

export function FaceEditor({ shape, onChange, onReset }: {
  shape: FaceShape;
  onChange: (feature: FaceFeature, value: number) => void;
  onReset: () => void;
}) {
  return (
    <section aria-labelledby="style-face-title">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h3 id="style-face-title" className="h6 mb-0">Édition du visage</h3>
        <button type="button" className="btn btn-sm style-outline"
          disabled={!Object.keys(shape).length} onClick={onReset}>
          Réinitialiser les traits
        </button>
      </div>
      <div className="row g-3">
        {FACE_FEATURES.map(({ group, features }) => (
          <div className="col-12 col-sm-6 col-md-12 col-lg-6" key={group}>
            <fieldset className="border rounded-3 h-100 p-3">
              <legend className="float-none w-auto h6 mb-0 px-1">{group}</legend>
              {features.map(({ id: feature, label }) => {
                const value = shape[feature] ?? 0;
                const id = `style-face-${feature}`;
                return (
                  <div key={feature}>
                    <div className="d-flex justify-content-between gap-2 small">
                      <label htmlFor={id}>{label}</label>
                      <span aria-hidden="true">{value > 0 ? '+' : ''}{value}</span>
                    </div>
                    <input id={id} type="range" className="form-range" min={-FACE_RANGE} max={FACE_RANGE} value={value}
                      onChange={event => onChange(feature, event.target.valueAsNumber)} />
                  </div>
                );
              })}
            </fieldset>
          </div>
        ))}
      </div>
    </section>
  );
}
