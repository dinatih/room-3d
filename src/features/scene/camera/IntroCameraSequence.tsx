import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsMobile } from '@shared/hooks/useIsMobile';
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
  shortLabel: string;
  nextLabel?: string;
  durationSec: number;
  icon: string;
  badgeClass: string;
}> = {
  fpv: {
    shortLabel: 'FPV',
    nextLabel: 'Follow',
    durationSec: STAGE_DURATION_SEC,
    icon: 'bi-eye-fill',
    badgeClass: 'text-bg-danger',
  },
  follow: {
    shortLabel: 'Follow',
    nextLabel: 'Studio',
    durationSec: STAGE_DURATION_SEC,
    icon: 'bi-person-walking',
    badgeClass: 'text-bg-danger',
  },
  studio: {
    shortLabel: 'Studio',
    durationSec: STUDIO_NOTICE_DURATION_SEC,
    icon: 'bi-building',
    badgeClass: 'bg-danger-subtle text-danger border border-danger-subtle',
  },
};

export function IntroCameraSequence({ disabled = false }: { disabled?: boolean }) {
  const isMobile = useIsMobile();
  const isStackedTop = useIsMobile(480);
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
  const kbdClass = 'bg-danger-subtle text-danger border border-danger-subtle';

  return (
    <div
      role="status"
      aria-live="polite"
      className="position-fixed end-0 pe-none me-2 me-md-3"
      style={{ top: isStackedTop ? 'calc(env(safe-area-inset-top) + 100px)' : isMobile ? 'calc(env(safe-area-inset-top) + 54px)' : 'calc(env(safe-area-inset-top) + 58px)', zIndex: 1020, maxWidth: 'calc(100vw - 16px)' }}
    >
      <div className="pe-auto glass-card text-dark rounded-3 px-2 py-1 small">
        <div className="d-flex align-items-center justify-content-between gap-2 pb-1 mb-1 border-bottom border-danger-subtle">
          <span className="d-inline-flex align-items-center gap-1 fw-bold text-danger text-uppercase small text-nowrap">
            <i className="bi bi-play-circle-fill" aria-hidden="true" />
            Module d&apos;intro
          </span>
          {meta.nextLabel ? (
            <button
              type="button"
              className="btn btn-sm btn-outline-danger py-0 px-2 flex-shrink-0"
              onClick={stop}
              title="Rester dans le mode actuel et arrêter les changements automatiques"
            >
              <i className="bi bi-stop-fill" aria-hidden="true" />
              <span className="visually-hidden">Arrêter</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-close flex-shrink-0"
              aria-label="Fermer"
              onClick={stop}
            />
          )}
        </div>
        <div className="d-flex align-items-center gap-1 text-truncate">
          <span className={`badge rounded-pill ${meta.badgeClass}`}>
            <i className={`bi ${meta.icon} me-1`} aria-hidden="true" />
            {meta.shortLabel}
          </span>
          {meta.nextLabel && (
            <span className="text-nowrap fw-semibold text-dark">
              → {meta.nextLabel} · {remainingSec}s
            </span>
          )}
        </div>
        <div className="text-body-secondary d-flex flex-wrap align-items-center gap-1 mt-1 small">
          <span><kbd className={kbdClass}>V</kbd>/<kbd className={kbdClass}>1</kbd> FPV</span>
          <span aria-hidden="true">·</span>
          <span><kbd className={kbdClass}>F</kbd>/<kbd className={kbdClass}>3</kbd> Follow</span>
          <span aria-hidden="true">·</span>
          <span><kbd className={kbdClass}>Échap</kbd> Studio</span>
        </div>
        {meta.nextLabel && (
          <div className="progress mt-1 bg-danger-subtle" style={{ height: 3 }}>
            <div
              className="progress-bar bg-danger"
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
