import { DEMO_TOURS, getDemoTourMeta, useDemoStore } from './demoStore';

export function DemoTourHud() {
  const demoMode = useDemoStore(state => state.demoMode);
  const stepLabel = useDemoStore(state => state.stepLabel);
  const progress = useDemoStore(state => state.progress);
  const setDemoMode = useDemoStore(state => state.setDemoMode);

  if (!demoMode) return null;
  const active = getDemoTourMeta(demoMode);

  return (
    <div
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
              <span>Démo</span>
            </span>
            <span className="fw-semibold text-body">{active.label}</span>
            <span className="text-body-secondary">·</span>
            <span className="text-body-secondary">{stepLabel}</span>
          </div>
          <div className="d-flex align-items-center gap-1">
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
        <div className="progress" style={{ height: 3 }}>
          <div
            className="progress-bar bg-info"
            role="progressbar"
            aria-valuenow={Math.round(progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
