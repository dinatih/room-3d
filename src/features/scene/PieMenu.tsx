/**
 * PieMenu.tsx
 *
 *   PieMenuPicker  — composant R3F (dans Canvas) : détecte l'objet survolé
 *   PieMenuOverlay    — composant HTML (hors Canvas) : dot sur hover, modal sur clic
 */
import React, { useEffect, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE   from 'three';
import { pieMenuState } from '@features/scene/pieMenuState';
import { useSceneStore, getSceneActionValue, resolveStoreKey } from '@features/scene/store/useSceneStore';
import { cameraState } from '@features/scene/cameraState';
import { LAYER_NEIGHBORS, LAYER_LIDAR } from '@config';

import { getActionDef, getActionLabel, type ActionDef } from './objectActionRegistry';
import { createObjectPicker, type PickTarget } from './objectPicker';
import { isHomeAssistantAction, isHomeAssistantControlDisabled, useHomeAssistant } from '../home-assistant/connection';
import { isHaUrl } from './camera/cameraUrlParams';
import { SimsFurnitureReservations, type SimsReservations } from './sims4/reservations/FurnitureReservations';
import type { SimsCommandInput } from './sims4/interactions/commands';

export function isDomoticPieAction(actionId: string): boolean {
  if (actionId === 'ceiling-camera-fisheye') return true;
  return isHomeAssistantAction(resolveStoreKey(actionId).name);
}

function isReservationAction(id: string) {
  return id.startsWith('sims-reservations:::');
}

export function filterPieMenuActions(actionIds: readonly string[], haViewOnly: boolean, showSimsReservations = false): string[] {
  return haViewOnly ? actionIds.filter(isDomoticPieAction)
    : actionIds.filter(id => !getActionDef(id)?.previewOnly
      && (showSimsReservations || (!isReservationAction(id) && !id.startsWith('sims:::') && !id.startsWith('smart-object:::'))));
}

function resolveRootAction(obj: THREE.Object3D, haViewOnly: boolean, showSimsReservations: boolean): PickTarget | null {
  const ha = obj.userData?.pieMenu as { label?: string; actions?: string[]; actionId?: string } | undefined;
  if (!ha) return null;
  const rawIds = ha.actions ?? (ha.actionId ? [ha.actionId] : null);
  const ids = rawIds ? filterPieMenuActions(rawIds, haViewOnly, showSimsReservations) : null;
  if (!ids?.length || !ids.some(id => getActionDef(id))) return null;
  return { label: ha.label ?? '', actionIds: ids };
}

// ── Composant R3F (à placer dans Canvas) ─────────────────────────────────────

const HOVER_PICK_INTERVAL_MS = 50;

export function PieMenuPicker({ showSimsReservations = false }: { showSimsReservations?: boolean }) {
  const { camera, gl, scene, invalidate } = useThree();
  const checkFrameHover = React.useRef<(() => void) | null>(null);
  useFrame(() => checkFrameHover.current?.());

  useEffect(() => {
    const haViewOnly = isHaUrl();
    const canvas = gl.domElement;
    const picker = createObjectPicker(gl);
    const pickLayers = new THREE.Layers();
    pickLayers.enableAll();
    pickLayers.disable(LAYER_NEIGHBORS);
    pickLayers.disable(LAYER_LIDAR);
    const downPos = { x: 0, y: 0 };
    let isDragGesture = false;
    let pointerInside = false;
    let pointerDirty = false;
    let pointerButtons = 0;
    const lastCameraMatrix = camera.matrixWorld.clone();
    const lastProjectionMatrix = camera.projectionMatrix.clone();
    let cachedRect = canvas.getBoundingClientRect();
    let lastPickMs = 0;
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => { cachedRect = canvas.getBoundingClientRect(); })
      : null;
    resizeObserver?.observe(canvas);

    function hideDot() {
      if (showTimer) { clearTimeout(showTimer); showTimer = null; }
      currentHoverKey = null;
      showReady = false;
      if (pieMenuState.visible) {
        pieMenuState.visible = false;
        pieMenuState.onUpdate?.();
      }
      canvas.style.cursor = '';
    }

    const resolve = (obj: THREE.Object3D) => resolveRootAction(obj, haViewOnly, showSimsReservations);

    function raycastAt(clientX: number, clientY: number): PickTarget | null {
      if (cameraState.isDragging) return null;
      const rect = cachedRect.width > 0 && cachedRect.height > 0 ? cachedRect : (cachedRect = canvas.getBoundingClientRect());
      return picker.pick(scene, camera, clientX, clientY, rect, pickLayers.mask, resolve);
    }

    // ── Souris : hover → dot réactif (250ms) et suivi fluide ──
    let showTimer: ReturnType<typeof setTimeout> | null = null;
    let showReady = false;
    let currentHoverKey: string | null = null;
    let lastClientX = 0;
    let lastClientY = 0;
    let hoverEpoch = 0;
    let unmounted = false;

    const onPointerDown = (e: PointerEvent) => {
      downPos.x = e.clientX;
      downPos.y = e.clientY;
      isDragGesture = false;
      pointerButtons = e.buttons;
      hoverEpoch++;
      hideDot();

      // Si double-clic ou clic multiple rapide, fermer immédiatement tout menu
      if (e.detail >= 2) {
        if (showTimer) { clearTimeout(showTimer); showTimer = null; }
        currentHoverKey = null;
        if (pieMenuState.locked) {
          pieMenuState.locked = false;
        }
        pieMenuState.visible = false;
        pieMenuState.onUpdate?.();
      }
    };

    function applyHoverResult(found: PickTarget | null, epoch: number) {
      if (unmounted || epoch !== hoverEpoch) return;
      if (!pointerInside || cameraState.isDragging || isDragGesture || pointerButtons > 0) {
        hideDot();
        return;
      }

      const newKey = found ? found.actionIds.join(',') : null;

      if (found && newKey) {
        if (currentHoverKey === newKey) {
          if (!showReady) return;
          pieMenuState.x = lastClientX;
          pieMenuState.y = lastClientY;
          if (!pieMenuState.visible) {
            pieMenuState.visible   = true;
            pieMenuState.label     = found.label;
            pieMenuState.actionIds = found.actionIds;
            canvas.style.cursor  = 'pointer';
          }
          pieMenuState.onUpdate?.();
        } else {
          hideDot();
          currentHoverKey = newKey;
          showTimer = setTimeout(() => {
            showTimer = null;
            showReady = true;
            pointerDirty = true;
            invalidate();
          }, 250);
        }
      } else {
        hideDot();
      }
    }

    function checkHover(): boolean {
      if (!pointerInside || cameraState.isDragging || isDragGesture || pointerButtons > 0) {
        hoverEpoch++;
        hideDot();
        return true;
      }

      const rect = cachedRect.width > 0 && cachedRect.height > 0 ? cachedRect : (cachedRect = canvas.getBoundingClientRect());
      const epoch = ++hoverEpoch;
      return picker.pickAsync(
        scene,
        camera,
        lastClientX,
        lastClientY,
        rect,
        pickLayers.mask,
        resolve,
        found => applyHoverResult(found, epoch),
      );
    }

    checkFrameHover.current = () => {
      if (!pointerInside) return;
      if (cameraState.isDragging) {
        hoverEpoch++;
        hideDot();
        return;
      }
      const cameraMoved = !camera.matrixWorld.equals(lastCameraMatrix) ||
          !camera.projectionMatrix.equals(lastProjectionMatrix);
      if (pointerDirty || cameraMoved) {
        const now = performance.now();
        if (now - lastPickMs < (pointerDirty ? HOVER_PICK_INTERVAL_MS : 100)) return;
        if (!checkHover()) return;
        pointerDirty = false;
        lastPickMs = now;
        lastCameraMatrix.copy(camera.matrixWorld);
        lastProjectionMatrix.copy(camera.projectionMatrix);
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (pieMenuState.touchActive) return;
      pointerInside = true;
      pointerButtons = e.buttons;
      if (e.buttons === 0) isDragGesture = false;

      if (e.buttons > 0 && Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) {
        isDragGesture = true;
      }

      if (isDragGesture || cameraState.isDragging || e.buttons > 0) {
        hideDot();
        return;
      }

      lastClientX = e.clientX;
      lastClientY = e.clientY;

      // Regrouper les mouvements : seule la dernière position sera testée au prochain rendu.
      pointerDirty = true;
      invalidate();
    };

    const onPointerUp = (e: PointerEvent) => {
      pointerButtons = e.buttons;
    };

    const onLeave = () => { 
      pointerInside = false;
      pointerDirty = false;
      hoverEpoch++;
      hideDot();
    };

    const onDblClick = () => {
      if (showTimer) { clearTimeout(showTimer); showTimer = null; }
      currentHoverKey = null;
      pieMenuState.locked = false;
      pieMenuState.visible = false;
      pieMenuState.onUpdate?.();
    };

    // ── Clic : épingle / ferme le modal ──────────────────────────────────────
    const onClick = (e: MouseEvent) => {
      if (pieMenuState.touchActive) return;

      // Double-clic, glissé de caméra ou caméra en cours de drag -> ignorer et fermer
      if (isDragGesture || e.detail >= 2 || cameraState.isDragging) {
        if (pieMenuState.locked) {
          pieMenuState.locked = false;
          pieMenuState.onUpdate?.();
        }
        return;
      }

      const found = raycastAt(e.clientX, e.clientY);
      if (found) {
        const sameObject = pieMenuState.locked &&
          pieMenuState.lockedActionIds.join(',') === found.actionIds.join(',');
        if (sameObject) {
          pieMenuState.locked = false;
        } else {
          pieMenuState.locked           = true;
          pieMenuState.lockedLabel      = found.label;
          pieMenuState.lockedActionIds  = found.actionIds;
          pieMenuState.lockedX          = e.clientX;
          pieMenuState.lockedY          = e.clientY;
        }
      } else {
        pieMenuState.locked = false;
      }
      pieMenuState.onUpdate?.();
    };

    // ── Echap : ferme le modal ────────────────────────────────────────────────
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pieMenuState.locked) {
        pieMenuState.locked = false;
        pieMenuState.onUpdate?.();
      }
    };

    // ── Tactile : tap pour afficher / masquer ─────────────────────────────────
    let touchMoved = false;
    const onTouchStart = () => { touchMoved = false; };
    const onTouchMove  = () => { touchMoved = true; };

    const onTouchEnd = (e: TouchEvent) => {
      if (touchMoved) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const found = raycastAt(t.clientX, t.clientY);
      if (found) {
        const same = pieMenuState.touchActive &&
          pieMenuState.lockedActionIds.join(',') === found.actionIds.join(',');
        if (same) {
          pieMenuState.locked      = false;
          pieMenuState.touchActive = false;
        } else {
          pieMenuState.locked           = true;
          pieMenuState.touchActive      = true;
          pieMenuState.lockedLabel      = found.label;
          pieMenuState.lockedActionIds  = found.actionIds;
          pieMenuState.lockedX          = t.clientX;
          pieMenuState.lockedY          = t.clientY;
        }
      } else {
        pieMenuState.locked      = false;
        pieMenuState.touchActive = false;
      }
      pieMenuState.onUpdate?.();
    };

    const onCacheInvalidate = () => {
      lastPickMs = 0;
      pointerDirty = true;
      invalidate();
    };

    canvas.addEventListener('pointerdown',  onPointerDown);
    canvas.addEventListener('pointerup',    onPointerUp);
    canvas.addEventListener('pointermove',  onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('click',        onClick);
    canvas.addEventListener('dblclick',     onDblClick);
    window.addEventListener('keydown',      onKeyDown);
    window.addEventListener('blur',         onLeave);
    document.addEventListener('pie-menu-invalidate', onCacheInvalidate);
    canvas.addEventListener('touchstart',   onTouchStart, { passive: true });
    canvas.addEventListener('touchmove',    onTouchMove,  { passive: true });
    canvas.addEventListener('touchend',     onTouchEnd);
    return () => {
      unmounted = true;
      hoverEpoch++;
      resizeObserver?.disconnect();
      picker.dispose();
      canvas.removeEventListener('pointerdown',  onPointerDown);
      canvas.removeEventListener('pointerup',    onPointerUp);
      canvas.removeEventListener('pointermove',  onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('click',        onClick);
      canvas.removeEventListener('dblclick',     onDblClick);
      window.removeEventListener('keydown',      onKeyDown);
      window.removeEventListener('blur',         onLeave);
      document.removeEventListener('pie-menu-invalidate', onCacheInvalidate);
      canvas.removeEventListener('touchstart',   onTouchStart);
      canvas.removeEventListener('touchmove',    onTouchMove);
      canvas.removeEventListener('touchend',     onTouchEnd);
      checkFrameHover.current = null;
      onLeave();
    };
  }, [camera, gl, scene, invalidate, showSimsReservations]);

  return null;
}

// ── Composant HTML (à placer hors Canvas) ────────────────────────────────────

// Injecte l'animation pulse une seule fois dans le document
let pulseInjected = false;
function injectPulse() {
  if (pulseInjected) return;
  pulseInjected = true;
  const s = document.createElement('style');
  s.textContent = `
    @keyframes hover-dot-pulse {
      0%,100% { transform: scale(1);    opacity: 0.85; }
      50%      { transform: scale(1.25); opacity: 1;    }
    }
    .hover-dot-indicator { animation: hover-dot-pulse 1.1s ease-in-out infinite; }
  `;
  document.head.appendChild(s);
}


function PieMenuPanel({
  lockedLabel, lockedActionIds, lockedX, lockedY, simsReservations, simsActions,
}: {
  lockedLabel: string;
  lockedActionIds: string[];
  lockedX: number;
  lockedY: number;
  simsReservations?: SimsReservations;
  simsActions?: { label: string; disabled: (input: SimsCommandInput) => boolean; reason: (input: SimsCommandInput) => string | undefined; run: (input: SimsCommandInput) => void };
}) {
  const ha = useHomeAssistant();
  // S'abonne aux changements d'états du mobilier uniquement tant que la modale est ouverte
  useSceneStore(state => state.furniture);
  useSceneStore(state => state.extraStates);
  useSceneStore(state => state.desk2ScreenActive);

  const [selectedValues, setSelectedValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const handler = (e: Event) => {
      const { key, value } = (e as CustomEvent).detail;
      if (value !== undefined) {
        setSelectedValues(prev => ({ ...prev, [key]: String(value) }));
      }
    };
    document.addEventListener('furniture-toggle', handler);
    return () => document.removeEventListener('furniture-toggle', handler);
  }, []);

  const haViewOnly = isHaUrl();
  const lockedIds = filterPieMenuActions(lockedActionIds, haViewOnly, Boolean(simsReservations));
  const lockedActions = lockedIds.filter(id => !isReservationAction(id)).map(getActionDef)
    .filter((action): action is ActionDef => Boolean(action && (!action.simsCommand || simsActions)));
  const reservationActions = simsReservations
    ? lockedIds.filter(id => isReservationAction(id) || id.startsWith('smart-object:::'))
    : [];

  if (lockedActions.length === 0 && reservationActions.length === 0) return null;

  const GAP = 14, approxW = reservationActions.length ? 260 : 160;
  const approxH = 44 + lockedActions.length * 38 + (reservationActions.length ? 90 : 0);
  let modalLeft = lockedX + GAP;
  let modalTop = lockedY - approxH / 2;
  if (modalLeft + approxW > window.innerWidth - 8) modalLeft = lockedX - approxW - GAP;
  if (modalTop < 8) modalTop = 8;
  if (modalTop + approxH > window.innerHeight - 8) modalTop = window.innerHeight - approxH - 8;

  return (
    <div
      className="d-flex flex-column gap-1 p-2 rounded small"
      onTouchEnd={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
      style={{
        position: 'fixed', left: modalLeft, top: modalTop, zIndex: 300,
        background: 'rgba(10,10,20,0.45)',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(255,255,255,0.10)',
        pointerEvents: 'all',
      }}
    >
      <div className="small fw-semibold text-light">{lockedLabel}</div>
      {simsReservations && reservationActions.length > 0 &&
        <SimsFurnitureReservations {...simsReservations} actions={reservationActions} />}
      {lockedActions.map((action, i) => {
        if (action.simsCommand && simsActions) {
          const { simsCommand } = action;
          const reason = simsActions.reason(simsCommand);
          return <div key={action.id} className="d-grid gap-1">
            <button type="button" className="btn btn-sm btn-outline-info" disabled={simsActions.disabled(simsCommand)}
              onClick={() => {
                simsActions.run(simsCommand);
                pieMenuState.locked = false;
                pieMenuState.touchActive = false;
                pieMenuState.onUpdate?.();
              }}>{getActionLabel(action.id)} · {simsActions.label}</button>
            {reason && <small className="text-warning">{reason}</small>}
          </div>;
        }
        if (action.type === 'select') {
          const opts = action.options ?? [];
          const val = selectedValues[action.id] ?? '';

          return (
            <div key={i} className="d-flex flex-column">
              <select
                className="form-select form-select-sm py-0 text-warning bg-dark border-warning"
                onKeyDown={(e) => e.stopPropagation()}
                value={val}
                onChange={(e) => {
                  const newVal = e.target.value;
                  setSelectedValues(prev => ({ ...prev, [action.id]: newVal }));
                  document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: action.id, value: newVal } }));
                  pieMenuState.onUpdate?.();
                }}
              >
                <option value="" disabled>{getActionLabel(action.id, getSceneActionValue(action.id))} ({opts.length})</option>
                {opts.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value === val ? `▶ ${opt.label}` : opt.label}
                  </option>
                ))}
              </select>
            </div>
          );
        }
        return (
          <button
            key={i}
            disabled={isHomeAssistantControlDisabled(resolveStoreKey(action.id).name, ha)}
            className="btn btn-sm btn-outline-warning py-0 px-2 fw-semibold"
            onClick={() => {
              useSceneStore.getState().triggerAction(action.id, undefined, 'user');
              pieMenuState.locked = false;
              pieMenuState.touchActive = false;
              pieMenuState.onUpdate?.();
            }}
          >
            {action.icon && <i className={`bi ${action.icon} me-1`} aria-hidden="true" />}
            {getActionLabel(action.id, getSceneActionValue(action.id))}
          </button>
        );
      })}
    </div>
  );
}

export function PieMenuOverlay({ simsReservations, simsActions }: {
  simsReservations?: SimsReservations;
  simsActions?: { label: string; disabled: (input: SimsCommandInput) => boolean; reason: (input: SimsCommandInput) => string | undefined; run: (input: SimsCommandInput) => void };
}) {
  const dotRef = React.useRef<HTMLDivElement>(null);

  const [state, setState] = useState({
    visible: false, label: '', actionIds: [] as string[],
    locked: false, lockedLabel: '', lockedActionIds: [] as string[], lockedX: 0, lockedY: 0,
  });

  useEffect(() => {
    injectPulse();
    pieMenuState.onUpdate = () => {
      // Direct DOM update for tracking (zero lag)
      if (dotRef.current) {
        dotRef.current.style.left = `${pieMenuState.x + 10}px`;
        dotRef.current.style.top = `${pieMenuState.y - 20}px`;
      }

      setState(prev => {
        if (prev.visible !== pieMenuState.visible ||
            prev.locked !== pieMenuState.locked ||
            prev.lockedX !== pieMenuState.lockedX ||
            prev.lockedY !== pieMenuState.lockedY ||
            prev.actionIds.join(',') !== pieMenuState.actionIds.join(',') ||
            prev.lockedActionIds.join(',') !== pieMenuState.lockedActionIds.join(',')) {
          return {
            visible:         pieMenuState.visible,
            label:           pieMenuState.label,
            actionIds:       pieMenuState.actionIds,
            locked:          pieMenuState.locked,
            lockedLabel:     pieMenuState.lockedLabel,
            lockedActionIds: pieMenuState.lockedActionIds,
            lockedX:         pieMenuState.lockedX,
            lockedY:         pieMenuState.lockedY,
          };
        }
        return prev;
      });
    };
    return () => { pieMenuState.onUpdate = null; };
  }, []);

  const showDot = state.visible && !state.locked;

  return (
    <>
      {/* ── Indicateur circulaire de survol ── */}
      <div
        ref={dotRef}
        className="hover-dot-indicator"
        style={{
          position: 'fixed',
          display: showDot ? 'block' : 'none',
          left: pieMenuState.x + 10,
          top:  pieMenuState.y - 20,
          width: 14, height: 14,
          borderRadius: '50%',
          background: 'rgba(255,215,0,0.55)',
          border: '2px solid #ffd700',
          boxShadow: '0 0 10px rgba(255,215,0,0.55)',
          pointerEvents: 'none',
          zIndex: 300,
        }}
      />

      {/* ── Modal épinglé au clic (abonnements store/HA uniquement quand ouvert) ── */}
      {state.locked && (
        <PieMenuPanel
          lockedLabel={state.lockedLabel}
          lockedActionIds={state.lockedActionIds}
          lockedX={state.lockedX}
          lockedY={state.lockedY}
          simsReservations={simsReservations}
          simsActions={simsActions}
        />
      )}
    </>
  );
}
