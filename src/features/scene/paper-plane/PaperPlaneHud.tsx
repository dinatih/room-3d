import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import * as THREE from 'three';
import { useIsMobile } from '@shared/hooks/useIsMobile';
import { PAPER_PLANE_COURSES } from './courses';
import { paperPlaneInput } from './paperPlaneInput';
import type { PaperPlaneGameController } from './PaperPlaneGame';
import {
  LANDING_GRADE_LABELS,
  PAPER_COLORS,
  type AirCurrentKind,
  type PaperPlaneSnapshot,
  type PaperViewMode,
} from './types';
import './PaperPlaneHud.css';

const FULL_TILT = THREE.MathUtils.degToRad(28);
const screenCorrection = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);

const VIEW_LABELS: Record<PaperViewMode, string> = {
  follow: 'Suivi',
  cockpit: 'Cockpit',
  character: 'PNJ',
};

const CURRENT_LABELS: Record<AirCurrentKind, { text: string; badgeClass: string; icon: string }> = {
  fan: { text: 'Souffle Air Performer', badgeClass: 'text-bg-info', icon: 'bi-wind' },
  heater: { text: 'Air chaud ReadyWarm', badgeClass: 'text-bg-warning', icon: 'bi-thermometer-high' },
  window: { text: 'Courant baie vitrée', badgeClass: 'text-bg-primary', icon: 'bi-brightness-high' },
  thermal: { text: 'Thermique ascendant', badgeClass: 'text-bg-success', icon: 'bi-arrow-up-circle' },
};

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const d = Math.floor((sec % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

interface PaperPlaneHudProps {
  snapshot: PaperPlaneSnapshot | null;
  controllerRef: React.MutableRefObject<PaperPlaneGameController | null>;
  onExit: () => void;
}

export function PaperPlaneHud({ snapshot, controllerRef, onExit }: PaperPlaneHudProps) {
  const isMobile = useIsMobile();
  const [showHelp, setShowHelp] = useState(false);
  const [gyro, setGyro] = useState(false);
  const [gyroMessage, setGyroMessage] = useState('');
  const [heldActions, setHeldActions] = useState<string[]>([]);
  const neutral = useRef<THREE.Quaternion | null>(null);
  const latest = useRef<THREE.Quaternion | null>(null);
  const held = useRef(new Map<number, string>());

  const showTouch = isMobile || (typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0));
  const phase = snapshot?.phase ?? 'aim';

  function release() {
    held.current.clear();
    setHeldActions([]);
    paperPlaneInput.pitch = 0;
    paperPlaneInput.roll = 0;
    paperPlaneInput.aimYawDelta = 0;
    paperPlaneInput.aimPitchDelta = 0;
  }

  useEffect(() => {
    const clear = () => {
      release();
      neutral.current = null;
    };
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
    return () => {
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
      release();
    };
  }, []);

  useEffect(() => {
    release();
  }, [phase, gyro]);

  useEffect(() => {
    if (!gyro) return;
    neutral.current = null;
    latest.current = null;
    const orientation = new THREE.Quaternion();
    const relative = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'YXZ');
    const axis = new THREE.Vector3(0, 0, 1);

    const getScreenAngle = () => {
      if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
      if (typeof window.orientation === 'number') return window.orientation;
      return 0;
    };

    const onOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null || document.hidden) return;
      euler.set(
        THREE.MathUtils.degToRad(event.beta),
        THREE.MathUtils.degToRad(event.alpha ?? 0),
        -THREE.MathUtils.degToRad(event.gamma),
        'YXZ',
      );
      orientation.setFromEuler(euler).multiply(screenCorrection);
      orientation.multiply(relative.setFromAxisAngle(axis, -THREE.MathUtils.degToRad(getScreenAngle())));
      latest.current = orientation.clone();
      if (!neutral.current) neutral.current = orientation.clone();
      relative.copy(neutral.current).invert().multiply(orientation);
      euler.setFromQuaternion(relative, 'YXZ');

      const values = [...held.current.values()];
      if (!values.includes('up') && !values.includes('down')) {
        paperPlaneInput.pitch = THREE.MathUtils.clamp(euler.x / FULL_TILT, -1, 1);
      }
      if (!values.includes('left') && !values.includes('right')) {
        paperPlaneInput.roll = THREE.MathUtils.clamp(euler.z / FULL_TILT, -1, 1);
      }
    };

    const recalibrate = () => {
      neutral.current = null;
      paperPlaneInput.pitch = 0;
      paperPlaneInput.roll = 0;
    };
    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('orientationchange', recalibrate);
    screen.orientation?.addEventListener('change', recalibrate);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('orientationchange', recalibrate);
      screen.orientation?.removeEventListener('change', recalibrate);
      paperPlaneInput.pitch = 0;
      paperPlaneInput.roll = 0;
    };
  }, [gyro]);

  async function toggleGyro() {
    if (gyro) {
      setGyro(false);
      setGyroMessage('');
      return;
    }
    if (typeof DeviceOrientationEvent === 'undefined') {
      setGyroMessage('Gyroscope non supporté.');
      return;
    }
    const sensor = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> };
    if (typeof sensor.requestPermission === 'function') {
      try {
        const res = await sensor.requestPermission();
        if (res !== 'granted') {
          setGyroMessage('Permission gyroscope refusée.');
          return;
        }
      } catch {
        setGyroMessage('Permission gyroscope refusée.');
        return;
      }
    }
    setGyro(true);
    setGyroMessage('Inclinez pour piloter.');
  }

  function applyTouchButtons() {
    const values = [...held.current.values()];
    const p = Number(values.includes('down')) - Number(values.includes('up'));
    const r = Number(values.includes('left')) - Number(values.includes('right'));
    if (phase === 'aim') {
      paperPlaneInput.aimPitchDelta = p;
      paperPlaneInput.aimYawDelta = r;
      paperPlaneInput.pitch = 0;
      paperPlaneInput.roll = 0;
    } else {
      paperPlaneInput.aimPitchDelta = 0;
      paperPlaneInput.aimYawDelta = 0;
      if (p !== 0 || !gyro) paperPlaneInput.pitch = p;
      if (r !== 0 || !gyro) paperPlaneInput.roll = r;
    }
    setHeldActions(values);
  }

  function press(event: ReactPointerEvent<HTMLButtonElement>, action: string) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    held.current.set(event.pointerId, action);
    applyTouchButtons();
  }

  function lift(event: ReactPointerEvent<HTMLButtonElement>) {
    held.current.delete(event.pointerId);
    applyTouchButtons();
  }

  function holdButton(action: string, icon: ReactNode, label: string, gridClass: string) {
    const isPressed = heldActions.includes(action);
    return (
      <button
        type="button"
        className={`btn btn-sm btn-outline-secondary ppg-hold ${gridClass} ${isPressed ? 'is-pressed' : ''}`}
        aria-label={label}
        title={label}
        onPointerDown={e => press(e, action)}
        onPointerUp={lift}
        onPointerCancel={lift}
        onLostPointerCapture={lift}
        onContextMenu={e => e.preventDefault()}
      >
        {icon}
      </button>
    );
  }

  const course = PAPER_PLANE_COURSES.find(c => c.id === snapshot?.courseId) ?? PAPER_PLANE_COURSES[0];
  const currentInfo = snapshot?.inAirCurrent ? CURRENT_LABELS[snapshot.inAirCurrent] : null;
  const ctrl = controllerRef.current;

  return (
    <div className="ppg-hud text-dark">
      {/* Barre supérieure : circuit, progression, chrono, score */}
      <div className="ppg-top ppg-panel d-flex flex-wrap align-items-center justify-content-center gap-2 px-2 py-1 rounded-3">
        <select
          className="form-select form-select-sm w-auto"
          aria-label="Choisir un circuit"
          value={course.id}
          onChange={e => ctrl?.selectCourse(e.target.value)}
        >
          {PAPER_PLANE_COURSES.map(c => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.difficulty})
            </option>
          ))}
        </select>

        <span className="badge text-bg-warning d-flex align-items-center gap-1" title="Anneaux traversés">
          <i className="bi bi-record-circle" aria-hidden="true" />
          <span className="ppg-num">{snapshot?.ringsPassed ?? 0}/{snapshot?.totalRings ?? course.rings.length}</span>
        </span>

        <span className="badge text-bg-danger d-flex align-items-center gap-1" title="Cibles bonus">
          <i className="bi bi-bullseye" aria-hidden="true" />
          <span className="ppg-num">{snapshot?.targetsHit ?? 0}/{snapshot?.totalTargets ?? course.targets.length}</span>
        </span>

        <span className="badge text-bg-light border ppg-num" title="Temps">
          <i className="bi bi-stopwatch me-1" aria-hidden="true" />
          {formatTime(snapshot?.elapsedSec ?? 0)}
        </span>

        <span className="badge text-bg-dark ppg-num" title="Score">
          {snapshot?.score ?? 0} pts
        </span>

        {(snapshot?.combo ?? 1) > 1 && (
          <span className="badge text-bg-primary ppg-num" title="Multiplicateur de combo">
            ×{snapshot?.combo}
          </span>
        )}

        {snapshot?.bestRecord && (
          <span className="badge text-bg-secondary ppg-num d-none d-md-inline" title="Record local">
            <i className="bi bi-trophy me-1" aria-hidden="true" />
            {snapshot.bestRecord.bestScore}
          </span>
        )}
      </div>

      {/* Alertes contextuelles de vol */}
      <div className="ppg-alerts d-flex flex-column align-items-center gap-1">
        {phase === 'aim' && snapshot?.glassBlocked && (
          <div className="ppg-panel d-flex align-items-center gap-2 px-3 py-1 rounded-3 small border-warning">
            <i className="bi bi-exclamation-triangle-fill text-warning" aria-hidden="true" />
            <span>Baie vitrée ou volet fermé sur ce parcours</span>
            <button type="button" className="btn btn-sm btn-warning py-0 px-2" onClick={() => ctrl?.openGlassDoor()}>
              Ouvrir la baie
            </button>
          </div>
        )}

        {phase === 'flying' && snapshot?.stalling && (
          <div className="badge text-bg-danger px-3 py-2 shadow-sm">
            <i className="bi bi-arrow-down-circle me-1" aria-hidden="true" />
            DÉCROCHAGE — pique pour reprendre de la vitesse
          </div>
        )}

        {phase === 'flying' && currentInfo && (
          <div className={`badge ${currentInfo.badgeClass} px-3 py-1 shadow-sm`}>
            <i className={`bi ${currentInfo.icon} me-1`} aria-hidden="true" />
            {currentInfo.text}
          </div>
        )}

        {phase === 'flying' && snapshot?.activeHint && (
          <div className="ppg-panel px-3 py-1 rounded-3 small fw-semibold text-success">
            <i className="bi bi-sign-turn-right me-1" aria-hidden="true" />
            {snapshot.activeHint}
          </div>
        )}
      </div>

      {/* Bandeau présentation parcours (intro) */}
      {phase === 'intro' && (
        <div className="ppg-aim ppg-panel px-3 py-2 rounded-3 text-center">
          <div className="d-flex align-items-center justify-content-center gap-2 mb-1">
            <span className="fw-semibold">{course.name}</span>
            <span className="badge text-bg-secondary">{course.difficulty}</span>
          </div>
          <p className="small text-body-secondary mb-2">{course.description}</p>
          <div className="progress ppg-intro-progress mb-2" role="progressbar" aria-label="Présentation du parcours">
            <div
              className="progress-bar"
              style={{ width: `${Math.round((snapshot?.introProgress ?? 0) * 100)}%` }}
            />
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary fw-semibold px-3 d-inline-flex align-items-center gap-1"
            onClick={() => ctrl?.skipIntro()}
          >
            <span>Passer</span>
            <kbd className="badge text-bg-light text-dark ms-1">Espace</kbd>
          </button>
        </div>
      )}

      {/* Panneau de pré-lancer */}
      {phase === 'aim' && (
        <div className="ppg-aim ppg-panel d-flex flex-wrap align-items-center justify-content-center gap-2 px-3 py-2 rounded-3">
          <div className="d-flex align-items-center gap-2">
            <label htmlFor="ppg-power" className="small fw-semibold mb-0">Force</label>
            <input
              id="ppg-power"
              type="range"
              className="form-range ppg-range mb-0"
              style={{ '--ppg-power': `${Math.round((snapshot?.launchPower ?? 0.65) * 100)}%` } as CSSProperties}
              min={0}
              max={100}
              value={Math.round((snapshot?.launchPower ?? 0.65) * 100)}
              onChange={e => ctrl?.setLaunchPower(Number(e.target.value) / 100)}
            />
            <span className="small ppg-num fw-semibold ppg-power-value">{Math.round((snapshot?.launchPower ?? 0.65) * 100)}%</span>
          </div>

          <div className="d-flex align-items-center gap-1" role="group" aria-label="Couleur du papier">
            {PAPER_COLORS.map(c => (
              <button
                key={c.key}
                type="button"
                className={`ppg-swatch ${snapshot?.paperColor === c.key ? 'is-active' : ''}`}
                style={{ backgroundColor: c.hex, borderColor: c.edgeHex }}
                title={`Papier ${c.label}`}
                aria-label={`Papier ${c.label}`}
                aria-pressed={snapshot?.paperColor === c.key}
                onClick={() => ctrl?.setPaperColor(c.key)}
              />
            ))}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-primary fw-semibold px-3 d-flex align-items-center gap-1"
            title="Lancer (Espace ou Entrée)"
            onClick={() => ctrl?.launch()}
          >
            <i className="bi bi-send-fill" aria-hidden="true" />
            <span>Lancer</span>
            <kbd className="badge text-bg-light text-dark ms-1">Espace</kbd>
          </button>
        </div>
      )}

      {/* Carte Crash */}
      {phase === 'crashed' && (
        <div className="ppg-modal card shadow border-danger-subtle">
          <div className="card-body text-center p-3">
            <div className="h5 mb-1 text-danger">
              <i className="bi bi-x-octagon-fill me-2" aria-hidden="true" />
              Froissé !
            </div>
            <p className="small text-body-secondary mb-2">
              Collision : <strong>{snapshot?.crashReason ?? 'Obstacle'}</strong>
            </p>
            <div className="d-flex justify-content-center gap-2 mb-3 small">
              <span className="badge text-bg-warning">Anneaux {snapshot?.ringsPassed ?? 0}/{snapshot?.totalRings ?? 0}</span>
              <span className="badge text-bg-dark">{snapshot?.score ?? 0} pts</span>
            </div>
            <div className="d-flex justify-content-center gap-2">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => ctrl?.restart()}>
                <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" />
                Relancer [R]
              </button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onExit}>
                Quitter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Carte Victoire / Atterrissage */}
      {phase === 'finished' && snapshot?.result && (
        <div className="ppg-modal card shadow border-success-subtle">
          <div className="card-body p-3">
            <div className="text-center mb-2">
              <div className="h5 mb-1 text-success">
                <i className="bi bi-flag-fill me-2" aria-hidden="true" />
                Atterrissage : {LANDING_GRADE_LABELS[snapshot.result.landingGrade]}
              </div>
              {snapshot.result.isNewRecord && (
                <span className="badge text-bg-warning">
                  <i className="bi bi-trophy-fill me-1" aria-hidden="true" />
                  Nouveau record !
                </span>
              )}
            </div>
            <ul className="list-group list-group-flush small mb-3">
              <li className="list-group-item d-flex justify-content-between px-1 py-1 bg-transparent">
                <span>Anneaux ({snapshot.result.ringsPassed}/{snapshot.result.totalRings})</span>
                <strong className="ppg-num">+{snapshot.result.ringScore}</strong>
              </li>
              <li className="list-group-item d-flex justify-content-between px-1 py-1 bg-transparent">
                <span>Cibles bonus ({snapshot.result.targetsHit}/{snapshot.result.totalTargets})</span>
                <strong className="ppg-num">+{snapshot.result.targetScore}</strong>
              </li>
              <li className="list-group-item d-flex justify-content-between px-1 py-1 bg-transparent">
                <span>Bonus chrono ({formatTime(snapshot.result.elapsedSec)})</span>
                <strong className="ppg-num">+{snapshot.result.timeBonus}</strong>
              </li>
              <li className="list-group-item d-flex justify-content-between px-1 py-1 bg-transparent">
                <span>Atterrissage de précision</span>
                <strong className="ppg-num">+{snapshot.result.landingScore}</strong>
              </li>
              <li className="list-group-item d-flex justify-content-between px-1 py-1 bg-transparent fw-bold">
                <span>Total</span>
                <span className="ppg-num text-success">{snapshot.result.score} pts</span>
              </li>
            </ul>
            <div className="d-flex justify-content-center gap-2">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => ctrl?.restart()}>
                <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" />
                Rejouer
              </button>
              <button type="button" className="btn btn-sm btn-success" onClick={() => ctrl?.nextCourse()}>
                Circuit suivant
              </button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onExit}>
                Quitter
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aide rapide */}
      {showHelp && (
        <div className="ppg-help ppg-panel small text-center rounded-3 p-2">
          <strong>Visée</strong> : ←→/↑↓ angle · -/+ force · Espace/Entrée Lancer · Tab Circuit<br />
          <strong>Vol</strong> : ↑↓ Piquer/cabrer · ←→ Virer · C Vue · R Relancer · M Son · Échap Quitter
        </div>
      )}

      {/* Barre inférieure */}
      <div className="ppg-bottom ppg-panel d-flex align-items-center gap-1 px-2 py-1 rounded-3">
        <output className="small fw-semibold ppg-num px-1" aria-label="Vitesse">
          {(snapshot?.speedKmh ?? 0).toFixed(1)} <small className="text-muted">km/h</small>
        </output>
        <output className="small fw-semibold ppg-num px-1 border-start" aria-label="Altitude">
          {(snapshot?.altitudeM ?? 0).toFixed(2)} <small className="text-muted">m</small>
        </output>
        <button type="button" className="btn btn-sm btn-outline-secondary" title="Changer de vue (C)" onClick={() => ctrl?.cycleView()}>
          {VIEW_LABELS[snapshot?.viewMode ?? 'follow']}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          title="Revoir la présentation du parcours"
          aria-label="Revoir la présentation du parcours"
          disabled={phase !== 'aim'}
          onClick={() => ctrl?.replayIntro()}
        >
          <i className="bi bi-camera-reels" aria-hidden="true" />
        </button>
        <button type="button" className="btn btn-sm btn-outline-secondary" title="Recommencer (R)" aria-label="Recommencer" onClick={() => ctrl?.restart()}>
          <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          title={snapshot?.muted ? 'Activer le son (M)' : 'Couper le son (M)'}
          aria-label="Basculer le son"
          aria-pressed={snapshot?.muted ?? false}
          onClick={() => ctrl?.toggleMute()}
        >
          <i className={`bi bi-volume-${snapshot?.muted ? 'mute-fill' : 'up-fill'}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          title="Commandes"
          aria-label="Afficher les commandes"
          aria-expanded={showHelp}
          onClick={() => setShowHelp(v => !v)}
        >
          <i className="bi bi-question-lg" aria-hidden="true" />
        </button>
        <button type="button" className="btn btn-sm btn-outline-danger" title="Quitter (Échap)" aria-label="Quitter le jeu" onClick={onExit}>
          <i className="bi bi-x-lg" aria-hidden="true" />
        </button>
      </div>

      {/* Contrôles tactiles & gyroscope */}
      {showTouch && (
        <div className="ppg-touch">
          <div className="ppg-gyro ppg-panel d-flex align-items-center gap-1 rounded-3 p-1">
            <button
              type="button"
              className={`btn btn-sm ${gyro ? 'btn-primary text-white' : 'btn-outline-secondary'}`}
              aria-pressed={gyro}
              onClick={toggleGyro}
            >
              <i className="bi bi-compass me-1" aria-hidden="true" />
              Gyro
            </button>
            {gyro && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => {
                  neutral.current = latest.current?.clone() ?? null;
                }}
              >
                Centrer
              </button>
            )}
          </div>
          {gyroMessage && <div className="ppg-gyro-msg ppg-panel small rounded-3 px-2 py-1">{gyroMessage}</div>}

          <div className="ppg-dpad" role="group" aria-label="Commandes directionnelles">
            {holdButton('up', <i className="bi bi-arrow-up" aria-hidden="true" />, 'Piquer / angle haut', 'ppg-up')}
            {holdButton('left', <i className="bi bi-arrow-left" aria-hidden="true" />, 'Gauche', 'ppg-left')}
            {holdButton('right', <i className="bi bi-arrow-right" aria-hidden="true" />, 'Droite', 'ppg-right')}
            {holdButton('down', <i className="bi bi-arrow-down" aria-hidden="true" />, 'Cabrer / angle bas', 'ppg-down')}
          </div>

          <div className="ppg-action-btn">
            {phase === 'aim' ? (
              <button type="button" className="btn btn-sm btn-primary ppg-launch-touch shadow" onClick={() => ctrl?.launch()}>
                <i className="bi bi-send-fill me-1" aria-hidden="true" />
                Lancer
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-outline-primary ppg-launch-touch shadow" onClick={() => ctrl?.restart()}>
                <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" />
                Relancer
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
