import { useCallback, useEffect, useRef, useState } from 'react';
import { cameraState } from '../cameraState';
import { useDemoStore } from '../demo/demoStore';
import { useSceneStore } from '../store/useSceneStore';
import { hasExplicitCameraUrl, isHaUrl, isRaytracingUrl, parseUrlSkipIntro } from './cameraUrlParams';
import type { CameraMode } from './types';

type SequenceStage = 'idle' | 'fpv' | 'follow' | 'studio' | 'stopped';

const STAGE_DURATION_SEC = 30;
const STUDIO_NOTICE_DURATION_SEC = 8;
const DEFAULT_LANDING_ELIGIBLE =
  !hasExplicitCameraUrl() && !parseUrlSkipIntro() && !isHaUrl() && !isRaytracingUrl();

const STAGE_META: Record<'fpv' | 'follow' | 'studio', {
  label: string;
  nextLabel?: string;
  durationSec: number;
  icon: string;
  badgeClass: string;
}> = {
  fpv: {
    label: 'Vue FPV (1ʳᵉ personne)',
    nextLabel: 'Follow',
    durationSec: STAGE_DURATION_SEC,
    icon: 'bi-eye-fill',
    badgeClass: 'text-bg-primary',
  },
  follow: {
    label: 'Vue Follow (3ᵉ personne)',
    nextLabel: 'Studio',
    durationSec: STAGE_DURATION_SEC,
    icon: 'bi-person-walking',
    badgeClass: 'text-bg-success',
  },
  studio: {
    label: 'Vue Studio',
    durationSec: STUDIO_NOTICE_DURATION_SEC,
    icon: 'bi-building',
    badgeClass: 'text-bg-secondary',
  },
};

export function IntroCameraSequence({ disabled = false }: { disabled?: boolean }) {
  const cameraMode = useSceneStore(state => state.cameraMode);
  const demoMode = useDemoStore(state => state.demoMode);
  const [stage, setStage] = useState<SequenceStage>('idle');
  const [remainingMs, setRemainingMs] = useState(STAGE_DURATION_SEC * 1000);
  const transitioningToRef = useRef<CameraMode | null>(null);
  const deadlineRef = useRef<number>(0);

  const stop = useCallback(() => {
    transitioningToRef.current = null;
    setStage('stopped');
  }, []);

  const beginStage = useCallback((nextStage: 'fpv' | 'follow' | 'studio') => {
    const durationMs = STAGE_META[nextStage].durationSec * 1000;
    deadlineRef.current = Date.now() + durationMs;
    setRemainingMs(durationMs);
    setStage(nextStage);
  }, []);

  // Démarrer la séquence uniquement sur une ouverture par défaut (après l'intro).
  useEffect(() => {
    if (!DEFAULT_LANDING_ELIGIBLE || disabled || stage !== 'idle') return;

    const tryStart = () => {
      if (cameraState.isXR || useDemoStore.getState().demoMode !== null) {
        stop();
        return;
      }
      if (useSceneStore.getState().cameraMode !== 'fpv') {
        stop();
        return;
      }
      beginStage('fpv');
    };

    if (cameraState.isSceneLaunched && !cameraState.isIntroRunning) {
      tryStart();
      return;
    }

    const onIntroFinished = () => tryStart();
    window.addEventListener('camera-intro-finished', onIntroFinished);
    return () => window.removeEventListener('camera-intro-finished', onIntroFinished);
  }, [beginStage, disabled, stage, stop]);

  // Interrompre si un mode exclusif démarre (inventaire, avion, démo).
  useEffect(() => {
    if (stage === 'idle' || stage === 'stopped') return;
    if (disabled || demoMode !== null) stop();
  }, [demoMode, disabled, stage, stop]);

  // Interrompre si l'utilisateur change manuellement de mode caméra.
  useEffect(() => {
    if (stage !== 'fpv' && stage !== 'follow') return;
    if (cameraMode === stage) {
      if (transitioningToRef.current === stage) transitioningToRef.current = null;
      return;
    }
    if (transitioningToRef.current) return;
    stop();
  }, [cameraMode, stage, stop]);

  // Compte à rebours et transitions automatiques : FPV -> Follow -> Studio.
  useEffect(() => {
    if (stage !== 'fpv' && stage !== 'follow' && stage !== 'studio') return;

    const tick = () => {
      if (cameraState.isXR) {
        stop();
        return;
      }
      const left = Math.max(0, deadlineRef.current - Date.now());
      setRemainingMs(left);
      if (left > 0) return;

      if (stage === 'fpv') {
        const activeSimId = useSceneStore.getState().activeSimId;
        transitioningToRef.current = 'follow';
        if (cameraState.animalViews[activeSimId]) {
          document.dispatchEvent(new CustomEvent('camera-subject', { detail: { id: activeSimId, mode: 'follow' } }));
        } else {
          document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'toggle-follow' }));
        }
        beginStage('follow');
      } else if (stage === 'follow') {
        transitioningToRef.current = 'orbit';
        document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
        beginStage('studio');
      } else {
        stop();
      }
    };

    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [beginStage, stage, stop]);

  if (stage !== 'fpv' && stage !== 'follow' && stage !== 'studio') return null;

  const meta = STAGE_META[stage];
  const remainingSec = Math.ceil(remainingMs / 1000);
  const progressPct = Math.max(0, Math.min(100, (1 - remainingMs / (meta.durationSec * 1000)) * 100));

  return (
    <div
      role="status"
      aria-live="polite"
      className="position-fixed top-0 start-50 translate-middle-x mt-5 pt-2 mt-md-3 pt-md-0 pe-none px-2 mw-100"
      style={{ zIndex: 1020 }}
    >
      <div className="pe-auto bg-dark text-light border border-warning rounded-4 shadow px-3 py-2 small">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="d-flex align-items-center gap-2">
            <span className={`badge rounded-pill ${meta.badgeClass}`}>
              <i className={`bi ${meta.icon} me-1`} aria-hidden="true" />
              {meta.label}
            </span>
            {meta.nextLabel && (
              <span className="text-nowrap">
                Passage en <strong>{meta.nextLabel}</strong> dans <strong>{remainingSec} s</strong>
              </span>
            )}
          </div>
          {meta.nextLabel ? (
            <button
              type="button"
              className="btn btn-sm btn-outline-warning py-0 px-2"
              onClick={stop}
              title="Rester dans le mode actuel et arrêter les changements automatiques"
            >
              <i className="bi bi-stop-fill me-1" aria-hidden="true" />
              Arrêter
            </button>
          ) : (
            <button
              type="button"
              className="btn-close btn-close-white small"
              aria-label="Fermer"
              onClick={stop}
            />
          )}
        </div>
        <div className="opacity-75 mt-1 d-flex flex-wrap align-items-center gap-2">
          <span>
            <strong>FPV</strong> : bouton <em>FPV</em> (<kbd>V</kbd>/<kbd>1</kbd>)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong>Follow</strong> : bouton <em>Follow</em> (<kbd>F</kbd>/<kbd>3</kbd>)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong>Studio</strong> : bouton <em>Quitter</em> (<kbd>Échap</kbd>)
          </span>
        </div>
        {meta.nextLabel && (
          <div className="progress mt-2 bg-secondary bg-opacity-50" style={{ height: 3 }}>
            <div
              className="progress-bar bg-warning"
              role="progressbar"
              aria-valuenow={Math.round(progressPct)}
              aria-valuemin={0}
              aria-valuemax={100}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
