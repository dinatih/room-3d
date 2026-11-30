import { useId, type ReactNode } from 'react';

export function ScarletToggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <div className="form-check form-switch mb-0">
      <input id={id} type="checkbox" className="form-check-input" role="switch"
        checked={checked} onChange={event => onChange(event.target.checked)} />
      <label htmlFor={id} className="form-check-label fw-semibold text-danger">Rouge écarlate</label>
    </div>
  );
}

export function ScarletComparison({ original, scarlet }: { original: ReactNode; scarlet: ReactNode }) {
  return (
    <div className="row g-1 g-sm-2 text-center">
      <figure className="col-6 mb-0">
        {original}
        <figcaption className="small text-body-secondary py-1">Original</figcaption>
      </figure>
      <figure className="col-6 mb-0">
        {scarlet}
        <figcaption className="small fw-semibold text-danger py-1">Rouge écarlate</figcaption>
      </figure>
    </div>
  );
}
