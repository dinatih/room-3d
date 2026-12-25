import {
  getActorRoutines,
  resolveRoutineSteps,
  type RoutineCategory,
} from '@features/scene/sims4/autonomy/simsRoutines';
import {
  OUTFIT_LABELS,
  type InteractionAvailability,
} from '@features/scene/sims4/sims4Tuning';

export const AVAILABILITY_META: Record<InteractionAvailability, { label: string; className: string }> = {
  ready: { label: 'Prêt', className: 'bg-success-subtle text-success-emphasis border border-success-subtle' },
  missing_outfit: { label: 'Tenue à ajouter', className: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle' },
  missing_prop: { label: 'Prop à ajouter', className: 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle' },
  missing_animation: { label: 'À orchestrer', className: 'bg-info-subtle text-info-emphasis border border-info-subtle' },
};

export const CATEGORY_LABELS: Record<RoutineCategory, string> = {
  wake: 'Réveil',
  bedtime: 'Coucher',
  meal: 'Repas',
  cleaning: 'Ménage',
  hygiene: 'Hygiène',
};

export function CharacterRoutinesSection({ actorId }: { actorId: string }) {
  const routines = getActorRoutines(actorId);
  if (routines.length === 0) return null;

  return (
    <>
      <hr className="my-3 opacity-25" />
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <div className="text-uppercase text-muted fw-bold small">Routines de vie</div>
        <span className="badge bg-primary-subtle text-primary-emphasis border border-primary-subtle">
          Modèle Sims 4
        </span>
      </div>

      <div className="d-flex flex-column gap-2 mb-3">
        {routines.map(routine => {
          const steps = resolveRoutineSteps(routine);
          return (
            <details key={routine.id} className="card bg-white bg-opacity-75 border" open>
              <summary className="card-header py-2 px-3 d-flex align-items-center justify-content-between gap-2 user-select-none">
                <div className="d-flex align-items-center gap-2">
                  <span className="fw-semibold small text-dark">{routine.label}</span>
                  <span className="badge bg-light text-secondary border">{CATEGORY_LABELS[routine.category]}</span>
                </div>
                {routine.scheduleTime && (
                  <span className="badge bg-dark text-white">{routine.scheduleTime}</span>
                )}
              </summary>
              <ol className="list-group list-group-flush list-group-numbered mb-0">
                {steps.map((step, index) => {
                  const status = AVAILABILITY_META[step.availability];
                  const showBlock = step.blockLabel && (index === 0 || steps[index - 1].blockLabel !== step.blockLabel);
                  return (
                    <li key={`${routine.id}-${step.id}`} className="list-group-item bg-transparent py-2 px-3 small">
                      {showBlock && (
                        <div className="text-uppercase text-muted fw-semibold mb-1">{step.blockLabel}</div>
                      )}
                      <div className="d-flex flex-wrap align-items-start justify-content-between gap-1">
                        <span className="text-dark">{step.label}</span>
                        <span className={`badge ${status.className}`}>{status.label}</span>
                      </div>
                      <div className="d-flex flex-wrap gap-1 mt-1">
                        {step.smartObjectId && (
                          <span className="badge bg-light text-dark border">
                            {step.smartObjectId}{step.slotId ? ` / ${step.slotId}` : ''}
                          </span>
                        )}
                        {step.outfitChange && (
                          <span className="badge bg-primary-subtle text-primary-emphasis border border-primary-subtle">
                            Tenue → {OUTFIT_LABELS[step.outfitChange]} ({step.outfitChange})
                          </span>
                        )}
                        {step.durationMinutes !== undefined && (
                          <span className="badge bg-light text-dark border">{step.durationMinutes} min</span>
                        )}
                      </div>
                      {step.note && (
                        <div className="text-muted mt-1">{step.note}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </details>
          );
        })}

        <div className="card bg-light border p-2 small text-muted">
          Scénarios à venir sur ce même format <span className="fw-semibold">SuperInteraction</span> : repas (petit-déjeuner, déjeuner, dîner) et ménage.
        </div>
      </div>
    </>
  );
}
