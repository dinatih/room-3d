import * as THREE from 'three';
import { Line } from '@react-three/drei';
import { useMemo, useState, useEffect } from 'react';
import { useSceneStore } from '../../store/useSceneStore';
import { getAllObjectDefinitions } from './definitionManager';

const CATEGORY_COLORS: Record<string, string> = {
  bed: '#ff4081',
  seating: '#00e5ff',
  hygiene: '#00e676',
  surface: '#ffab00',
  storage: '#ffd600',
  appliance: '#e040fb',
  outdoor: '#76ff03',
  decor: '#b388ff',
  door: '#ff5252',
  dance: '#ff007f'
};

/**
 * Crée un Sprite Three.js net et contrasté avec fond semi-transparent,
 * 100% visible à travers les murs grâce à depthTest: false et renderOrder élevé.
 */
function makeLabelSprite(
  title: string,
  lines: string[],
  titleColor: string,
  fontSizeWorld: number
): THREE.Sprite {
  const PX = 48;
  const paddingX = 24;
  const paddingY = 16;
  const lineHeight = PX * 1.25;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;

  ctx.font = `bold ${PX}px sans-serif`;
  let maxW = ctx.measureText(title).width;
  ctx.font = `normal ${Math.round(PX * 0.85)}px sans-serif`;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxW) maxW = w;
  }

  const canvasW = Math.ceil(maxW + paddingX * 2);
  const totalLines = 1 + lines.length;
  const canvasH = Math.ceil(totalLines * lineHeight + paddingY * 2);

  canvas.width = canvasW;
  canvas.height = canvasH;

  // Fond semi-opaque arrondi pour un contraste parfait
  ctx.fillStyle = 'rgba(10, 15, 20, 0.78)';
  const r = 12;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(canvasW - r, 0);
  ctx.quadraticCurveTo(canvasW, 0, canvasW, r);
  ctx.lineTo(canvasW, canvasH - r);
  ctx.quadraticCurveTo(canvasW, canvasH, canvasW - r, canvasH);
  ctx.lineTo(r, canvasH);
  ctx.quadraticCurveTo(0, canvasH, 0, canvasH - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();

  // Bordure
  ctx.strokeStyle = titleColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Titre
  ctx.font = `bold ${PX}px sans-serif`;
  ctx.fillStyle = titleColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(title, canvasW / 2, paddingY);

  // Lignes secondaires
  ctx.font = `500 ${Math.round(PX * 0.82)}px sans-serif`;
  ctx.fillStyle = '#ffffff';
  let curY = paddingY + lineHeight;
  for (const line of lines) {
    ctx.fillText(line, canvasW / 2, curY);
    curY += lineHeight;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(mat);
  sprite.raycast = () => {};
  const worldH = fontSizeWorld * totalLines * 1.5;
  const worldW = worldH * (canvasW / canvasH);
  sprite.scale.set(worldW, worldH, 1);
  sprite.renderOrder = 99999;
  return sprite;
}

import { useThree } from '@react-three/fiber';
import { ReservationHandler } from '../reservations/reservationHandler';
import { useLotDebugStore } from './lotDebugStore';
import { getAffordancePool } from '../interactions/affordancePools';
import { getSlotDuration } from '../interactions/slotInteractions';
import { resolveSlotAnimationInfo } from '../../animations/animationResolver';

function HoveredSlotSprite({ title, lines, color, scale, y }: {
  title: string; lines: string[]; color: string; scale: number; y: number;
}) {
  const linesKey = lines.join('\n');
  const sprite = useMemo(() => makeLabelSprite(title, lines, color, scale), [title, linesKey, color, scale]);
  useEffect(() => () => {
    sprite.material.map?.dispose();
    sprite.material.dispose();
  }, [sprite]);
  return <primitive object={sprite} position={[0, y, 0]} />;
}

export function LotZonesHelper() {
  const visible = useSceneStore(s => s.layers.aiZones);
  if (!visible) return null;
  return <AiZonesHelperContent />;
}

function AiZonesHelperContent() {
  const cameraMode = useSceneStore(s => s.cameraMode);
  const { raycaster } = useThree();
  const [toggleVersion, setToggleVersion] = useState(0);

  useEffect(() => {
    raycaster.layers.enableAll();
  }, [raycaster]);
  const [hoveredSlotKey, setHoveredSlotKey] = useState<string | null>(null);
  const selectedSlot = useLotDebugStore(s => s.selectedSlot);
  const setSelectedSlot = useLotDebugStore(s => s.setSelectedSlot);

  useEffect(() => {
    const handler = () => setToggleVersion(v => v + 1);
    document.addEventListener('furniture-toggle', handler);
    document.addEventListener('agent-force-smartobject', handler);
    document.addEventListener('npc-invite-multi-actor', handler);
    const interval = setInterval(handler, 1200);
    return () => {
      document.removeEventListener('furniture-toggle', handler);
      document.removeEventListener('agent-force-smartobject', handler);
      document.removeEventListener('npc-invite-multi-actor', handler);
      clearInterval(interval);
    };
  }, []);

  // Liste résolue des SmartObjects non encore migrés vers un rig d'os Sims 4
  const resolvedSmartObjects = useMemo(
    () => getAllObjectDefinitions().filter(obj => !obj.usesSims4Rig),
    [toggleVersion],
  );

  useEffect(() => {
    if (hoveredSlotKey && !resolvedSmartObjects.some(obj => obj.slots.some(slot => `${obj.id}:::${slot.slotId}` === hoveredSlotKey))) {
      setHoveredSlotKey(null);
      document.body.style.cursor = '';
    }
  }, [resolvedSmartObjects, hoveredSlotKey]);

  // Génération mémoïsée des sprites de labels


  // Géométrie mémoïsée du triangle d'orientation 2D (arêtes droites nettes, base plate)
  const arrowGeo = useMemo(() => {
    const shape = new THREE.Shape();
    // Triangle isocèle 2D : pointe en bas (Y = -5.5) pour pointer vers Z+ dans le repère 3D lors du rotX = -PI/2
    shape.moveTo(0, -5.5);
    shape.lineTo(3.2, 3.0);
    shape.lineTo(-3.2, 3.0);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, []);
  useEffect(() => () => arrowGeo.dispose(), [arrowGeo]);

  const isTopView = cameraMode === 'top';
  const baseHeight = isTopView ? 280 : 1.2;

  return (
    <group renderOrder={99999}>
      {/* ── Smart Objects et leurs Slots d'affordance (cercles 10cm au sol, détails au survol) ── */}
      {resolvedSmartObjects.map(obj => {
        const approaches = [...new Map(obj.slots
          .filter(slot => slot.approachOffset && (!hoveredSlotKey || hoveredSlotKey === `${obj.id}:::${slot.slotId}`))
          .map(slot => [slot.approachOffset!.join(','), slot.approachOffset!] as const)).values()];
        return (
          <group key={`smart-${obj.id}`}>
            {approaches.map(point => (
              <group key={`approach-${point.join(',')}`} position={[point[0], baseHeight + 0.4, point[2]]} renderOrder={99999}>
                <mesh rotation={[-Math.PI / 2, 0, Math.PI / 4]} raycast={() => {}}>
                  <ringGeometry args={[6, 9, 4]} />
                  <meshBasicMaterial color="#ffab00" transparent depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
                </mesh>
              </group>
            ))}

            {/* Cibles au sol + flèches d'orientation pour chaque slot */}
            {obj.slots.map(slot => {
              const slotKey = `${obj.id}:::${slot.slotId}`;
              const isHovered = hoveredSlotKey === slotKey;
              const isSelected = selectedSlot?.objectId === obj.id && selectedSlot?.slotId === slot.slotId;
              const isOccupied = ReservationHandler.isSlotOccupied(obj.id, slot.slotId);
              const occupant = ReservationHandler.getOccupant(obj.id, slot.slotId);

              // Si un slot est survolé et que ce n'est pas celui-ci, le cacher
              if (hoveredSlotKey && !isHovered) {
                return null;
              }

              const pos = slot.offset ?? [0, 0, 0];
              const slotColor = isOccupied ? '#ef4444' : isSelected ? '#38bdf8' : '#00e5ff';

              // Construction des données du sprite de détails complets pour le slot survolé
              let detailProps: { title: string; lines: string[]; color: string; scale: number } | null = null;
              if (isHovered) {
                const animMeta = resolveSlotAnimationInfo(slot, obj.id);
                const duration = getSlotDuration(obj.id, slot.slotId) ?? animMeta.duration;
                const durationStr = duration !== undefined ? ` (${duration.toFixed(1)}s)` : '';
                const lines: string[] = [
                  `✨ Meuble : ${obj.name} [${obj.id}]`,
                  `🎯 Slot : ${slot.name} [${slot.slotId}]`,
                  `Statut : ${isOccupied ? `Occupé (${occupant ?? 'PNJ'})` : 'Disponible'}`,
                  `ID Canonique : ${animMeta.canonicalId}${durationStr}`,
                ];

                lines.push(`Clip GLB : ${animMeta.clipName}`);

                if (slot.relative !== undefined) {
                  lines.push(`Relative : ${slot.relative ? 'true' : 'false'}`);
                }
                if (slot.approachOffset) {
                  lines.push(`Approach : [${slot.approachOffset.map(n => Math.round(n * 10) / 10).join(', ')}]`);
                }

                const degRot = Math.round((((slot.rotY ?? obj.rotationY ?? 0) * 180) / Math.PI) % 360);
                lines.push(`RotY : ${(slot.rotY ?? obj.rotationY ?? 0).toFixed(2)} rad (${degRot}°)`);

                if (animMeta.variants && animMeta.variants.length > 0) {
                  const varStr = animMeta.variants
                    .slice(0, 4)
                    .map(v => `${v.canonicalId}${v.duration !== undefined ? ` (${v.duration.toFixed(1)}s)` : ''}`)
                    .join(', ');
                  lines.push(`Variantes : ${varStr}`);
                }
                const affordancePool = getAffordancePool(obj.id, slot.slotId);
                if (affordancePool?.repeatCount !== undefined) {
                  lines.push(`Répétitions : ${affordancePool.repeatCount}${affordancePool.repeatVariation ? ' (variation)' : ''}`);
                }

                if (obj.slots.length > 1) {
                  const otherSlots = obj.slots
                    .filter(s => s.slotId !== slot.slotId)
                    .map(s => {
                      const occ = ReservationHandler.isSlotOccupied(obj.id, s.slotId);
                      return `${s.name} [${occ ? 'Occupé' : 'Libre'}]`;
                    });
                  lines.push(`Autres slots : ${otherSlots.join(' | ')}`);
                }

                lines.push('👉 Cliquer pour ordonner à un PNJ');

                detailProps = {
                  title: `✨ ${obj.name} — ${slot.name} (${isOccupied ? '❌ Occupé' : '✅ Dispo'})`,
                  lines,
                  color: CATEGORY_COLORS[obj.category] || (isOccupied ? '#f87171' : '#00ffcc'),
                  scale: isTopView ? 5.5 : 4.5,
                };
              }

              return (
                <group
                  key={`slot-${obj.id}-${slot.slotId}`}
                  renderOrder={99999}
                  position={[pos[0], baseHeight, pos[2]]}
                  userData={{
                    pieMenu: {
                      label: `${obj.name} (${slot.name})`,
                      actions: [`smart-object:::${obj.id}:::${slot.slotId}`],
                    },
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedSlot({ objectId: obj.id, slotId: slot.slotId });
                  }}
                  onPointerOver={(e) => {
                    e.stopPropagation();
                    setHoveredSlotKey(slotKey);
                    document.body.style.cursor = 'pointer';
                  }}
                  onPointerOut={(e) => {
                    e.stopPropagation();
                    setHoveredSlotKey(current => (current === slotKey ? null : current));
                    document.body.style.cursor = '';
                  }}
                >
                  {slot.approachOffset && (
                    <Line
                      points={[[slot.approachOffset[0] - pos[0], 0.4, slot.approachOffset[2] - pos[2]], [0, 0.4, 0]]}
                      color="#ffab00" dashed dashSize={4} gapSize={3}
                      transparent depthTest={false} depthWrite={false} raycast={() => {}}
                    />
                  )}
                  {/* Volume de collision 3D invisible (facilite grandement le clic en perspective) */}
                  <mesh position={[0, 15, 0]}>
                    <cylinderGeometry args={[18, 18, 30, 16]} />
                    <meshBasicMaterial
                      transparent
                      opacity={0.0001}
                      depthWrite={false}
                      depthTest={false}
                    />
                  </mesh>

                  {/* Marqueur 3D au sol : 10cm comme avant (13cm si survolé ou sélectionné) */}
                  <mesh rotation={[-Math.PI / 2, 0, 0]}>
                    <circleGeometry args={[isHovered || isSelected ? 13 : 10, 32]} />
                    <meshBasicMaterial
                      color={isHovered ? '#ffffff' : slotColor}
                      opacity={isHovered || isSelected ? 0.85 : 0.4}
                      transparent
                      depthTest={false}
                      depthWrite={false}
                    />
                  </mesh>

                  {/* Anneau extérieur */}
                  <mesh rotation={[-Math.PI / 2, 0, 0]}>
                    <ringGeometry args={[isHovered || isSelected ? 11 : 8, isHovered || isSelected ? 13 : 10, 32]} />
                    <meshBasicMaterial
                      color={isHovered ? '#00ffcc' : isSelected ? '#ffffff' : slotColor}
                      transparent
                      depthTest={false}
                      depthWrite={false}
                    />
                  </mesh>

                  {/* Flèche d'orientation triangulaire 2D plate */}
                  <mesh
                    geometry={arrowGeo}
                    rotation={[-Math.PI / 2, 0, slot.rotY ?? obj.rotationY ?? 0]}
                    position={[0, 0.2, 0]}
                    scale={isHovered || isSelected ? [1.3, 1.3, 1.3] : [1, 1, 1]}
                  >
                    <meshBasicMaterial
                      color={isHovered ? '#00ffcc' : isSelected ? '#38bdf8' : '#ffffff'}
                      transparent
                      depthTest={false}
                      depthWrite={false}
                      side={THREE.DoubleSide}
                    />
                  </mesh>

                  {/* Sprite de détails affiché au-dessus du slot survolé */}
                  {detailProps && (
                    <HoveredSlotSprite {...detailProps} y={isTopView ? 20 : 35} />
                  )}
                </group>
              );
            })}
          </group>
        );
      })}
    </group>
  );
}




