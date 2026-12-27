/** Commandes communes au clavier, à la souris et au tactile. */
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { selectCharacterCount, useSceneStore } from './store/useSceneStore';
import { cameraState } from './cameraState';
import { useDroneControlStore } from './droneControls';
import { ORBIT_CAMERA_LERP } from './camera/cameraConstants';
import { ALL_HAIR_COLORS } from './sidepanel/types';
import { CAMERA_SUBJECTS, isFlyingSubject, isSimsCameraSubject, selectAnimalCameraTarget } from './camera/cameraSubjects';
import { SceneSubjectSelect } from './SceneSubjectSelect';
import { useIsMobile } from '@shared/hooks/useIsMobile';
import './Controller.scss';

type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const DIRECTIONS: Array<{ key: ArrowKey; icon: string; label: string; position: string }> = [
  { key: 'ArrowUp', icon: 'bi-arrow-up', label: 'Avancer', position: 'up' },
  { key: 'ArrowLeft', icon: 'bi-arrow-left', label: 'Tourner à gauche', position: 'left' },
  { key: 'ArrowRight', icon: 'bi-arrow-right', label: 'Tourner à droite', position: 'right' },
  { key: 'ArrowDown', icon: 'bi-arrow-down', label: 'Reculer', position: 'down' },
];

const SUBJECT_ACTIONS = [
  { key: 'Elevate', icon: 'bi-arrow-bar-up', position: 'elevate' },
  { key: 'Descend', icon: 'bi-arrow-bar-down', position: 'descend' },
] as const;

function fire(key: string, pressed: boolean) {
  document.dispatchEvent(new CustomEvent('camera-direction-input', { detail: { key, pressed } }));
}

function zoomGaugePercent(factor: number): number {
  // Échelle logarithmique centrée : 1.0× = 50 %, chaque doublement/division ajoute ou retire 1/6 de jauge.
  const pct = 50 + Math.log2(Math.max(Number.EPSILON, factor)) * (100 / 6);
  return Math.max(0, Math.min(100, pct));
}

export function Controller({ visible = false }: { visible?: boolean }) {
  const isMobile = useIsMobile();
  const piloting = useDroneControlStore(state => state.piloting);
  const mode = useSceneStore(state => state.cameraMode);
  const target = useSceneStore(state => state.cameraTarget);
  const control = useSceneStore(state => state.arrowControl);
  const activeSimId = useSceneStore(state => state.activeSimId);
  const characterCount = useSceneStore(selectCharacterCount);
  const wigGrid = useSceneStore(state => state.layers.wigGrid);
  const wigGridHairColor = useSceneStore(state => state.wigGridHairColor);
  const selectControl = useSceneStore(state => state.selectArrowControl);
  const animal = useSceneStore(selectAnimalCameraTarget);
  const activeKeys = useRef(new Set<string>());
  const zoomFrame = useRef<number | null>(null);
  const zoomRemaining = useRef(0);
  const zoomFillRef = useRef<HTMLDivElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const [pressedKeys, setPressedKeys] = useState<Set<string>>(new Set());
  const [pointerZoom, setPointerZoom] = useState<'in' | 'out' | null>(null);

  const applyZoomLevel = useCallback((factor: number) => {
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${factor.toFixed(1)}×`;
    if (zoomFillRef.current) zoomFillRef.current.style.height = `${zoomGaugePercent(factor)}%`;
  }, []);

  const releaseKey = useCallback((key: string) => {
    if (!activeKeys.current.delete(key)) return;
    fire(key, false);
  }, []);

  const cancelZoom = useCallback(() => {
    if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
    zoomFrame.current = null;
    zoomRemaining.current = 0;
  }, []);

  const zoom = useCallback((direction: 'in' | 'out') => {
    zoomRemaining.current += direction === 'in' ? 1 : -1;
    if (zoomFrame.current !== null) return;
    let previousTime = performance.now();
    const step = () => {
      const time = performance.now();
      const remaining = zoomRemaining.current;
      const amount = Math.abs(remaining) <= Number.EPSILON
        ? remaining : remaining * (1 - Math.pow(1 - ORBIT_CAMERA_LERP, (time - previousTime) * 60 / 1000));
      previousTime = time;
      zoomRemaining.current -= amount;
      if (amount !== 0) document.dispatchEvent(new CustomEvent('camera-zoom', {
        detail: { direction: amount > 0 ? 'in' : 'out', scope: 'scene', amount: Math.abs(amount) },
      }));
      zoomFrame.current = zoomRemaining.current === 0 ? null : requestAnimationFrame(step);
    };
    zoomFrame.current = requestAnimationFrame(step);
  }, []);

  const releaseAll = useCallback(() => {
    cancelZoom();
    setPointerZoom(null);
    activeKeys.current.forEach(key => fire(key, false));
    activeKeys.current.clear();
    setPressedKeys(new Set());
    document.dispatchEvent(new Event('camera-controls-release'));
  }, [cancelZoom]);

  useEffect(() => {
    const onZoom = (event: Event) => {
      if ((event as CustomEvent<{ amount?: number }>).detail.amount === undefined) cancelZoom();
    };
    const onZoomLevel = (event: Event) => {
      applyZoomLevel((event as CustomEvent<number>).detail);
    };
    applyZoomLevel(cameraState.zoomFactor);
    document.addEventListener('camera-zoom', onZoom);
    document.addEventListener('camera-zoom-level', onZoomLevel);
    window.addEventListener('wheel', cancelZoom, { passive: true });
    return () => {
      document.removeEventListener('camera-zoom', onZoom);
      document.removeEventListener('camera-zoom-level', onZoomLevel);
      window.removeEventListener('wheel', cancelZoom);
      cancelZoom();
    };
  }, [applyZoomLevel, cancelZoom, visible]);

  useEffect(() => {
    const onArrowKeys = (event: Event) => setPressedKeys(new Set((event as CustomEvent<string[]>).detail));
    const eventName = piloting ? 'drone-arrow-keys' : 'camera-arrow-keys';
    document.addEventListener(eventName, onArrowKeys);
    return () => document.removeEventListener(eventName, onArrowKeys);
  }, [piloting]);

  useEffect(() => {
    releaseAll();
  }, [visible, mode, target, control, activeSimId, animal, piloting, releaseAll]);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) releaseAll(); };
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseAll();
    };
  }, [releaseAll]);

  if (!visible) return null;
  const moving = control === 'character';
  const orbiting = mode === 'orbit' || mode === 'follow' || Boolean(animal);
  const targets = [
    { target: 'character', label: 'Personnage', icon: 'bi-person' },
    { target: 'studio', label: 'Appartement', icon: 'bi-building' },
  ] as const;
  const subject = CAMERA_SUBJECTS.find(choice => choice.id === (animal ?? activeSimId)) ?? CAMERA_SUBJECTS[0];
  const controlsSim = !animal || isSimsCameraSubject(animal);
  const subjectExtras = (piloting || !controlsSim)
    ? SUBJECT_ACTIONS.map(button => ({
      ...button,
      label: animal === 'shiba'
        ? `${button.key === 'Elevate' ? 'Sauter' : 'Assis'} : ${subject.label}`
        : `${piloting || isFlyingSubject(animal) ? button.key === 'Elevate' ? 'Monter' : 'Descendre' : button.key === 'Elevate' ? 'Action haute' : 'Action basse'} : ${piloting ? 'Hornet' : subject.label}`,
    }))
    : [];

  const renderDirectionButton = (
    inputControl: 'character' | 'camera',
    key: string,
    icon: string,
    defaultLabel: string,
    position: string,
    extra = false,
  ) => {
    const isCamera = inputControl === 'camera';
    const inputKey = `${inputControl}:${key}`;
    const isAlt = pressedKeys.has('Alt' + key);
    const pressed = pressedKeys.has(inputKey) ||
      (isAlt ? isCamera : (pressedKeys.has(key) && (moving ? inputControl === 'character' : isCamera)));
    const movementLabel = piloting && (key === 'ArrowLeft' || key === 'ArrowRight')
      ? key === 'ArrowLeft' ? 'Déplacer le Hornet à gauche' : 'Déplacer le Hornet à droite'
      : defaultLabel;
    const label = key === 'Elevate' || key === 'Descend' ? defaultLabel : inputControl === 'character' ? movementLabel : (piloting || orbiting)
      ? ({ ArrowUp: 'Incliner vers le haut', ArrowDown: 'Incliner vers le bas', ArrowLeft: 'Tourner à gauche', ArrowRight: 'Tourner à droite' } as Record<string, string>)[key]
      : ({ ArrowUp: 'Déplacer la vue vers le haut', ArrowDown: 'Déplacer la vue vers le bas', ArrowLeft: 'Déplacer la vue à gauche', ArrowRight: 'Déplacer la vue à droite' } as Record<string, string>)[key];
    return (
      <button
        key={key}
        type="button"
        className={`btn btn-sm virtual-dpad__button ${extra ? 'virtual-dpad__sat-btn rounded-circle' : `virtual-dpad__cross-btn virtual-dpad__button--${position}`} ${pressed ? 'is-pressed' : ''}`}
        aria-label={label}
        aria-pressed={pressed}
        title={label}
        disabled={!isCamera && !piloting && controlsSim && characterCount === 0}
        onPointerDown={event => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          if (activeKeys.current.has(inputKey)) return;
          activeKeys.current.add(inputKey);
          fire(inputKey, true);
        }}
        onPointerUp={() => releaseKey(inputKey)}
        onPointerCancel={() => releaseKey(inputKey)}
        onLostPointerCapture={() => releaseKey(inputKey)}
        onContextMenu={event => event.preventDefault()}
      >
        <i className={`bi ${icon}`} aria-hidden="true" />
      </button>
    );
  };

  const renderModeSwitch = (inputControl: 'character' | 'camera') => {
    const isCamera = inputControl === 'camera';
    const active = control === inputControl;
    const text = isCamera ? 'Flèches : Caméra' : 'Flèches : Sujet';
    const tooltip = isCamera
      ? 'Les flèches du clavier contrôlent la caméra (Shift+/ ou ? pour basculer)'
      : 'Les flèches du clavier contrôlent le sujet (Shift+/ ou ? pour basculer)';
    return (
      <button
        type="button"
        className={`btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 virtual-dpad__mode-switch ${active ? 'is-active' : ''}`}
        aria-pressed={active}
        title={tooltip}
        aria-label={tooltip}
        onClick={() => {
          releaseAll();
          useSceneStore.getState().setArrowControl(inputControl);
        }}
      >
        <span className="virtual-dpad__dot-live" aria-hidden="true" />
        <i className={`bi ${isCamera ? 'bi-camera-video' : 'bi-controller'}`} aria-hidden="true" />
        <span>{text}</span>
      </button>
    );
  };

  const renderZoomButton = (direction: 'in' | 'out') => {
    const isPressed = (direction === 'in'
      ? pressedKeys.has('CtrlArrowUp') || pressedKeys.has('PageUp')
      : pressedKeys.has('CtrlArrowDown') || pressedKeys.has('PageDown')) || pointerZoom === direction;
    const label = direction === 'in' ? 'Zoomer' : 'Dézoomer';
    return (
      <button
        key={direction}
        type="button"
        className={`btn btn-sm rounded-circle virtual-dpad__zoom-btn ${isPressed ? 'is-pressed' : ''}`}
        aria-pressed={isPressed}
        aria-label={label}
        title={label}
        onPointerDown={() => setPointerZoom(direction)}
        onPointerUp={() => setPointerZoom(null)}
        onPointerCancel={() => setPointerZoom(null)}
        onPointerLeave={() => setPointerZoom(null)}
        onClick={() => zoom(direction)}
      >
        <i className={`bi bi-zoom-${direction}`} aria-hidden="true" />
      </button>
    );
  };

  return (
    <div className="game-controller d-flex flex-column align-items-center gap-1">
      {wigGrid && (
        <div className="glass-card d-flex align-items-center gap-2 p-2 mb-4 rounded-2" role="toolbar" aria-label="Perruques">
          <label htmlFor="wig-grid-color" className="small text-nowrap">Couleur</label>
          <select
            id="wig-grid-color"
            className="form-select form-select-sm w-auto"
            value={wigGridHairColor}
            onChange={event => {
              useSceneStore.setState({ wigGridHairColor: event.target.value });
              cameraState.invalidate?.();
            }}
          >
            <option value="">Couleur d’origine</option>
            {ALL_HAIR_COLORS.map(color => <option key={color} value={color}>{color}</option>)}
          </select>
        </div>
      )}
      <div className="position-relative d-flex justify-content-between align-items-end gap-2 w-100 game-controller__row">
        <div className="position-absolute bottom-0 start-50 translate-middle-x glass-card d-flex align-items-center gap-1 p-1 rounded-pill game-controller__target-pill" role="group" aria-label="Cible de la caméra">
          {targets.map(choice => (
            <Fragment key={choice.target}>
              {choice.target === 'studio' && (
                <span className="small px-1 game-controller__target-sep" title="Cible de la caméra">
                  <i className="bi bi-bullseye" aria-hidden="true" />
                  <span className="visually-hidden">Cible caméra</span>
                </span>
              )}
              <button
                type="button"
                className={`btn btn-sm rounded-pill py-0 px-2 game-controller__target-btn ${!animal && target === choice.target ? 'is-active' : ''}`}
                aria-label={`Cibler : ${choice.label}`}
                title={`Cibler : ${choice.label}`}
                aria-pressed={!animal && target === choice.target}
                onClick={() => {
                  releaseAll();
                  selectControl(choice.target, control);
                }}
              >
                <i className={`bi ${choice.icon}`} aria-hidden="true" />
              </button>
            </Fragment>
          ))}
        </div>

        {/* Croix Sujet + satellite d'actions verticales optionnel */}
        <div className="d-flex align-items-end gap-2 virtual-dpad__cluster">
          {subjectExtras.length > 0 && (
            <div className="d-flex flex-column gap-1 virtual-dpad__sat-extra" role="group" aria-label={`Actions : ${piloting ? 'Hornet' : subject.label}`}>
              {subjectExtras.map(({ key, icon, label, position }) =>
                renderDirectionButton('character', key, icon, label, position, true))}
            </div>
          )}
          <div className="d-flex flex-column align-items-center gap-1 virtual-dpad__col">
            {!isMobile && renderModeSwitch('character')}
            <div className="virtual-dpad__shell" role="group" aria-label={`Déplacement : ${piloting ? 'Hornet' : subject.label}`}>
              <div className="virtual-dpad__cross-body" aria-hidden="true" />
              <div className="virtual-dpad virtual-dpad--subject">
                <div className="virtual-dpad__subject">
                  <SceneSubjectSelect compact onBeforePick={releaseAll} />
                </div>
                {DIRECTIONS.map(({ key, icon, label, position }) =>
                  renderDirectionButton('character', key, icon, label, position))}
              </div>
            </div>
          </div>
        </div>

        {/* Croix Caméra + satellite Zoom à jauge */}
        <div className="d-flex align-items-end gap-2 virtual-dpad__cluster">
          <div className="d-flex flex-column align-items-center gap-1 virtual-dpad__col">
            {!isMobile && renderModeSwitch('camera')}
            <div className="virtual-dpad__shell" role="group" aria-label="Déplacement de la caméra">
              <div className="virtual-dpad__cross-body" aria-hidden="true" />
              <div className="virtual-dpad">
                <span className="virtual-dpad__center virtual-dpad__hub d-flex align-items-center justify-content-center rounded-circle" title={piloting ? 'Orienter le Hornet' : 'Déplacer la caméra'}>
                  <i className="bi bi-camera-video" aria-hidden="true" />
                </span>
                {DIRECTIONS.map(({ key, icon, label, position }) =>
                  renderDirectionButton('camera', key, icon, label, position))}
              </div>
            </div>
          </div>
          <div className="glass-card d-flex flex-column align-items-center gap-1 p-1 rounded-pill virtual-dpad__zoom-satellite" role="group" aria-label="Zoom caméra">
            {renderZoomButton('in')}
            <div className="d-flex flex-column align-items-center virtual-dpad__zoom-meter" aria-hidden="true">
              <div className="virtual-dpad__zoom-track rounded-pill">
                <div ref={zoomFillRef} className="virtual-dpad__zoom-fill rounded-pill" />
              </div>
              <span ref={zoomLabelRef} className="virtual-dpad__zoom-label">1.0×</span>
            </div>
            {renderZoomButton('out')}
          </div>
        </div>
      </div>
    </div>
  );
}
