/**
 * lotManifest.ts — Socle déclaratif "Sims 4 way" pour les manifests de placement de lot.
 * Un manifeste décrit chaque objet avec une seule source de vérité de transform,
 * et résout automatiquement son pieMenu depuis objectActions + SIMS4_RIG_OBJECTS.
 */
import { getObjectActionIds } from '../objectActions';
import { getDefinedObject } from '../sims4/objects/definitionManager';
import type { FootprintKind } from '../sims4/routing/obstacles';
import type { Polygon } from '../sims4/routing/geometry';

/** Descripteur déclaratif Sims 4 (FTPT) porté directement par l'entrée de lot. */
export interface LotRoutingSpec {
  kind?: FootprintKind;
  footprint?: Polygon;
  hull?: boolean;
  maxY?: number;
  solidOnly?: boolean;
}

export interface LotBirdSupport {
  id: string;
  kind: 'furniture' | 'lid' | 'feeder' | 'plant';
}

export interface LotPlacementEntry {
  id: string;
  itemName: string;
  /** Position visuelle de rendu dans la scène (cm). */
  position: [number, number, number];
  /** Position logique pour la simulation Sims 4 si différente en Y (ex: WC posé sur socle Y=1). */
  simY?: number;
  rotationY?: number;
  /** Libellé du menu contextuel (pieMenu). */
  pieMenuLabel?: string;
  /** ID dans objectActions.ts pour les toggles / actions d'état de l'objet. */
  actionObjectId?: string;
  /** ID dans SIMS4_RIG_OBJECTS / OBJECT_DEFINITIONS pour dériver les interactions smart-object. */
  smartObjectId?: string;
  /** Empreinte de routage Sims 4 (FTPT), dérivée ici plutôt que codée dans le JSX. */
  routing?: LotRoutingSpec;
  /** Marqueurs scène transmis au `<group>` (sans dépendance React/Three). */
  skipMerge?: boolean;
  sceneItemRoot?: boolean;
  birdSupport?: LotBirdSupport;
}

export function resolveLotTransform(entry: Pick<LotPlacementEntry, 'position' | 'simY' | 'rotationY'>) {
  return {
    position: [entry.position[0], entry.simY ?? entry.position[1], entry.position[2]] as [number, number, number],
    rotationY: entry.rotationY ?? 0,
  };
}

export function resolveLotRouting(entry: Pick<LotPlacementEntry, 'routing'>): LotRoutingSpec {
  return entry.routing ?? {};
}

export function resolveLotPieMenu(entry: LotPlacementEntry) {
  if (!entry.pieMenuLabel) return undefined;
  const objectActions = entry.actionObjectId ? getObjectActionIds(entry.actionObjectId) : [];
  const rigSlots = entry.smartObjectId ? (getDefinedObject(entry.smartObjectId)?.slots ?? []) : [];
  const smartActions = rigSlots.map(slot => `smart-object:::${entry.smartObjectId}:::${slot.slotId}`);
  return { label: entry.pieMenuLabel, actions: [...objectActions, ...smartActions] };
}

export function resolveLotUserData(entry: LotPlacementEntry) {
  const userData: Record<string, unknown> = {
    itemName: entry.itemName,
  };
  if (entry.sceneItemRoot ?? true) userData.sceneItemRoot = true;
  if (entry.skipMerge) userData.skipMerge = true;
  if (entry.birdSupport) userData.birdSupport = entry.birdSupport;
  const pieMenu = resolveLotPieMenu(entry);
  if (pieMenu) userData.pieMenu = pieMenu;
  return userData;
}
