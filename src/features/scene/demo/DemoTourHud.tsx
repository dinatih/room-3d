import { DEMO_TOURS, getDemoTourMeta, useDemoStore, type DemoLighting } from './demoStore';

const LIGHTING_OPTIONS: readonly { value: DemoLighting; icon: string; label: string; title: string }[] = [
  { value: 'day', icon: 'bi-sun-fill', label: 'Jour', title: 'Forcer une ambiance de jour (13h30)' },
  { value: 'night', icon: 'bi-moon-stars-fill', label: 'Nuit', title: 'Forcer une ambiance de nuit (Paris & Tour Eiffel illuminés)' },
  { value: 'auto', icon: 'bi-clock-history', label: 'Auto', title: 'Laisser le cycle prévu par la démo' },
];

export function DemoTourHud() {
  const demoMode = useDemoStore(state => state.demoMode);
  const demoLighting = useDemoStore(state => state.demoLighting);
  const stepLabel = useDemoStore(state => state.stepLabel);
  const progress = useDemoStore(state => state.progress);
  const setDemoMode = useDemoStore(state => state.setDemoMode);
  const setDemoLighting = useDemoStore(state => state.setDemoLighting);

  if (!demoMode) return null;
  const active = getDemoTourMeta(demoMode);
  const remainingSec = Math.max(0, Math.ceil((1 - progress) * active.durationSec));
  const remainingLabel = `${Math.floor(remainingSec / 60)}:${String(remainingSec % 60).padStart(2, '0')}`;

  return (
    <div
      data-top-hud-banner=""
      className="position-fixed top-0 start-50 translate-middle-x mt-3 px-2 w-100 d-flex justify-content-center pe-none"
      style={{ zIndex: 1050 }}
      role="status"
      aria-live="polite"
    >
      <div className="glass-card shadow-lg rounded-3 px-3 py-2 d-flex flex-column gap-2 pe-auto border border-light border-opacity-25">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="d-flex align-items-center gap-2 small">
            <span className="badge text-bg-info d-inline-flex align-items-center gap-1">
              <i className={`bi ${active.icon}`} aria-hidden="true" />
              <span>{active.badge}</span>
            </span>
            <span className="fw-semibold text-body">{active.label}</span>
            <span className="text-body-secondary">·</span>
            <span className="text-body-secondary">{stepLabel}</span>
          </div>
          <div className="d-flex flex-wrap align-items-center gap-1">
            <div className="btn-group btn-group-sm" role="group" aria-label="Ambiance jour ou nuit">
              {LIGHTING_OPTIONS.map(option => (
                <button
                  key={option.value}
                  type="button"
                  className={`btn btn-sm d-inline-flex align-items-center gap-1 ${demoLighting === option.value ? (option.value === 'night' ? 'btn-primary fw-semibold' : option.value === 'day' ? 'btn-warning text-dark fw-semibold' : 'btn-secondary fw-semibold') : 'btn-outline-secondary'}`}
                  title={option.title}
                  aria-label={option.title}
                  aria-pressed={demoLighting === option.value}
                  onClick={() => setDemoLighting(option.value)}
                >
                  <i className={`bi ${option.icon}`} aria-hidden="true" />
                  <span className="d-none d-md-inline">{option.label}</span>
                </button>
              ))}
            </div>
            <div className="btn-group btn-group-sm" role="group" aria-label="Changer de démo">
              {DEMO_TOURS.map(tour => (
                <button
                  key={tour.id}
                  type="button"
                  className={`btn btn-sm ${tour.id === demoMode ? 'btn-info text-dark fw-semibold' : 'btn-outline-secondary'}`}
                  title={`${tour.label} (${tour.durationLabel})`}
                  aria-label={`${tour.label} (${tour.durationLabel})`}
                  aria-pressed={tour.id === demoMode}
                  onClick={() => setDemoMode(tour.id)}
                >
                  {tour.param}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
              onClick={() => setDemoMode(null)}
              title="Quitter la visite guidée (Échap ou bouger la souris)"
              aria-label="Quitter la visite guidée"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
              <span className="d-none d-sm-inline">Quitter</span>
            </button>
          </div>
        </div>
        <div className="d-flex align-items-center gap-2">
          <div className="progress flex-grow-1" style={{ height: 3 }}>
            <div
              className="progress-bar bg-info"
              role="progressbar"
              aria-valuenow={Math.round(progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
          <span
            className="small text-body-secondary font-monospace lh-1 flex-shrink-0"
            style={{ fontVariantNumeric: 'tabular-nums' }}
            title="Temps restant avant la démo suivante"
            aria-label={`Temps restant : ${remainingLabel}`}
          >
            {remainingLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
