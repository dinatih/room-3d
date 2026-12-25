import type { Sims4PhysicsSettings } from './sims4Physics';

const GROUPS = [
  {
    key: 'cartoonFaces', label: 'Visages cartoon',
    ranges: [
      ['cartoonFaceIntensity', 'Intensité cartoon', 0, 1.5, 0.1],
    ],
  },
  {
    key: 'hairPhysics', label: 'Physique des cheveux',
    ranges: [
      ['hairIntensity', 'Intensité des cheveux', 0, 3, 0.1],
      ['hairStiffness', 'Rigidité des cheveux', 0.1, 3, 0.1],
      ['hairDamping', 'Amortissement des cheveux', 0.1, 3, 0.1],
    ],
  },
  {
    key: 'breastPhysics', label: 'Physique du buste',
    ranges: [
      ['breastIntensity', 'Intensité du buste', 0, 3, 0.1],
      ['breastMass', 'Masse du buste', 0.2, 4, 0.1],
      ['breastFirmness', 'Fermeté du buste', 0.1, 3, 0.1],
      ['breastGravity', 'Gravité du buste', 0, 3, 0.1],
    ],
  },
] as const;

export function Sims4PhysicsControls({ settings, onChange }: {
  settings: Sims4PhysicsSettings;
  onChange: (patch: Partial<Sims4PhysicsSettings>) => void;
}) {
  return (
    <div className="row g-2 small" onKeyDown={event => event.stopPropagation()}>
      {GROUPS.map(({ key, label, ranges }) => (
        <div key={key} className={key === 'cartoonFaces' ? 'col-12' : 'col'}>
          <label className="form-check form-switch mb-1">
            <input type="checkbox" role="switch" className="form-check-input" checked={settings[key]}
              onChange={event => onChange({ [key]: event.currentTarget.checked })} />
            {label}
          </label>
          {settings[key] && ranges.map(([name, label, min, max, step]) => (
            <label key={name} className="d-grid">
              <span className="d-flex justify-content-between gap-2">{label}<span aria-hidden="true">{settings[name]}</span></span>
              <input type="range" className="form-range mb-0" min={min} max={max} step={step} value={settings[name]}
                onChange={event => onChange({ [name]: event.currentTarget.valueAsNumber })} />
            </label>
          ))}
        </div>
      ))}
    </div>
  );
}
