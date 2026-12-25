/**
 * CuisineGroup.tsx — plan de travail, évier, plaques, frigo, meuble bas, meuble haut + 3 Drona.
 *
 * Coordonnées locales : Y=0 = sol, centré en XZ (X ∈ [-50, +50], Z ∈ [-30, +30]),
 * façade (portes, évier, plaques) orientée vers +Z, fond / meuble haut en Z=-30.
 * Placement monde : wrapper group dans KitchenPlacements.tsx
 *   → position=[KITCHEN_WEST_WALL + 50, 0, ROOM_D + 30], rotation-y=Math.PI
 * Utilisé aussi dans l'inventaire via registry.ts.
 */
import { useRef, useLayoutEffect } from 'react';
import * as THREE from 'three';
import {
  Counter,
  Valbildad20467592,
  Lillhavet80461276,
  Snitta00287295,
  Fornuft40428482,
  Fornuft10428488,
  Fornuft90428489,
  Fornuft80428475,
  RedPlate,
} from './staticGlbCatalog';
import { Boholmen99157501 } from './Boholmen99157501';
import { Utdrag10389142 } from './Utdrag10389142';
import { Metod50205532 }  from './Metod50205532';
import { KitchenCabinet } from './KitchenCabinet';
import { Fridge, FRIDGE_LOCAL_POSITION } from './Fridge';
import { DroneCell, DF } from './Drona';
import type { SceneModelProps } from '@shared/types';
import { FURNITURE_ANCHORS } from '../sims4/postures/simsFurnitureContacts';

// ── Constantes ────────────────────────────────────────────────────────────────
// Wrapper world pos: (KITCHEN_WEST_WALL=30, 0, ROOM_D=400)
// KIT_W = KITCHEN_EAST_WALL - KITCHEN_WEST_WALL = 100, KIT_D = KITCHEN_DEPTH = 60

const KIT_W       = 100;
const KIT_D       = 60;
const COUNTER_H   = 90;
const COUNTER_SLAB = 3;
const CABINET_W   = 40;
const FRIDGE_W    = 60;

// ── Drona (3 boîtes sur le meuble haut) ──────────────────────────────────────
// Décalage de 0,5 cm vers le nord (-Z) pour dégager la gaine de hotte.

const gap = (KIT_W - 3 * DF) / 4; // 0.25 cm
const DRONA_POSITIONS = [0, 1, 2].map(i => new THREE.Vector3(
  gap + DF / 2 + i * (DF + gap), 194 + DF / 2, (KIT_D - 38 / 2 - 0.5) - 12 - 0.5,
));

/** Drona layer seul — pour placement dans un layer séparé (furniture). */
export function CuisineDrona() {
  return (
    <>
      {DRONA_POSITIONS.map((position, i) => (
        <group key={i} position={position} userData={{ sceneItemRoot: true }}>
          <DroneCell />
        </group>
      ))}
    </>
  );
}

export function CuisineLillhavet() {
  return (
    <group position={[18, 155, 34]} rotation={[0, -Math.PI / 4 - Math.PI / 8, 0]}>
      <Lillhavet80461276 />
      {[0, 1, 2, 3].map(i => (
        <group key={i} position={[2.16 + i * 2.5, 15.87, 0]} rotation={[0, Math.PI, Math.PI / 2 + Math.PI / 12]}>
          <RedPlate />
        </group>
      ))}
      <group position={[-15.5, 0, 0]} rotation={[0, Math.PI, 0]}>
        <group position={[0.2, 11.86, -3.73]} rotation={[0.969, 0, 0]}><Snitta00287295 /></group>
        <group position={[-0.2, 12.2, -3.71]} rotation={[1.025, 0, 0]}><Snitta00287295 /></group>
        <group position={[0, 11.39, -2.8]} rotation={[1.079, 0, 0]}><Fornuft40428482 /></group>
        <group position={[0, 11.22, -3.09]} rotation={[1.1, 0, 0]}><Fornuft90428489 /></group>
        <group position={[0.1, 9.53, -1.7]} rotation={[1.189, 0, 0]}><Fornuft80428475 /></group>
        <group position={[0, 11.39, 2.8]} rotation={[2.063, 0, 0]}><Fornuft40428482 /></group>
        <group position={[0.2, 11.66, 3.34]} rotation={[2.129, 0, 0]}><Fornuft10428488 /></group>
        <group position={[-0.2, 11.48, 3.31]} rotation={[2.161, 0, 0]}><Fornuft10428488 /></group>
        <group position={[0, 11.22, 3.09]} rotation={[2.042, 0, 0]}><Fornuft90428489 /></group>
        <group position={[-0.1, 9.53, 1.7]} rotation={[1.953, 0, 0]}><Fornuft80428475 /></group>
      </group>
    </group>
  );
}

export function CuisineGroup({ onSize, noDrona, isPreview }: SceneModelProps & { noDrona?: boolean; isPreview?: boolean }) {
  const ref = useRef<THREE.Group>(null!);

  useLayoutEffect(() => {
    ref.current.updateMatrixWorld(true);
    onSize?.(new THREE.Box3().setFromObject(ref.current).getSize(new THREE.Vector3()));
  }, [onSize]);

  // Local positions (wrapper at (KITCHEN_WEST_WALL=30, 0, ROOM_D=400)):
  //   Counter      : (KIT_W/2, COUNTER_H, KIT_D/2)           = (50, 90, 30)
  //   Sink         : (CABINET_W/2, COUNTER_H+SLAB, KIT_D/2)  = (20, 93, 30)
  //   Stove        : (CABINET_W+FRIDGE_W/2, …, KIT_D/2)      = (70, 93, 30)
  //   KitchenCab   : (CABINET_W/2, 45, KIT_D/2)              = (20, 45, 30)
  //   Fridge       : (CABINET_W+FRIDGE_W/2, 45, KIT_D/2)     = (70, 45, 30)

  return (
    <group ref={ref}>
      <group rotation-y={Math.PI}>
        <group position={[-KIT_W / 2, 0, -KIT_D / 2]}>
      {/* Plan de travail */}
      <group userData={{ sceneItemRoot: true, hoverAction: isPreview ? undefined : { label: 'Plan de travail', actionId: 'sims-reservations:::cuisine-group:::clean-counter' } }}>
        <group position={[KIT_W / 2, COUNTER_H, KIT_D / 2]}>
          <Counter />
          {!isPreview && <group name={FURNITURE_ANCHORS.counter} position-y={COUNTER_SLAB} />}
        </group>
      </group>

      {/* Évier — bord arrière à 10.5 cm du fond de niche (Z=60) */}
      <group userData={{ sceneItemRoot: true, hoverAction: isPreview ? undefined : { label: 'Évier de cuisine', actions: ['sims-reservations:::cuisine-group:::clean-sink', 'sims-reservations:::cuisine-group:::wash-dishes'] } }}>
        <group position={[CABINET_W / 2, COUNTER_H + COUNTER_SLAB - 15, 26]} rotation-y={Math.PI}>
          <Boholmen99157501 isPreview={isPreview} />
        </group>
      </group>

      {/* Plaques */}
      <group userData={{ sceneItemRoot: true, hoverAction: { label: 'Plaques de cuisine', actions: ['smart-object:::cuisine-group:::cook-stove'] } }}>
        <group position={[CABINET_W + FRIDGE_W / 2, COUNTER_H + COUNTER_SLAB - 4.5, KIT_D / 2]} rotation={[0, -Math.PI, 0]}>
          <Valbildad20467592 />
        </group>
      </group>

      {/* Meuble sous évier */}
      <group userData={{ sceneItemRoot: true }}>
        <group position={[CABINET_W / 2, 10, KIT_D / 2]} rotation-y={Math.PI}>
          <KitchenCabinet isPreview={isPreview} />
        </group>
      </group>

      {/* Réfrigérateur */}
      <group userData={{ sceneItemRoot: true }}>
        <group position={FRIDGE_LOCAL_POSITION}>
          <Fridge />
        </group>
      </group>

      {/* Meuble haut METOD 40×37×100 couché */}
      <group userData={{ sceneItemRoot: true }}>
        <group position={[KIT_W / 2 + 100 / 2, COUNTER_H + COUNTER_SLAB + 60 + 40 / 2, KIT_D - 37 / 2]} rotation={[0, 0, Math.PI / 2]}>
          <Metod50205532 />
        </group>
      </group>

      {/* Hotte aspirante UTDRAG intégrée dans le meuble haut au-dessus des plaques */}
      <group userData={{ sceneItemRoot: true }}>
        <group position={[CABINET_W + FRIDGE_W / 2, 148.5, 32]} rotation-y={Math.PI}>
          <Utdrag10389142 />
        </group>
      </group>

      {/* 3 boîtes Drona sur le meuble haut */}
      {!noDrona && <CuisineDrona />}
        </group>
      </group>
    </group>
  );
}
