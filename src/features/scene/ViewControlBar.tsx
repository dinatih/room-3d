import './ViewControlBar.scss';
import { TOOLBAR_CLASS, TOOLBAR_BUTTON_CLASS } from './toolbarStyles';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSceneStore } from './store/useSceneStore';
import { selectCameraSubject } from './camera/cameraSubjects';
import { CARDINAL_VIEWS, dispatchView, ELEVATION_VIEWS } from './sidepanel/types';
import { useIsMobile } from '@shared/hooks/useIsMobile';
import { HDRI_LIST } from './hdriConfig';
import { chooseRandomCharacter } from './store/randomCharacter';
import { SceneSubjectSelect } from './SceneSubjectSelect';
import { DEMO_TOURS, useDemoStore, type DemoMode } from './demo/demoStore';

const CAMERA_TARGETS = [
  { target: 'character', label: 'Personnage', icon: 'bi-person' },
  { target: 'studio', label: 'Appartement', icon: 'bi-building' },
] as const;

export interface ViewControlBarProps {
  /** Position du dock flottant. Ignoré quand inline=true. Défaut : 'bottom-right' */
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'bottom-center';
  /** Rendu dans le flux du document (pas position:fixed) */
  inline?: boolean;
  /** Masquer le composant (ex: mode immersif) */
  hidden?: boolean;
  /** Afficher les commandes de la scène principale */
  showCharacterModes?: boolean;
  /** Afficher la bascule Orbit/Pan pour les aperçus d'inventaire. */
  showOrbitControls?: boolean;
  /** Vue / position de la caméra de l'aperçu ; null pour une caméra libre. */
  activeCameraPos?: string | null;
  /** Rangée unique réordonnée pour la barre de contrôle de l’inventaire. */
  inventoryLayout?: boolean;
  hideUI?: boolean;
  onToggleHideUI?: () => void;
  onEnterFlight?: () => void;
  toolbarPrefix?: ReactNode;
  toolbarActions?: ReactNode;
  afterToolbarActions?: ReactNode;
  beforeAmbianceActions?: ReactNode;
  panelControls?: ReactNode;
  /** Commandes directionnelles placées au-dessus du dock de la scène. */
  directionalControls?: ReactNode;
  /** Section affichée selon le mode du Studio (défaut : 'all' pour les aperçus). */
  dockSection?: 'all' | 'life' | 'scene' | 'dev';
  /** Actions supplémentaires intégrées dans la rangée du mode actif. */
  extraActions?: ReactNode;
  children?: ReactNode;
}

function PopoverSelect<T extends string | number>({ title, buttonLabel, defaultIcon = 'bi-compass', color, iconOnly, items, value, onPick }: {
  title: string;
  buttonLabel?: string;
  defaultIcon?: string;
  color: 'green' | 'cyan';
  iconOnly?: boolean;
  items: readonly { value: T; icon: string; label: string }[];
  value: string | number | null;
  onPick: (value: T) => void;
}) {
  const popoverId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const current = items.find(item => item.value === value);
  return (
    <>
      <button
        type="button"
        className={`${TOOLBAR_BUTTON_CLASS} view-control-bar__btn--${color}`}
        popoverTarget={popoverId}
        aria-haspopup="dialog"
        aria-label={`${title} : ${current?.label ?? '—'}`}
        title={title}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          const popover = popoverRef.current!;
          const width = parseFloat(getComputedStyle(popover).width);
          const above = rect.top > window.innerHeight / 2;
          popover.style.top = above ? 'auto' : `${rect.bottom + 8}px`;
          popover.style.bottom = above ? `${window.innerHeight - rect.top + 8}px` : 'auto';
          popover.style.right = `${Math.min(Math.max(8, window.innerWidth - rect.right), window.innerWidth - width - 8)}px`;
          popover.style.maxHeight = `${(above ? rect.top : window.innerHeight - rect.bottom) - 16}px`;
        }}
      >
        <i className={`bi ${current?.icon ?? defaultIcon}`} aria-hidden="true" />
        {!iconOnly && <span>{buttonLabel ?? current?.label ?? title}</span>}
        <i className="bi bi-chevron-down" aria-hidden="true" />
      </button>
      {createPortal(
        <div
          ref={popoverRef}
          id={popoverId}
          {...{ popover: 'auto' }}
          role="dialog"
          aria-label={title}
          className="popover view-control-bar__npc-popover view-control-bar__npc-popover--compact glass-card shadow-lg"
          onKeyDown={event => event.stopPropagation()}
        >
          <h2 className="popover-header bg-transparent small fw-semibold">{title}</h2>
          <div className="popover-body p-2 d-flex flex-column gap-1">
            {items.map(item => (
              <button
                key={item.value}
                type="button"
                className={`btn btn-sm d-flex align-items-center gap-2 text-start ${value === item.value ? 'btn-success' : 'btn-outline-secondary'}`}
                aria-pressed={value === item.value}
                onClick={() => {
                  onPick(item.value);
                  popoverRef.current!.hidePopover();
                }}
              >
                <i className={`bi ${item.icon}`} aria-hidden="true" />
                <span className="fw-semibold">{item.label}</span>
                {value === item.value && <i className="bi bi-check-lg ms-auto" aria-hidden="true" />}
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export function DemoMenu() {
  const demoMode = useDemoStore(s => s.demoMode);
  const setDemoMode = useDemoStore(s => s.setDemoMode);
  return (
    <PopoverSelect<`${DemoMode}:day` | `${DemoMode}:night` | DemoMode | 'off'>
      title="Visites guidées (Démo)"
      buttonLabel="Démo"
      defaultIcon="bi-play-circle"
      color="cyan"
      items={[
        ...DEMO_TOURS.map(tour => ({ value: tour.id, icon: tour.icon, label: `${tour.param}. ${tour.shortLabel} · ${tour.badge} (${tour.durationLabel})` })),
        ...(demoMode ? [
          { value: `${demoMode}:day` as const, icon: 'bi-sun-fill', label: 'Passer cette démo en Jour' },
          { value: `${demoMode}:night` as const, icon: 'bi-moon-stars-fill', label: 'Passer cette démo en Nuit' },
          { value: 'off' as const, icon: 'bi-stop-circle', label: 'Arrêter la démo' },
        ] : []),
      ]}
      value={demoMode}
      onPick={choice => {
        if (choice === 'off') setDemoMode(null);
        else if (choice.endsWith(':day')) setDemoMode(choice.slice(0, -4) as DemoMode, 'day');
        else if (choice.endsWith(':night')) setDemoMode(choice.slice(0, -6) as DemoMode, 'night');
        else setDemoMode(choice as DemoMode);
      }}
    />
  );
}

export function ViewControlBar({
  position = 'bottom-right',
  inline = false,
  hidden = false,
  showCharacterModes = false,
  showOrbitControls = false,
  activeCameraPos: previewCameraPos,
  inventoryLayout = false,
  hideUI = false,
  onToggleHideUI: _onToggleHideUI,
  onEnterFlight: _onEnterFlight,
  toolbarPrefix,
  toolbarActions,
  afterToolbarActions,
  beforeAmbianceActions,
  panelControls: _panelControls,
  directionalControls,
  dockSection = 'all',
  extraActions,
  children,
}: ViewControlBarProps) {
  const isMobile = useIsMobile();
  const cameraProjection = useSceneStore(s => s.cameraProjection);
  const cameraMode = useSceneStore(s => s.cameraMode);
  const cameraTarget = useSceneStore(s => s.cameraTarget);
  const arrowControl = useSceneStore(s => s.arrowControl);
  const selectArrowControl = useSceneStore(s => s.selectArrowControl);
  const followedSubject = useSceneStore(selectCameraSubject);
  const orbitMouseMode = useSceneStore(s => s.orbitMouseMode);
  const sceneCameraPos = useSceneStore(s => s.activeCameraPos);
  const activeCameraPos = previewCameraPos === undefined ? sceneCameraPos : previewCameraPos;
  const toggleCameraProjection = useSceneStore(s => s.toggleCameraProjection);
  const currentHdri = useSceneStore(s => s.currentHdri);
  const setHdri = useSceneStore(s => s.setHdri);
  const currentElevation = useSceneStore(s => s.cameraElevation ?? 45);

  const [isVRActive, setIsVRActive] = useState(false);
  const [isVRSupported, setIsVRSupported] = useState(false);
  const [isImmersiveActive, setIsImmersiveActive] = useState(false);

  useEffect(() => {
    const xr = navigator.xr;
    if (!xr) return;
    let active = true;
    const checkSupport = () => {
      void xr.isSessionSupported('immersive-vr')
        .then(supported => { if (active) setIsVRSupported(supported); })
        .catch(() => { if (active) setIsVRSupported(false); });
    };
    checkSupport();
    xr.addEventListener('devicechange', checkSupport);
    return () => {
      active = false;
      xr.removeEventListener('devicechange', checkSupport);
    };
  }, []);

  useEffect(() => {
    const onVR = (e: Event) => {
      const detail = (e as CustomEvent<{ active: boolean }>).detail;
      if (detail && typeof detail.active === 'boolean') setIsVRActive(detail.active);
    };
    const onImmersive = (e: Event) => {
      const detail = (e as CustomEvent<{ active: boolean }>).detail;
      if (detail && typeof detail.active === 'boolean') setIsImmersiveActive(detail.active);
    };
    document.addEventListener('vr-state-change', onVR);
    document.addEventListener('immersive-state-change', onImmersive);
    return () => {
      document.removeEventListener('vr-state-change', onVR);
      document.removeEventListener('immersive-state-change', onImmersive);
    };
  }, []);

  if (hidden) return null;

  const isOrtho = cameraProjection === 'ortho';
  const isTranslate = orbitMouseMode === 'translate';
  const mouseTitle = isTranslate
    ? 'Translation (clic gauche : déplacer, clic droit : tourner) — Passer en Rotation (R / T)'
    : 'Rotation (clic gauche : tourner, clic droit : déplacer) — Passer en Translation (R / T)';
  const dispatchCameraMode = (mode: 'toggle-follow' | 'fpv' | 'orbit' | 'reset-orbit') => {
    document.dispatchEvent(new CustomEvent('camera-mode', { detail: mode }));
  };
  const positionStyle: React.CSSProperties | undefined = inline ? undefined : {
    'top-left': { top: 12, left: 12 },
    'top-right': { top: 12, right: 12 },
    'bottom-left': { bottom: 12, left: 12 },
    'bottom-right': { bottom: 12, right: 12 },
    'bottom-center': { bottom: 12, left: '50%', transform: 'translateX(-50%)' },
  }[position];
  const mobilePositionStyle = isMobile && position.startsWith('bottom-')
    ? { left: 0, right: 0, marginInline: 'auto', transform: 'none' }
    : undefined;
  const mobileDockOffset = isMobile && position.startsWith('bottom-')
    ? { bottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }
    : undefined;

  const zoomButton = (direction: 'in' | 'out') => (
    <button
      key={direction}
      type="button"
      className={`${TOOLBAR_BUTTON_CLASS} btn-outline-secondary`}
      onClick={() => document.dispatchEvent(new CustomEvent('camera-zoom', {
        detail: { direction, scope: showCharacterModes ? 'scene' : 'preview' },
      }))}
      title={direction === 'in' ? 'Zoomer' : 'Dézoomer'}
      aria-label={direction === 'in' ? 'Zoomer' : 'Dézoomer'}
    >
      <i className={`bi bi-zoom-${direction}`} aria-hidden="true" />
    </button>
  );

  const perspButton = (
    <button
      type="button"
      className={`${TOOLBAR_BUTTON_CLASS} ${isOrtho ? 'view-control-bar__btn--indigo' : 'view-control-bar__btn--pink'}`}
      onClick={toggleCameraProjection}
      title={`${isOrtho ? 'Basculer en Perspective (3D conique)' : 'Basculer en Orthographique (isométrique)'} (O / P : alterner)`}
      aria-pressed={isOrtho}
    >
      <i className={`bi ${isOrtho ? 'bi-easel2' : 'bi-eye'}`} aria-hidden="true" />
      <span className="fw-semibold">{isOrtho ? 'Ortho' : 'Pers'}</span>
    </button>
  );

  const rotButton = (showCharacterModes || showOrbitControls) && (
    <button
      type="button"
      className={`${TOOLBAR_BUTTON_CLASS} ${isTranslate ? 'view-control-bar__btn--teal' : 'view-control-bar__btn--orange'}`}
      onClick={() => {
        useSceneStore.getState().setOrbitMouseMode(isTranslate ? 'rotate' : 'translate');
      }}
      title={mouseTitle}
      aria-label={mouseTitle}
      aria-pressed={isTranslate}
    >
      <i className={`bi ${isTranslate ? 'bi-arrows-move' : 'bi-arrow-repeat'}`} aria-hidden="true" />
      <span className="fw-semibold">{isTranslate ? 'Trans' : 'Rota'}</span>
    </button>
  );

  const isTopView = activeCameraPos === 'west' && currentElevation === 90;
  const topIsoTitle = isTopView
    ? 'Revenir à la vue iso par défaut (Nord-Ouest 45°)'
    : 'Vue du dessus (Ouest 90°) — alterner avec Iso Nord-Ouest 45°';
  const topIsoButton = (
    <button
      type="button"
      className={`${TOOLBAR_BUTTON_CLASS} ${isTopView ? 'view-control-bar__btn--purple' : 'view-control-bar__outline--cyan'}`}
      onClick={() => {
        if (isTopView) {
          dispatchView('north-west', undefined, false, 45);
        } else {
          dispatchView('west', undefined, false, 90);
        }
      }}
      title={topIsoTitle}
      aria-label={topIsoTitle}
      aria-pressed={isTopView}
    >
      <i className={`bi ${isTopView ? 'bi-box' : 'bi-chevron-compact-up'}`} aria-hidden="true" />
      <span className="fw-semibold">{isTopView ? 'Iso' : 'Top'}</span>
    </button>
  );

  const cardinalGroup = (
    <PopoverSelect
      title="Direction de la vue"
      color="cyan"
      iconOnly
      items={CARDINAL_VIEWS.map(v => ({ value: v.key, icon: v.icon, label: v.label }))}
      value={activeCameraPos}
      onPick={key => dispatchView(key, undefined)}
    />
  );

  const elevationGroup = (
    <PopoverSelect
      title="Élévation caméra"
      color="green"
      items={ELEVATION_VIEWS.map(e => ({ value: e.angle, icon: e.icon, label: `${e.angle}°` }))}
      value={currentElevation}
      onPick={angle => dispatchView(activeCameraPos ?? 'north', undefined, false, angle)}
    />
  );

  const targetControls = showCharacterModes && (
    <div className="btn-group btn-group-sm view-control-bar__group" role="group" aria-label="Cible de la caméra">
      {CAMERA_TARGETS.map(choice => (
        <Fragment key={choice.target}>
          {choice.target === 'studio' && (
            <span
              className="view-control-bar__target-sep d-flex align-items-center px-1 small"
              title="Cible de la caméra"
            >
              <i className="bi bi-bullseye" aria-hidden="true" />
              <span className="visually-hidden">Cible caméra</span>
            </span>
          )}
          <button
            type="button"
            className={`${TOOLBAR_BUTTON_CLASS} ${!followedSubject && cameraTarget === choice.target ? 'view-control-bar__btn--blue' : 'btn-outline-secondary'}`}
            aria-label={`Cibler : ${choice.label}`}
            title={`Cibler : ${choice.label}`}
            aria-pressed={!followedSubject && cameraTarget === choice.target}
            onClick={() => selectArrowControl(choice.target, arrowControl)}
          >
            <i className={`bi ${choice.icon}`} aria-hidden="true" />
          </button>
        </Fragment>
      ))}
    </div>
  );

  const subjectControls = showCharacterModes && (
    <>
      <div className="btn-group btn-group-sm view-control-bar__group" role="group" aria-label="Sélection et suivi des personnages">
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} view-control-bar__btn--yellow`}
          onClick={chooseRandomCharacter}
          title="Changer aléatoirement de sujet (personnages, robots, animaux) (S)"
          aria-label="Changer aléatoirement de sujet (S)"
          aria-keyshortcuts="s"
        >
          <i className="bi bi-shuffle" aria-hidden="true" />
        </button>
        <SceneSubjectSelect hideUI={hideUI} />
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${cameraMode === 'follow' ? 'view-control-bar__btn--green' : 'btn-outline-secondary'}`}
          onClick={() => dispatchCameraMode('toggle-follow')}
          title="Follow / FPV (F / V : alterner)"
          aria-pressed={cameraMode === 'follow'}
        ><span className="fw-semibold">Follow</span></button>
        <button
          type="button"
          className={`${TOOLBAR_BUTTON_CLASS} ${cameraMode === 'fpv' ? 'view-control-bar__btn--blue' : 'btn-outline-secondary'}`}
          onClick={() => dispatchCameraMode('fpv')}
          title="FPV / Follow (V / F : alterner)"
          aria-pressed={cameraMode === 'fpv'}
        ><i className="bi bi-eye-fill" aria-hidden="true" /><span className="fw-semibold">FPV</span></button>
      </div>
      {targetControls}
      {(isVRSupported || isVRActive || isMobile) && (
        <div className="btn-group btn-group-sm view-control-bar__group" role="group" aria-label="Modes immersifs">
          {(isVRSupported || isVRActive) && (
            <button
              type="button"
              onClick={() => {
                document.dispatchEvent(new CustomEvent('toggle-vr'));
              }}
              className={`${TOOLBAR_BUTTON_CLASS} ${isVRActive ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
              title="Mode Réalité Virtuelle (WebXR)"
              aria-pressed={isVRActive}
              disabled={isImmersiveActive}
            >
              <i className="bi bi-headset-vr" aria-hidden="true" />
              <span className="fw-semibold">{isVRActive && <i className="bi bi-x-lg me-1" aria-hidden="true" />}VR</span>
            </button>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => {
                document.dispatchEvent(new CustomEvent('toggle-immersive'));
              }}
              className={`${TOOLBAR_BUTTON_CLASS} ${isImmersiveActive ? 'btn-danger text-white' : 'btn-outline-secondary'}`}
              title="Mode Immersif Gyroscope (Plein écran)"
              aria-pressed={isImmersiveActive}
              disabled={isVRActive}
            >
              <i className="bi bi-eye-fill" aria-hidden="true" />
              <span className="fw-semibold">{isImmersiveActive ? 'Quitter' : 'Immer'}</span>
            </button>
          )}
        </div>
      )}
    </>
  );

  const followExtraControls = (
    <>
      {(cameraMode === 'follow' || cameraMode === 'fpv') && (
        <button type="button" className={`${TOOLBAR_BUTTON_CLASS} btn-outline-danger`} onClick={() => dispatchCameraMode('reset-orbit')} title="Revenir au studio (Échap)" aria-label="Revenir au studio">
          <i className="bi bi-building" aria-hidden="true" /><span className="fw-semibold">Studio</span>
        </button>
      )}
    </>
  );

  const cameraControls = (
    <>
      {perspButton}
      {rotButton}
      {elevationGroup}
      {topIsoButton}
      {cardinalGroup}
    </>
  );

  const bar = dockSection === 'all' ? (
    <div className={`${TOOLBAR_CLASS} ${showCharacterModes ? 'flex-column align-items-stretch view-control-bar--multi-rows' : ''} ${inline ? 'view-control-bar--inline overflow-x-auto' : ''}`} role="toolbar" aria-label="Contrôle des vues">
      <div className="d-flex flex-nowrap align-items-center gap-1 view-control-bar__row">
        {subjectControls}
      </div>
      <div className="d-flex flex-nowrap align-items-center gap-1 view-control-bar__row">
        {cameraControls}
        {followExtraControls}
      </div>
    </div>
  ) : (
    <div className={`${TOOLBAR_CLASS} overflow-x-auto`} role="toolbar" aria-label={dockSection === 'life' ? 'Mode Vie' : dockSection === 'scene' ? 'Mode Scène' : 'Mode Dev'}>
      {dockSection === 'life' && (
        <>
          {subjectControls}
          {followExtraControls}
          {extraActions && <div className="vr my-1 flex-shrink-0" aria-hidden="true" />}
          {extraActions}
        </>
      )}
      {dockSection === 'scene' && (
        <>
          {cameraControls}
          {extraActions && <div className="vr my-1 flex-shrink-0" aria-hidden="true" />}
          {extraActions}
        </>
      )}
      {dockSection === 'dev' && extraActions}
    </div>
  );

  if (inline) {

    const inlineRow1 = (
      <div className="d-flex flex-nowrap align-items-center gap-1 view-control-bar__row">
        {toolbarPrefix}
        {zoomButton('in')}
        {perspButton}
        {beforeAmbianceActions}
      </div>
    );

    const inlineRow2 = (
      <div className="d-flex flex-nowrap align-items-center gap-1 view-control-bar__row">
        {zoomButton('out')}
        {rotButton}
        {elevationGroup}
        {topIsoButton}
        {cardinalGroup}
        {toolbarActions}
        <select
          className="form-select form-select-sm py-0 ps-2 mw-100 flex-shrink-0 bg-transparent text-body border-secondary small text-truncate view-control-bar__ambiance"
          value={currentHdri}
          onChange={event => setHdri(event.target.value)}
          aria-label="Ambiance de la preview 3D"
          title={HDRI_LIST.find(hdri => hdri.id === currentHdri)?.name ?? currentHdri}
        >
          {HDRI_LIST.map(hdri => (
            <option key={hdri.id} value={hdri.id}>{hdri.name}</option>
          ))}
        </select>
        {afterToolbarActions}
      </div>
    );

    const inventoryRow = (
      <div className="d-flex flex-nowrap align-items-center gap-1 view-control-bar__row">
        {toolbarPrefix}
        {zoomButton('out')}
        {zoomButton('in')}
        {rotButton}
        {elevationGroup}
        {topIsoButton}
        {cardinalGroup}
        {perspButton}
        {beforeAmbianceActions}
        {toolbarActions}
        <select
          className="form-select form-select-sm py-0 ps-2 mw-100 flex-shrink-0 bg-transparent text-body border-secondary small text-truncate view-control-bar__ambiance"
          value={currentHdri}
          onChange={event => setHdri(event.target.value)}
          aria-label="Ambiance de la preview 3D"
          title={HDRI_LIST.find(hdri => hdri.id === currentHdri)?.name ?? currentHdri}
        >
          {HDRI_LIST.map(hdri => (
            <option key={hdri.id} value={hdri.id}>{hdri.name}</option>
          ))}
        </select>
        {afterToolbarActions}
      </div>
    );

    return (
      <div className={`view-control-bar-inline d-flex flex-column align-items-center ${children ? 'gap-2 px-1 py-0' : 'gap-0 px-2 py-2'}`}>
            <div className={`${TOOLBAR_CLASS} ${inventoryLayout ? 'view-control-bar--inventory-single-row' : 'flex-column align-items-stretch view-control-bar--multi-rows'} view-control-bar--inline overflow-x-auto`} role="toolbar" aria-label="Contrôle des vues">
          {inventoryLayout ? inventoryRow : <>{inlineRow1}{inlineRow2}</>}
        </div>
        {children && <div className="w-100">{children}</div>}
      </div>
    );
  }

  return (
    <div className={`view-control-bar-dock ${position === 'bottom-center' ? 'view-control-bar-dock--center' : ''} ${children ? 'view-control-bar-dock--stacked gap-2' : ''}`} style={{ position: 'fixed', zIndex: 1000, ...positionStyle, ...mobilePositionStyle, ...mobileDockOffset }}>
      {directionalControls}
      {bar}
      {children && <div className="view-control-bar-dock__content mw-100">{children}</div>}
    </div>
  );
}
