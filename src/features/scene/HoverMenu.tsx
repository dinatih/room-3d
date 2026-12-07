import { isLaundryAction } from './ai/laundry';
/**
 * HoverMenu.tsx
 *
 *   HoverRaycaster  — composant R3F (dans Canvas) : détecte l'objet survolé
 *   HoverOverlay    — composant HTML (hors Canvas) : dot sur hover, modal sur clic
 */
import React, { useEffect, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE   from 'three';
import { hoverState } from '@features/scene/hoverState';
import { useSceneStore, getSceneActionValue, resolveStoreKey } from '@features/scene/store/useSceneStore';
import { cameraState } from '@features/scene/cameraState';
import { appLog } from '@features/ui/AppConsole';
import { LAYER_NEIGHBORS, LAYER_LIDAR } from '@config';
import { getSmartObject } from './ai/smartObjectRegistry';
import { duoSessionManager } from './ai/duoSessionManager';
import { resolveNavigation } from './ai/navigation/navigationScope';
import { OccupancyManager } from './ai/occupancyManager';
import { AUTONOMOUS_NPC_IDS, findCharacter, isCharacterVisibleInMode } from './characterConfig';

import { getActionDef, getActionLabel, type ActionDef } from './objectActionRegistry';
import { isHomeAssistantAction, isHomeAssistantControlDisabled, useHomeAssistant } from '../home-assistant/connection';
import { isHaUrl } from './camera/cameraUrlParams';
import { SimsFurnitureReservations, type SimsReservations } from './character/SimsFurnitureReservations';
import type { SimsCommandInput } from './character/simsaCommands';

export function isDomoticHoverAction(actionId: string): boolean {
  if (actionId === 'ceiling-camera-fisheye') return true;
  return isHomeAssistantAction(resolveStoreKey(actionId).name);
}

function isReservationAction(id: string) {
  return id.startsWith('sims-reservations:::');
}

export function filterHoverActions(actionIds: readonly string[], haViewOnly: boolean, showSimsReservations = false): string[] {
  return haViewOnly ? actionIds.filter(isDomoticHoverAction)
    : actionIds.filter(id => showSimsReservations || (!isReservationAction(id) && !id.startsWith('sims:::')));
}

function resolveAction(obj: THREE.Object3D, haViewOnly: boolean, showSimsReservations: boolean): { label: string; actionIds: string[] } | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const ha = cur.userData?.hoverAction as any;
    if (ha) {
      const rawIds: string[] | null = ha.actions ?? (ha.actionId ? [ha.actionId] : null);
      const ids = rawIds ? filterHoverActions(rawIds, haViewOnly, showSimsReservations) : null;
      if (ids?.length) return { label: ha.label as string, actionIds: ids };
    }
    cur = cur.parent;
  }
  return null;
}

// ── Composant R3F (à placer dans Canvas) ─────────────────────────────────────

export function HoverRaycaster({ showSimsReservations = false }: { showSimsReservations?: boolean }) {
  const { camera, gl, scene, invalidate } = useThree();
  const checkFrameHover = React.useRef<(() => void) | null>(null);
  useFrame(() => checkFrameHover.current?.());

  useEffect(() => {
    const haViewOnly = isHaUrl();
    const canvas = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const pointer   = new THREE.Vector2();
    let interactiveCache: THREE.Object3D[] = [];
    let occluderCache: THREE.Object3D[] = [];
    let lastCacheTime = 0;
    const downPos = { x: 0, y: 0 };
    let isDragGesture = false;
    let pointerInside = false;
    let pointerDirty = false;
    let pointerButtons = 0;
    const lastCameraMatrix = camera.matrixWorld.clone();
    const lastProjectionMatrix = camera.projectionMatrix.clone();
    let cachedRect = canvas.getBoundingClientRect();
    let lastCameraHoverMs = 0;
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => { cachedRect = canvas.getBoundingClientRect(); })
      : null;
    resizeObserver?.observe(canvas);

    function refreshCaches() {
      const now = performance.now();
      if (now - lastCacheTime < 3000 && interactiveCache.length > 0) return;
      interactiveCache = [];
      occluderCache = [];
      scene.traverse(obj => {
        const hoverAction = obj.userData?.hoverAction as { actions?: string[]; actionId?: string } | undefined;
        if (hoverAction) {
          const rawIds = hoverAction.actions ?? (hoverAction.actionId ? [hoverAction.actionId] : []);
          if (filterHoverActions(rawIds, haViewOnly, showSimsReservations).length > 0) {
            interactiveCache.push(obj);
          }
        }
        // Collecter uniquement les structures opaques (murs, cloisons, portes) comme occulteurs potentiels
        if (
          obj.visible &&
          (
            obj.userData?.brickType === 'wall' ||
            obj.userData?.isDoor ||
            obj.name === 'merged-walls' ||
            obj.name?.includes('door') ||
            obj.name?.includes('Door') ||
            obj.name === 'walls-group'
          )
        ) {
          occluderCache.push(obj);
        }
      });
      // intersectObjects est récursif : ne parcourir chaque sous-arbre qu'une fois.
      for (const cache of [interactiveCache, occluderCache]) {
        const roots = new Set(cache);
        const unique = cache.filter(obj => {
          for (let parent = obj.parent; parent; parent = parent.parent) {
            if (roots.has(parent)) return false;
          }
          return true;
        });
        cache.splice(0, cache.length, ...unique);
      }
      lastCacheTime = now;
    }

    function hideDot() {
      if (showTimer) { clearTimeout(showTimer); showTimer = null; }
      currentHoverKey = null;
      showReady = false;
      if (hoverState.visible) {
        hoverState.visible = false;
        hoverState.onUpdate?.();
      }
      canvas.style.cursor = '';
    }

    const occlusionRaycaster = new THREE.Raycaster();
    let occlusionHits: THREE.Intersection[] | null = null;

    function isOccluded(targetPoint: THREE.Vector3, targetObj: THREE.Object3D): boolean {
      const dist = targetPoint.distanceTo(raycaster.ray.origin);
      if (dist < 1.0) return false;
      // Tous les hits de ce survol partagent le même rayon caméra.
      occlusionHits ??= occlusionRaycaster.intersectObjects(occluderCache, true);

      // Trouver la racine de l'objet cible pour éviter l'auto-occlusion
      let targetRoot: THREE.Object3D = targetObj;
      while (targetRoot.parent && targetRoot.parent !== scene) {
        if (targetRoot.userData?.hoverAction) break;
        targetRoot = targetRoot.parent;
      }

      for (const occ of occlusionHits) {
        if (occ.distance > Math.max(0.6, dist - 1.0)) break;
        let ancestor: THREE.Object3D | null = occ.object;
        while (ancestor && ancestor !== scene && ancestor.visible) ancestor = ancestor.parent;
        if (ancestor !== scene || !scene.visible) continue;

        // Ignorer les éléments non surfaciques (lignes, sprites, points)
        if ((occ.object as any).isLine || (occ.object as any).isSprite || (occ.object as any).isPoints) continue;

        // Ignorer si l'occulteur fait partie du même objet interactif
        let cur: THREE.Object3D | null = occ.object;
        let isSelf = false;
        while (cur) {
          if (cur === targetRoot || cur === targetObj || (targetRoot.userData?.hoverAction && cur.userData?.hoverAction === targetRoot.userData.hoverAction)) {
            isSelf = true;
            break;
          }
          cur = cur.parent;
        }
        if (isSelf) continue;

        // Ignorer plafonds, sols et helpers
        if (occ.object.userData?.brickType === 'ceiling' || occ.object.userData?.brickType === 'ground') continue;
        if (occ.object.userData?.isHelper || occ.object.name?.includes('helper') || occ.object.name?.includes('Helper')) continue;

        // Tester la face touchée : les murs peuvent mêler faces opaques et invisibles.
        const materials = (occ.object as THREE.Mesh).material;
        const mat = (Array.isArray(materials)
          ? materials[occ.face!.materialIndex]
          : materials) as THREE.Material & { transmission?: number };
        if (mat) {
          if (!mat.visible || (mat.transparent && mat.opacity < 1) || (mat.transmission ?? 0) > 0) continue;
        }

        // Un obstacle opaque se trouve entre la caméra et l'objet
        return true;
      }

      return false;
    }

    function raycastAt(clientX: number, clientY: number): { label: string; actionIds: string[] } | null {
      if (cameraState.isDragging) return null;

      refreshCaches();

      const rect = cachedRect.width > 0 && cachedRect.height > 0 ? cachedRect : (cachedRect = canvas.getBoundingClientRect());
      pointer.x =  ((clientX - rect.left) / rect.width)  * 2 - 1;
      pointer.y = -((clientY - rect.top)  / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      raycaster.layers.enableAll();
      raycaster.layers.disable(LAYER_NEIGHBORS);
      raycaster.layers.disable(LAYER_LIDAR);
      const hits = raycaster.intersectObjects(interactiveCache, true);
      occlusionHits = null;
      occlusionRaycaster.ray.copy(raycaster.ray);
      occlusionRaycaster.camera = camera;
      occlusionRaycaster.layers.mask = raycaster.layers.mask;
      occlusionRaycaster.near = 0.5;
      occlusionRaycaster.far = hits.length ? Math.max(0.6, hits[hits.length - 1].distance - 1.0) : 0.6;
      let bestAction: { label: string; actionIds: string[] } | null = null;

      for (const hit of hits) {
        let ancestor: THREE.Object3D | null = hit.object;
        while (ancestor && ancestor !== scene && ancestor.visible) ancestor = ancestor.parent;
        // Les caches peuvent encore contenir un objet démonté ou masqué par son parent.
        if (ancestor !== scene || !scene.visible) continue;
        const mat = (hit.object as THREE.Mesh).material as THREE.Material & {
          transparent?: boolean; opacity?: number;
        };
        const isTransparent = Array.isArray(mat)
          ? (mat as THREE.Material[]).every(m =>
              (m as typeof mat).transparent && ((m as typeof mat).opacity ?? 1) < 0.3)
          : mat?.transparent && (mat?.opacity ?? 1) < 0.3;
        if (!hit.object.userData?.isHoverProxy && isTransparent) continue;
        if (hit.object.userData?.brickType === 'ceiling') continue;
        if (hit.object.userData?.brickType === 'ground')  continue;

        const action = resolveAction(hit.object, haViewOnly, showSimsReservations);
        if (action && action.actionIds.some(id => getActionDef(id))) {
          // Vérifier si l'objet est masqué par un mur ou obstacle devant lui
          if (isOccluded(hit.point, hit.object)) {
            continue;
          }

          // Si on touche un smart-object (ex: cercle AiZone Dormir/S'asseoir), priorité absolue immédiate
          if (action.actionIds.some(id => id.startsWith('smart-object:::'))) {
            return action;
          }
          if (!bestAction) {
            bestAction = action;
            break;
          }
        }
      }
      return bestAction;
    }

    // ── Souris : hover → dot réactif (250ms) et suivi fluide ──
    let showTimer: ReturnType<typeof setTimeout> | null = null;
    let showReady = false;
    let currentHoverKey: string | null = null;
    let lastClientX = 0;
    let lastClientY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downPos.x = e.clientX;
      downPos.y = e.clientY;
      isDragGesture = false;
      pointerButtons = e.buttons;
      hideDot();

      // Si double-clic ou clic multiple rapide, fermer immédiatement tout menu
      if (e.detail >= 2) {
        if (showTimer) { clearTimeout(showTimer); showTimer = null; }
        currentHoverKey = null;
        if (hoverState.locked) {
          hoverState.locked = false;
        }
        hoverState.visible = false;
        hoverState.onUpdate?.();
      }
    };

    function checkHover() {
      if (!pointerInside || cameraState.isDragging || isDragGesture || pointerButtons > 0) {
        hideDot();
        return;
      }

      const found = raycastAt(lastClientX, lastClientY);
      const newKey = found ? found.actionIds.join(',') : null;

      if (found && newKey) {
        if (currentHoverKey === newKey) {
          if (!showReady) return;
          hoverState.x = lastClientX;
          hoverState.y = lastClientY;
          if (!hoverState.visible) {
            hoverState.visible   = true;
            hoverState.label     = found.label;
            hoverState.actionIds = found.actionIds;
            canvas.style.cursor  = 'pointer';
          }
          hoverState.onUpdate?.();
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

    checkFrameHover.current = () => {
      if (!pointerInside) return;
      if (cameraState.isDragging) {
        hideDot();
        return;
      }
      const cameraMoved = !camera.matrixWorld.equals(lastCameraMatrix) ||
          !camera.projectionMatrix.equals(lastProjectionMatrix);
      if (pointerDirty || cameraMoved) {
        const now = performance.now();
        if (!pointerDirty && now - lastCameraHoverMs < 100) return;
        pointerDirty = false;
        lastCameraHoverMs = now;
        lastCameraMatrix.copy(camera.matrixWorld);
        lastProjectionMatrix.copy(camera.projectionMatrix);
        checkHover();
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (hoverState.touchActive) return;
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
      hideDot();
    };

    const onDblClick = () => {
      if (showTimer) { clearTimeout(showTimer); showTimer = null; }
      currentHoverKey = null;
      hoverState.locked = false;
      hoverState.visible = false;
      hoverState.onUpdate?.();
    };

    // ── Clic : épingle / ferme le modal ──────────────────────────────────────
    const onClick = (e: MouseEvent) => {
      if (hoverState.touchActive) return;

      // Double-clic, glissé de caméra ou caméra en cours de drag -> ignorer et fermer
      if (isDragGesture || e.detail >= 2 || cameraState.isDragging) {
        if (hoverState.locked) {
          hoverState.locked = false;
          hoverState.onUpdate?.();
        }
        return;
      }

      const found = raycastAt(e.clientX, e.clientY);
      if (found) {
        const sameObject = hoverState.locked &&
          hoverState.lockedActionIds.join(',') === found.actionIds.join(',');
        if (sameObject) {
          hoverState.locked = false;
        } else {
          hoverState.locked           = true;
          hoverState.lockedLabel      = found.label;
          hoverState.lockedActionIds  = found.actionIds;
          hoverState.lockedX          = e.clientX;
          hoverState.lockedY          = e.clientY;
        }
      } else {
        hoverState.locked = false;
      }
      hoverState.onUpdate?.();
    };

    // ── Echap : ferme le modal ────────────────────────────────────────────────
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && hoverState.locked) {
        hoverState.locked = false;
        hoverState.onUpdate?.();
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
        const same = hoverState.touchActive &&
          hoverState.lockedActionIds.join(',') === found.actionIds.join(',');
        if (same) {
          hoverState.locked      = false;
          hoverState.touchActive = false;
        } else {
          hoverState.locked           = true;
          hoverState.touchActive      = true;
          hoverState.lockedLabel      = found.label;
          hoverState.lockedActionIds  = found.actionIds;
          hoverState.lockedX          = t.clientX;
          hoverState.lockedY          = t.clientY;
        }
      } else {
        hoverState.locked      = false;
        hoverState.touchActive = false;
      }
      hoverState.onUpdate?.();
    };

    const onCacheInvalidate = () => {
      lastCacheTime = 0;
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
    document.addEventListener('hover-cache-invalidate', onCacheInvalidate);
    canvas.addEventListener('touchstart',   onTouchStart, { passive: true });
    canvas.addEventListener('touchmove',    onTouchMove,  { passive: true });
    canvas.addEventListener('touchend',     onTouchEnd);
    return () => {
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown',  onPointerDown);
      canvas.removeEventListener('pointerup',    onPointerUp);
      canvas.removeEventListener('pointermove',  onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('click',        onClick);
      canvas.removeEventListener('dblclick',     onDblClick);
      window.removeEventListener('keydown',      onKeyDown);
      window.removeEventListener('blur',         onLeave);
      document.removeEventListener('hover-cache-invalidate', onCacheInvalidate);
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

const ASSIGNMENT_NOTICE_DURATION_MS = 4000;

export function HoverOverlay({ simsReservations, simsActions }: {
  simsReservations?: SimsReservations;
  simsActions?: { label: string; disabled: boolean; reason: (input: SimsCommandInput) => string | undefined; run: (input: SimsCommandInput) => void };
}) {
  const ha = useHomeAssistant();
  const dotRef = React.useRef<HTMLDivElement>(null);
  
  const [assignment, setAssignment] = useState<{ characterId: string; actionName: string } | null>(null);

  useEffect(() => {
    if (!assignment) return;
    const timeout = window.setTimeout(() => setAssignment(null), ASSIGNMENT_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [assignment]);

  // S'abonne aux changements d'états du mobilier pour re-rendre les labels réactifs (ex: Ouvrir/Fermer)
  useSceneStore(state => state.furniture);
  useSceneStore(state => state.extraStates);
  useSceneStore(state => state.desk2ScreenActive);
  
  const [state, setState] = useState({
    visible: false, label: '', actionIds: [] as string[],
    locked: false, lockedLabel: '', lockedActionIds: [] as string[], lockedX: 0, lockedY: 0,
  });

  useEffect(() => {
    injectPulse();
    hoverState.onUpdate = () => {
      // Direct DOM update for tracking (zero lag)
      if (dotRef.current) {
        dotRef.current.style.left = `${hoverState.x + 10}px`;
        dotRef.current.style.top  = `${hoverState.y - 20}px`;
      }

      setState(prev => {
        // Only trigger React state update if visible/locked state changes, not just coordinates
        if (prev.visible !== hoverState.visible || 
            prev.locked !== hoverState.locked || 
            prev.lockedX !== hoverState.lockedX || 
            prev.lockedY !== hoverState.lockedY ||
            prev.actionIds.join(',') !== hoverState.actionIds.join(',') ||
            prev.lockedActionIds.join(',') !== hoverState.lockedActionIds.join(',')) {
          return {
            visible:         hoverState.visible,
            label:           hoverState.label,
            actionIds:       hoverState.actionIds,
            locked:          hoverState.locked,
            lockedLabel:     hoverState.lockedLabel,
            lockedActionIds: hoverState.lockedActionIds,
            lockedX:         hoverState.lockedX,
            lockedY:         hoverState.lockedY,
          };
        }
        return prev;
      });
    };
    return () => { hoverState.onUpdate = null; };
  }, []);

  const showDot   = state.visible && !state.locked;
  const showModal = state.locked;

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
  const lockedIds = showModal ? filterHoverActions(state.lockedActionIds, haViewOnly, Boolean(simsReservations)) : [];
  const lockedActions = lockedIds.filter(id => !isReservationAction(id)).map(getActionDef)
    .filter((action): action is ActionDef => Boolean(action && (!action.simsCommand || simsActions)));
  const reservationActions = simsReservations
    ? lockedIds.filter(id => isReservationAction(id) || id.startsWith('smart-object:::'))
    : [];

  let modalLeft = 0, modalTop = 0;
  if (showModal) {
    const GAP = 14, approxW = reservationActions.length ? 260 : 160;
    const approxH = 44 + lockedActions.length * 38 + (reservationActions.length ? 90 : 0);
    modalLeft = state.lockedX + GAP;
    modalTop  = state.lockedY - approxH / 2;
    if (modalLeft + approxW > window.innerWidth  - 8) modalLeft = state.lockedX - approxW - GAP;
    if (modalTop < 8)                                 modalTop  = 8;
    if (modalTop + approxH > window.innerHeight  - 8) modalTop  = window.innerHeight - approxH - 8;
  }

  return (
    <>
      {/* ── Indicateur circulaire de survol ── */}
      <div
        ref={dotRef}
        className="hover-dot-indicator"
        style={{
          position: 'fixed',
          display: showDot ? 'block' : 'none',
          left: hoverState.x + 10,
          top:  hoverState.y - 20,
          width: 14, height: 14,
          borderRadius: '50%',
          background: 'rgba(255,215,0,0.55)',
          border: '2px solid #ffd700',
          boxShadow: '0 0 10px rgba(255,215,0,0.55)',
          pointerEvents: 'none',
          zIndex: 300,
        }}
      />

      <div role="status" className="position-fixed top-0 start-50 translate-middle-x mt-3 pe-none z-3">
        {assignment && (
          <div className="bg-dark text-light border border-warning rounded-pill shadow px-3 py-2 small">
            <strong>{findCharacter(assignment.characterId)?.name ?? assignment.characterId}</strong>
            {' · '}{assignment.actionName}
          </div>
        )}
      </div>

      {/* ── Modal épinglé au clic ── */}
      {showModal && (lockedActions.length > 0 || reservationActions.length > 0) && (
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
          <div className="small fw-semibold text-light">{state.lockedLabel}</div>
          {simsReservations && reservationActions.length > 0 &&
            <SimsFurnitureReservations {...simsReservations} actions={reservationActions} />}
          {lockedActions.map((action, i) => {
            if (action.simsCommand && simsActions) {
              const { simsCommand } = action;
              const reason = simsActions.reason(simsCommand);
              return <div key={action.id} className="d-grid gap-1">
                <button type="button" className="btn btn-sm btn-outline-info" disabled={simsActions.disabled}
                  onClick={() => {
                    simsActions.run(simsCommand);
                    hoverState.locked = false;
                    hoverState.touchActive = false;
                    hoverState.onUpdate?.();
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
                      hoverState.onUpdate?.();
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
                onClick={async () => {
                  if (action.id.startsWith('select-character-')) {
                    const targetCharacterId = action.id.replace('select-character-', '');
                    useSceneStore.getState().setActiveCharacterId(targetCharacterId);
                    appLog(targetCharacterId, `🎯 Personnage actif défini : ${state.lockedLabel}`, {
                      category: 'system',
                      action: 'active_character_set',
                      actors: [targetCharacterId],
                    });
                  } else if (action.id.startsWith('smart-object:::')) {
                    const [, objectId, slotId] = action.id.split(':::');
                    const obj = getSmartObject(objectId);
                    const slot = obj?.slots.find(s => s.slotId === slotId);
                    const targetPos = slot?.approachOffset ?? slot?.offset ?? obj?.position ?? [0, 0, 0];

                    if (slot?.isDuo) {
                      const activeId = useSceneStore.getState().activeCharacterId;
                      const leaderId = (activeId && activeId !== 'shiba' && activeId !== 'robin')
                        ? activeId
                        : undefined;

                      const duoResult = await resolveNavigation(() => duoSessionManager.startDuoSession(
                        objectId,
                        slotId,
                        leaderId
                      ));
                      // Le leader (Rôle A) doit être invité explicitement depuis le HoverMenu
                      // (startDuoOnSmartObject ne dispatche plus d'event vers lui)
                      if (duoResult) {
                        document.dispatchEvent(new CustomEvent('npc-invite-duo', {
                          detail: {
                            targetId: duoResult.targetA,
                            fromId: 'HoverMenu',
                            objectId,
                            slotId,
                            forceRole: 'roleA',
                            targetPos: duoResult.posA,
                            targetRotY: duoResult.rotA,
                          }
                        }));
                      }
                    } else {
                      const targetSlot = slotId || obj?.slots[0]?.slotId || 'default';
                      if (OccupancyManager.isSlotOccupied(objectId, targetSlot)) {
                        const occupant = OccupancyManager.getOccupant(objectId, targetSlot);
                        appLog('system', `⚠️ ${obj?.name ?? objectId} est déjà occupé${occupant ? ` (${occupant})` : ''}`, {
                          category: 'object',
                          action: 'slot_occupied',
                          object: { id: objectId, label: obj?.name, slotId },
                        });
                        hoverState.locked = false;
                        hoverState.touchActive = false;
                        hoverState.onUpdate?.();
                        return;
                      }

                      // Trouver le personnage le plus proche (en excluant les animaux et les PNJs masqués)
                      let closestCharId: string | null = null;
                      let minDistance = Infinity;

                      const store = useSceneStore.getState();
                      const laraCount = store.layers.laraCount;
                      const extraChars = store.layers.extraCharacters ?? false;
                      const activeCharacterId = store.activeCharacterId;
                      const activeExtraIds = store.activeExtraIds;
                      const activeMainIds = store.activeMainIds;

                      const candidateIds = Object.keys(cameraState.positions).filter(
                        (charId) =>
                          charId !== 'shiba' &&
                          charId !== 'robin' && (!isLaundryAction(objectId, slotId) || AUTONOMOUS_NPC_IDS.has(charId)) && OccupancyManager.canUseObject(objectId, charId) &&
                          (isCharacterVisibleInMode(charId, laraCount, activeCharacterId, extraChars, activeExtraIds, activeMainIds) ||
                            charId === activeCharacterId)
                      );

                      for (const charId of candidateIds) {
                        const pos = cameraState.positions[charId];
                        if (!pos) continue;
                        const dist = Math.hypot(pos.x - targetPos[0], pos.z - targetPos[2]);
                        if (dist < minDistance) {
                          minDistance = dist;
                          closestCharId = charId;
                        }
                      }

                      if (closestCharId) {
                        store.setActiveCharacterId(closestCharId);
                        setAssignment({ characterId: closestCharId, actionName: slot?.name ?? obj?.name ?? objectId });
                        appLog(closestCharId, `🤖 Ordre SmartObject: ${closestCharId} assigné à ${obj?.name ?? objectId} (${slot?.name ?? slotId})`, {
                          category: 'object',
                          action: 'smartobject_assign',
                          actors: [closestCharId],
                          object: { id: objectId, label: obj?.name, slotId },
                        });
                        document.dispatchEvent(
                          new CustomEvent('agent-force-smartobject', {
                            detail: {
                              targetId: closestCharId,
                              objectId,
                              slotId,
                            },
                          })
                        );
                      } else {
                        appLog('system', `⚠️ Aucun personnage actif trouvé pour interagir avec ${objectId}`, {
                          category: 'object',
                          action: 'no_actor_available',
                          object: { id: objectId, label: obj?.name, slotId },
                        });
                      }
                    }
                  } else {
                    useSceneStore.getState().triggerAction(action.id, undefined, 'user');
                  }
                  hoverState.locked      = false;
                  hoverState.touchActive = false;
                  hoverState.onUpdate?.();
                }}
              >
                {action.icon && <i className={`bi ${action.icon} me-1`} aria-hidden="true" />}
                {getActionLabel(action.id, getSceneActionValue(action.id))}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
