import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { getSceneActionValue, useSceneStore } from '../store/useSceneStore';
import { getNextActionValue, toggleObjectAction } from '../objectActionRegistry';
import { cameraState } from '../cameraState';
import {
  CECOTEC_HEATER_CONTROLS,
  CECOTEC_MODE_LABELS,
  CECOTEC_MODES,
  CECOTEC_TIMERS,
  isCecotecHaAction,
  type CecotecClockSource,
  type CecotecHeaterAction,
  type CecotecMode,
} from '../../home-assistant/cecotecHeater';
import {
  isHomeAssistantControlDisabled,
  isHomeAssistantLinked,
  requestHomeAssistantAction,
  useHomeAssistant,
} from '../../home-assistant/connection';
import { applianceValue, entityAvailable } from '../../home-assistant/appliances';
import { lifeClock, useSimulationTime } from '../simulationTime';

/** Interactive virtual remote modeled after the official Cecotec ReadyWarm 5350 remote (Fig. 12). */
export function CecotecRemoteModal({ onClose }: { onClose: () => void }) {
  const extraStates = useSceneStore(s => s.extraStates);
  const ha = useHomeAssistant();
  const haLinked = isHomeAssistantLinked(ha);
  const simMinute = useSimulationTime(s => s.minute);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const read = (id: CecotecHeaterAction) => {
    if (haLinked && isCecotecHaAction(id)) {
      return applianceValue(id, ha.entities[CECOTEC_HEATER_CONTROLS[id].entity])
        ?? extraStates[id]
        ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
    }
    return extraStates[id] ?? CECOTEC_HEATER_CONTROLS[id].initialValue;
  };

  const send = (id: CecotecHeaterAction, value?: boolean | number | string) => {
    if (haLinked && isCecotecHaAction(id)) {
      void requestHomeAssistantAction(id, value);
      return;
    }
    useSceneStore.setState(state => ({
      extraStates: toggleObjectAction(id, state.extraStates, value ?? getNextActionValue(id, getSceneActionValue(id, state))),
    }));
    cameraState.invalidate?.();
  };

  const isDisabled = (id: CecotecHeaterAction) =>
    haLinked && isCecotecHaAction(id) ? isHomeAssistantControlDisabled(id, ha) : false;

  const switchOn = read('cecotecSwitch') !== false;
  const powerOn = switchOn && read('cecotecPower') === true;
  const mode = (read('cecotecMode') as CecotecMode) ?? 'max';
  const targetTemp = Number(read('cecotecTemperature') ?? 23);
  const osc = read('cecotecOscillation') === true;
  const timer = String(read('cecotecTimer') ?? 'Off');
  const childLock = read('cecotecChildLock') === true;
  const windowOpen = read('cecotecWindowOpen') === true;
  const weekly = read('cecotecWeeklySchedule') === true;
  const clockSource = (read('cecotecClockSource') as CecotecClockSource) ?? 'real';
  const simRoomTemp = Number(read('cecotecRoomTemp') ?? 21);

  const haClimate = ha.entities['climate.readywarm_5350'];
  const haSensor = ha.entities['sensor.salle_de_bain_temperature'];
  const realTemp = haLinked && entityAvailable(haClimate) && typeof haClimate!.attributes.current_temperature === 'number'
    ? haClimate!.attributes.current_temperature
    : haLinked && entityAvailable(haSensor) && Number.isFinite(Number(haSensor!.state))
      ? Number(haSensor!.state)
      : null;
  const displayedRT = realTemp ?? simRoomTemp;

  const now = new Date();
  const clockLabel = clockSource === 'virtual'
    ? `${lifeClock(simMinute).time} (virt.)`
    : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} (réel)`;

  const nextMode = () => CECOTEC_MODES[(CECOTEC_MODES.indexOf(mode) + 1) % CECOTEC_MODES.length];
  const nextTimer = () => CECOTEC_TIMERS[(CECOTEC_TIMERS.indexOf(timer as typeof CECOTEC_TIMERS[number]) + 1) % CECOTEC_TIMERS.length];

  return createPortal(
    <div
      className="position-fixed top-0 end-0 m-3"
      style={{ zIndex: 1080, width: 256 }}
      role="dialog"
      aria-label="Télécommande Cecotec ReadyWarm 5350"
    >
      <div className="card shadow-lg border rounded-4 bg-light text-dark">
        <div className="card-header d-flex align-items-center justify-content-between py-2 px-3 bg-white border-bottom rounded-top-4">
          <div className="small fw-semibold">ReadyWarm 5350</div>
          <div className="d-flex align-items-center gap-1">
            <span className={`badge ${haLinked ? 'bg-success' : 'bg-secondary'}`}>
              {haLinked ? 'HA' : 'Sim'}
            </span>
            <button
              type="button"
              className="btn-close btn-sm"
              aria-label="Fermer la télécommande"
              onClick={onClose}
            />
          </div>
        </div>

        <div className="card-body p-3 d-flex flex-column gap-3">
          {/* Mini status readout */}
          <div className="bg-white border rounded-3 p-2 text-center small">
            <div className="fw-bold">
              {!switchOn ? 'COUPÉ (I/O)' : powerOn ? CECOTEC_MODE_LABELS[mode] : 'VEILLE'}
            </div>
            <div className="text-muted">
              RT {displayedRT} °C · ST {targetTemp} °C · {clockLabel}
            </div>
            {timer !== 'Off' && <div className="badge bg-info text-dark mt-1">Minuterie : {timer}</div>}
          </div>

          {/* Row 1: Power + 24H Timer */}
          <div className="d-flex justify-content-between gap-2">
            <button
              type="button"
              className={`btn btn-sm rounded-pill flex-fill ${powerOn ? 'btn-danger' : 'btn-outline-secondary'}`}
              disabled={isDisabled('cecotecPower') || !switchOn}
              onClick={() => send('cecotecPower', !powerOn)}
              title="Marche / Veille"
            >
              <i className="bi bi-power me-1" aria-hidden="true" />
              {powerOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className={`btn btn-sm rounded-pill flex-fill ${timer !== 'Off' ? 'btn-primary' : 'btn-outline-secondary'}`}
              disabled={isDisabled('cecotecTimer') || !switchOn}
              onClick={() => send('cecotecTimer', nextTimer())}
              title="Minuterie 1–12 h"
            >
              24H{timer !== 'Off' ? ` (${timer})` : ''}
            </button>
          </div>

          {/* Row 2: Modes + Oscillation + Child Lock */}
          <div className="d-flex justify-content-between gap-1">
            <button
              type="button"
              className="btn btn-sm btn-outline-dark rounded-pill flex-fill"
              disabled={isDisabled('cecotecMode') || !powerOn}
              onClick={() => send('cecotecMode', nextMode())}
              title="Changer de mode"
            >
              <i className="bi bi-list" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`btn btn-sm rounded-pill flex-fill ${osc ? 'btn-primary' : 'btn-outline-dark'}`}
              disabled={isDisabled('cecotecOscillation') || !powerOn}
              onClick={() => send('cecotecOscillation', !osc)}
              title="Oscillation volet"
            >
              <i className="bi bi-arrow-repeat" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`btn btn-sm rounded-pill flex-fill ${childLock ? 'btn-warning' : 'btn-outline-dark'}`}
              disabled={isDisabled('cecotecChildLock') || !switchOn}
              onClick={() => send('cecotecChildLock', !childLock)}
              title="Verrouillage enfant"
            >
              <i className={`bi ${childLock ? 'bi-lock-fill' : 'bi-unlock'}`} aria-hidden="true" />
            </button>
          </div>

          {/* Row 3: AUTO + Clock source (real / virtual) */}
          <div className="d-flex justify-content-between gap-2">
            <button
              type="button"
              className={`btn btn-sm rounded-pill flex-fill ${mode === 'auto' && powerOn ? 'btn-success' : 'btn-outline-dark'}`}
              disabled={isDisabled('cecotecMode') || !powerOn}
              onClick={() => send('cecotecMode', 'auto')}
              title="Mode Auto thermostat"
            >
              AUTO
            </button>
            <button
              type="button"
              className={`btn btn-sm rounded-pill flex-fill ${clockSource === 'virtual' ? 'btn-info' : 'btn-outline-dark'}`}
              onClick={() => send('cecotecClockSource', clockSource === 'real' ? 'virtual' : 'real')}
              title="Basculer heure réelle / heure virtuelle"
            >
              <i className="bi bi-clock me-1" aria-hidden="true" />
              {clockSource === 'real' ? 'Réel' : 'Virtuel'}
            </button>
          </div>

          {/* Circular D-Pad (▽ / OK / △) */}
          <div className="d-flex align-items-center justify-content-center gap-2 bg-white border rounded-pill py-2 px-2 shadow-sm">
            <button
              type="button"
              className="btn btn-sm btn-outline-dark rounded-circle"
              disabled={isDisabled('cecotecTemperature') || !powerOn || targetTemp <= 10}
              onClick={() => send('cecotecTemperature', Math.max(10, targetTemp - 1))}
              aria-label="Diminuer la température"
            >
              ▽
            </button>
            <button
              type="button"
              className="btn btn-sm btn-dark rounded-circle px-3"
              disabled={!switchOn}
              onClick={() => send('cecotecPower', !powerOn)}
              title="OK / Valider"
            >
              {targetTemp}°
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-dark rounded-circle"
              disabled={isDisabled('cecotecTemperature') || !powerOn || targetTemp >= 49}
              onClick={() => send('cecotecTemperature', Math.min(49, targetTemp + 1))}
              aria-label="Augmenter la température"
            >
              △
            </button>
          </div>

          {/* Secondary options: Window Open, Weekly Schedule, Side Switch */}
          <div className="d-flex flex-column gap-1 border-top pt-2 small">
            <div className="d-flex gap-1">
              <button
                type="button"
                className={`btn btn-sm flex-fill ${windowOpen ? 'btn-warning' : 'btn-outline-secondary'}`}
                disabled={isDisabled('cecotecWindowOpen') || !switchOn}
                onClick={() => send('cecotecWindowOpen', !windowOpen)}
              >
                <i className="bi bi-window me-1" aria-hidden="true" />Fenêtre
              </button>
              <button
                type="button"
                className={`btn btn-sm flex-fill ${weekly ? 'btn-primary' : 'btn-outline-secondary'}`}
                disabled={isDisabled('cecotecWeeklySchedule') || !switchOn}
                onClick={() => send('cecotecWeeklySchedule', !weekly)}
              >
                <i className="bi bi-calendar-week me-1" aria-hidden="true" />Prog.
              </button>
            </div>
            <button
              type="button"
              className={`btn btn-sm ${switchOn ? 'btn-outline-secondary' : 'btn-dark'}`}
              onClick={() => send('cecotecSwitch', !switchOn)}
            >
              Interrupteur latéral : {switchOn ? 'I (alimenté)' : 'O (coupé)'}
            </button>
            {realTemp === null && (
              <label className="d-flex flex-column gap-1 mt-1 text-muted">
                <span>RT simulée : {simRoomTemp} °C</span>
                <input
                  type="range"
                  className="form-range"
                  min={10}
                  max={40}
                  value={simRoomTemp}
                  onChange={e => send('cecotecRoomTemp', Number(e.target.value))}
                />
              </label>
            )}
          </div>

          <div className="text-center text-muted fw-bold small opacity-75">cecotec</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
