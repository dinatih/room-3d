import { useEffect } from 'react';
import { useStore, type StoreApi } from 'zustand';
import { cameraState } from '../scene/cameraState';
import { lifeClock, simulationClock, useSimulationTime } from '../scene/simulationTime';
import { SIMS_ACTIVITY_LABELS, SIM_LOADING, type SimsActivities } from '../scene/sims4/autonomy/activity';
import { BUFF_DEFINITIONS, activeBuffs, dominantEmotion, emotionLabel, type BuffStates } from '../scene/sims4/autonomy/buffs';
import { MOTIVES, motiveToPercent, type Motive, type Motives } from '../scene/sims4/autonomy/life';
import { SIMS_MEMORY_LABELS, SIMS_SENTIMENT_LABELS, activeSentiments, relationship, type SimsRelations } from '../scene/sims4/autonomy/relationships';
import { EXTRA_SIMS, SIMSA_ACTOR, SIM_PROFILES, SIMS_APPEARANCE, SIMS_LABELS, type SimId } from '../scene/sims4/autonomy/simInfo';
import { getSimTraits, SIM_TRAITS } from '../scene/sims4/autonomy/traits';
import { OUTFIT_LABELS, type OutfitCategory } from '../scene/sims4/tuning';
import './SimProfileSheet.scss';

const DRINK_LABELS = {
  Bottle: 'Bouteille',
  Stemmed: 'Verre à pied',
  Tumbler: 'Verre',
  TumblerStraw: 'Verre avec paille',
};

const ACTIVITY_PREF_LABELS: Record<string, string> = {
  lounge: 'Détente',
  computer: 'Ordinateur',
  dance: 'Danse',
  garden: 'Jardin',
  bath: 'Bain',
  mirror: 'Miroir',
};

const MEAL_PREF_LABELS = { hot: 'Plat chaud', cold: 'Plat froid' };
const REST_PREF_LABELS = { sofa: 'Canapé', bed: 'Lit' };

const MOTIVE_ICONS: Record<Motive, string> = {
  bladder: 'bi-droplet-fill',
  hunger: 'bi-egg-fried',
  energy: 'bi-lightning-charge-fill',
  fun: 'bi-controller',
  social: 'bi-chat-dots-fill',
  hygiene: 'bi-stars',
};

const ALL_ACTORS = [SIMSA_ACTOR, ...EXTRA_SIMS];

function motiveBarClass(raw: number): string {
  return raw >= 25 ? 'bg-success' : raw >= -40 ? 'bg-warning' : 'bg-danger';
}

export function SimProfileSheet({
  simId,
  visibleSims,
  activitiesStore,
  needsStore,
  moods,
  relations,
  onSelectSim,
  onClose,
}: {
  simId: SimId;
  visibleSims: readonly SimId[];
  activitiesStore: StoreApi<SimsActivities>;
  needsStore: StoreApi<Partial<Record<SimId, Motives>>>;
  moods: BuffStates;
  relations: SimsRelations;
  onSelectSim: (id: SimId) => void;
  onClose: () => void;
}) {
  const activity = useStore(activitiesStore, s => s[simId] ?? SIM_LOADING);
  const motives = useStore(needsStore, s => s[simId]);
  const simulationMinute = useSimulationTime(s => s.minute);
  const buffs = activeBuffs(moods[simId], simulationMinute);
  const emotion = dominantEmotion(buffs, simulationMinute);
  const actorConfig = ALL_ACTORS.find(actor => actor.id === simId);
  const profile = SIM_PROFILES[simId];
  const appearance = SIMS_APPEARANCE[simId];
  const outfit = cameraState.positions[simId]?.outfit;
  const traits = getSimTraits(simId);
  const others = visibleSims.filter(id => id !== simId);
  const simLabel = (id: SimId) => `${SIMS_APPEARANCE[id].emoji} ${SIMS_LABELS[id]}`;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const emotionClass = emotion.emotion === 'uncomfortable'
    ? 'text-bg-danger'
    : emotion.emotion === 'tense'
      ? 'text-bg-warning'
      : emotion.emotion === 'energized'
        ? 'text-bg-info'
        : 'text-bg-success';

  return (
    <div
      className="sim-profile-backdrop position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      role="presentation"
      onPointerDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="sim-profile-sheet glass-card text-dark overflow-hidden d-flex flex-column small"
        role="dialog"
        aria-modal="true"
        aria-label={`Fiche de ${SIMS_LABELS[simId]}`}
      >
        {/* En-tête fiche Sim */}
        <header className="sim-profile-sheet__header d-flex align-items-start justify-content-between gap-2 px-3 py-2">
          <div className="d-flex align-items-center gap-2 min-w-0">
            <span
              className="sim-profile-sheet__avatar rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0"
              style={{ borderColor: appearance.color }}
              aria-hidden="true"
            >
              {appearance.emoji}
            </span>
            <div className="min-w-0">
              <h2 className="h5 mb-0 fw-bold text-white text-truncate">{SIMS_LABELS[simId]}</h2>
              <div className="d-flex flex-wrap align-items-center gap-1 mt-1">
                <span className={`badge rounded-pill ${emotionClass}`}>
                  {emotionLabel(emotion.emotion, emotion.score)}
                  {buffs.length > 0 && ` +${emotion.score}`}
                </span>
                <span className="badge rounded-pill bg-white bg-opacity-25 text-white">
                  {SIMS_ACTIVITY_LABELS[activity.status]}
                </span>
                {actorConfig?.height && (
                  <span className="badge rounded-pill bg-white bg-opacity-25 text-white">
                    {actorConfig.height} cm
                  </span>
                )}
                {outfit && (
                  <span className="badge rounded-pill bg-white bg-opacity-25 text-white">
                    {OUTFIT_LABELS[outfit as OutfitCategory] ?? outfit}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="sim-profile-sheet__close btn btn-sm rounded-circle p-0 d-inline-flex align-items-center justify-content-center flex-shrink-0"
            onClick={onClose}
            aria-label="Fermer la fiche du Sim"
            title="Fermer (Échap)"
          >
            <i className="bi bi-x-lg" aria-hidden="true" />
          </button>
        </header>

        {/* Sélecteur rapide des Sims du foyer */}
        {visibleSims.length > 1 && (
          <nav className="sim-profile-sheet__switcher d-flex align-items-center gap-1 overflow-x-auto px-3 py-2 border-bottom border-secondary-subtle" aria-label="Changer de Sim">
            {visibleSims.map(id => (
              <button
                key={id}
                type="button"
                className={`btn btn-sm rounded-pill text-nowrap flex-shrink-0 ${id === simId ? 'btn-danger' : 'btn-outline-secondary'}`}
                aria-pressed={id === simId}
                onClick={() => onSelectSim(id)}
              >
                {simLabel(id)}
              </button>
            ))}
          </nav>
        )}

        {/* Contenu scrollable */}
        <div className="sim-profile-sheet__body p-3 overflow-y-auto d-grid gap-2">
          {/* Traits & Buffs */}
          <section className="d-grid gap-2">
            <div>
              <div className="fw-semibold mb-1">Traits de caractère</div>
              <div className="d-flex flex-wrap gap-1">
                {traits.map(trait => (
                  <span key={trait} className="badge rounded-pill text-bg-light border">
                    {SIM_TRAITS[trait].label}
                  </span>
                ))}
              </div>
            </div>
            {buffs.length > 0 && (
              <div>
                <div className="fw-semibold mb-1">Émotions &amp; modificateurs actifs</div>
                <div className="d-flex flex-wrap gap-1">
                  {buffs.map(buff => (
                    <span key={buff.kind} className="badge rounded-pill text-bg-secondary" title={BUFF_DEFINITIONS[buff.kind].cause}>
                      {BUFF_DEFINITIONS[buff.kind].label}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Besoins */}
          <section className="border-top border-secondary-subtle pt-2">
            <div className="fw-semibold mb-2">Besoins</div>
            <div className="row g-2">
              {(Object.keys(MOTIVES) as Motive[]).map(need => {
                const raw = Math.round(motives?.[need] ?? 100);
                const percent = motiveToPercent(raw);
                return (
                  <div key={need} className="col-6">
                    <div className="d-flex justify-content-between align-items-center gap-1 mb-1">
                      <span className="d-inline-flex align-items-center gap-1">
                        <i className={`bi ${MOTIVE_ICONS[need]} text-muted`} aria-hidden="true" />
                        <span>{MOTIVES[need].label}</span>
                      </span>
                      <span className="fw-semibold font-monospace">{raw}</span>
                    </div>
                    <div className="progress sim-profile-sheet__progress" role="progressbar" aria-valuenow={raw} aria-valuemin={-100} aria-valuemax={100}>
                      <div className={`progress-bar ${motiveBarClass(raw)}`} style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Préférences du profil */}
          <section className="border-top border-secondary-subtle pt-2">
            <div className="fw-semibold mb-2">Habitudes &amp; préférences</div>
            <div className="row g-2">
              <div className="col-6">
                <div className="sim-profile-sheet__stat rounded-3 p-2">
                  <div className="text-muted">Activité favorite</div>
                  <div className="fw-semibold">{ACTIVITY_PREF_LABELS[profile.preferredActivity] ?? profile.preferredActivity}</div>
                </div>
              </div>
              <div className="col-6">
                <div className="sim-profile-sheet__stat rounded-3 p-2">
                  <div className="text-muted">Boisson préférée</div>
                  <div className="fw-semibold">{DRINK_LABELS[profile.drink]}</div>
                </div>
              </div>
              <div className="col-6">
                <div className="sim-profile-sheet__stat rounded-3 p-2">
                  <div className="text-muted">Repas / Repos</div>
                  <div className="fw-semibold">{MEAL_PREF_LABELS[profile.meal]} · {REST_PREF_LABELS[profile.rest]}</div>
                </div>
              </div>
              <div className="col-6">
                <div className="sim-profile-sheet__stat rounded-3 p-2">
                  <div className="text-muted">Place habituelle à table</div>
                  <div className="fw-semibold">{profile.seat}</div>
                </div>
              </div>
            </div>
          </section>

          {/* Relations */}
          <section className="border-top border-secondary-subtle pt-2">
            <div className="fw-semibold mb-2">Relations ({others.length})</div>
            <div className="d-grid gap-1">
              {others.map(otherId => {
                const rel = relationship(relations, simId, otherId);
                const sentiments = activeSentiments(rel, simulationClock.minutes);
                const friendship = Math.round(rel.friendship);
                const romance = Math.round(rel.romance);
                return (
                  <div key={otherId} className="sim-profile-sheet__relation d-grid gap-1">
                    <div className="d-flex align-items-center justify-content-between gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-link p-0 text-decoration-none fw-semibold text-dark"
                        onClick={() => onSelectSim(otherId)}
                      >
                        {simLabel(otherId)}
                      </button>
                      <span className="text-muted font-monospace">
                        Amitié {friendship} · Romance {romance} · {rel.encounters} renc.
                      </span>
                    </div>
                    {sentiments.length > 0 && (
                      <div className="d-flex flex-wrap gap-1">
                        {sentiments.map(sentiment => (
                          <span key={sentiment.kind} className="badge text-bg-info">{SIMS_SENTIMENT_LABELS[sentiment.kind]}</span>
                        ))}
                      </div>
                    )}
                    {rel.disagreement && <small className="text-warning-emphasis">Désaccord en cours</small>}
                    {rel.memories.length > 0 && (
                      <ul className="ps-3 mb-0 text-muted">
                        {rel.memories.map(({ kind, minutes }, idx) => {
                          const { day, time } = lifeClock(minutes);
                          return <li key={idx}>{SIMS_MEMORY_LABELS[kind]} · J{day} à {time}</li>;
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
