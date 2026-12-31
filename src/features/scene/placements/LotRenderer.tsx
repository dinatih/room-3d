/**
 * LotRenderer.tsx — Instantiateur générique Sims 4 way pour les entrées de lot.
 * Unifie <group position rotation userData> et <RoutingObstacle {...resolveLotRouting(entry)}>
 * à partir des manifestes purs TS (*Lot.ts).
 */
import type { ReactNode } from 'react';
import { RoutingObstacle } from '../sims4/routing/RoutingObstacle';
import { resolveLotRouting, resolveLotUserData, type LotPlacementEntry } from './lotManifest';

export interface LotObjectProps {
  entry: LotPlacementEntry;
  /** Rotation complète [x, y, z] si différente de [0, entry.rotationY, 0]. */
  rotation?: [number, number, number];
  /** Enregistre automatiquement un RoutingObstacle (défaut : true). */
  obstacle?: boolean;
  /** Surcharge de l'owner de navigation (ex: meuble composé). */
  owner?: string;
  /** Support des meubles composés (ex: Kallax SE). */
  compound?: boolean;
  /** Clé de remesure si le modèle change de hauteur dynamiquement. */
  geometryKey?: string | number;
  /** Contenu principal enveloppé dans RoutingObstacle. */
  children: ReactNode;
  /** Enfants attachés au repère local de l'objet hors de sa bounding box (ex: rouleau WC sur réservoir). */
  attachments?: ReactNode;
}

export function LotObject({
  entry,
  rotation,
  obstacle = true,
  owner,
  compound,
  geometryKey,
  children,
  attachments,
}: LotObjectProps) {
  const groupRotation: [number, number, number] = rotation ?? [0, entry.rotationY ?? 0, 0];
  return (
    <group position={entry.position} rotation={groupRotation} userData={resolveLotUserData(entry)}>
      {obstacle ? (
        <RoutingObstacle
          id={entry.id}
          owner={owner}
          compound={compound}
          geometryKey={geometryKey}
          {...resolveLotRouting(entry)}
        >
          {children}
        </RoutingObstacle>
      ) : (
        children
      )}
      {attachments}
    </group>
  );
}
