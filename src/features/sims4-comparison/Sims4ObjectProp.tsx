import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { resolveTargetBoneName, resolveTargetFingerBoneName } from '../scene/retargeting/boneResolver';
import { palmFrame } from '../scene/retargeting/fingerRestFrames';
import { heldSeatedDrink, seatedDrinkForClip } from '../scene/sims4/postures/seatedDrinks';
import { Sims4BonfireFx, isSims4FireObjectKey } from './Sims4BonfireFx';
import {
  getSims4CacheObjectUrl,
  getSims4ObjectAnimUrl,
  isSims4SprayBottle,
  resolveSims4PropBone,
  resolveSims4PropEvent,
  resolveSims4PropVisible,
  type Sims4BowlPlacement,
  type Sims4PropAttachBone,
  type Sims4PropAttachment,
  type Sims4RigAnchor,
} from './sims4Types';

type PropAttachMode = 'world' | 'attached' | 'follow_root';

const PROP_MODES: Record<string, PropAttachMode> = {
  guitar: 'attached',
  violin: 'attached',
  archery: 'attached',
  bicycle: 'follow_root',
  book: 'attached',
  bookthin: 'attached',
  homework: 'attached',
  magazine: 'attached',
  gift: 'attached',
  laundrybag: 'attached',
  sketchpad: 'attached',
  tablet: 'attached',
  pizzabox: 'attached',
  bowl: 'attached',
  mixingbowl: 'attached',
  plate: 'attached',
  dirtydish: 'attached',
  dirtydishes: 'attached',
  phone: 'attached',
  cellphone: 'attached',
  toothbrush: 'attached',
  razor: 'attached',
  drinkstemmed: 'attached',
  drinktumbler: 'attached',
  drinksippycup: 'attached',
  drinkbottle: 'attached',
  energydrink: 'attached',
  drinkcup: 'attached',
  drinkcuptea: 'attached',
  drinkcupteahandle: 'attached',
  drinktumlbershort: 'attached',
  bottle: 'attached',
  potion: 'attached',
  potions: 'attached',
  babybottle: 'attached',
  handfan: 'attached',
  shaker: 'attached',
  egg: 'attached',
  jar: 'attached',
  voodoodoll: 'attached',
  futurecube: 'attached',
  clayblob: 'attached',
  broom: 'attached',
  mop: 'attached',
  bottlelotion: 'attached',
  bottlemassage: 'attached',
  bottlespray: 'attached',
  cologne: 'attached',
  fork: 'attached',
  pillowx: 'attached',
  pillowy: 'attached',
  plunger: 'attached',
  remote: 'attached',
  remotetv: 'attached',
  saladtossfork: 'attached',
  saladtossspoon: 'attached',
  spicebottle: 'attached',
  sponge: 'attached',
  spraybottle: 'attached',
  toolspoon: 'attached',
  vacuumhand: 'attached',
  vacuumstanding: 'attached',
  scythe: 'attached',
  soccerball: 'attached',
};

function createFallbackSoccerBallGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'fallback_soccerball';
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#18181b';
    const cols = 8;
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if ((r + c) % 2 === 0) {
          ctx.beginPath();
          ctx.arc((c + 0.5) * (canvas.width / cols), (r + 0.5) * (canvas.height / rows), 11, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geom = new THREE.SphereGeometry(0.11, 24, 16);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.05 });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(0, 0.11, 0.36);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

const LEFT_DEFAULT_CATEGORIES = new Set(['guitar', 'violin', 'archery', 'dirtydishes']);

interface HandLandmarkBones {
  hand: THREE.Object3D | null;
  thumb: THREE.Object3D | null;
  index1: THREE.Object3D | null;
  middle1: THREE.Object3D | null;
  pinky1: THREE.Object3D | null;
}

interface ResolvedRigBones {
  root: THREE.Object3D;
  head: THREE.Object3D | null;
  spineUpper: THREE.Object3D | null;
  lArm: THREE.Object3D | null;
  rArm: THREE.Object3D | null;
  pelvis: THREE.Object3D | null;
  rStigmata: THREE.Object3D | null;
  lStigmata: THREE.Object3D | null;
  rProp: THREE.Object3D | null;
  lProp: THREE.Object3D | null;
  R: HandLandmarkBones;
  L: HandLandmarkBones;
}

function findBone(root: THREE.Object3D, baseName: string, exactName?: string): THREE.Object3D | null {
  if (exactName) {
    const exact = root.getObjectByName(exactName);
    if (exact) return exact;
  }
  const resolved = resolveTargetBoneName(root, baseName);
  return resolved ? root.getObjectByName(resolved) ?? null : null;
}

function findFingerBone(root: THREE.Object3D, side: 'Left' | 'Right', type: string, exactName: string): THREE.Object3D | null {
  const exact = root.getObjectByName(exactName);
  if (exact) return exact;
  const resolved = resolveTargetFingerBoneName(root, side, type, '1');
  return resolved ? root.getObjectByName(resolved) ?? null : null;
}

function resolveCharacterBones(sceneRoot: THREE.Object3D, targetActorIndex: number, actorRig?: THREE.Object3D): ResolvedRigBones | null {
  let matched = 0;
  for (const child of actorRig ? [actorRig] : sceneRoot.children) {
    const lHand = findBone(child, 'LeftHand', 'b__L_Hand__');
    const rHand = findBone(child, 'RightHand', 'b__R_Hand__');
    const pelvis = findBone(child, 'Hips', 'b__ROOT_bind__');
    if (lHand || rHand || pelvis) {
      if (matched < targetActorIndex) {
        matched += 1;
        continue;
      }
      return {
        root: child,
        head: findBone(child, 'Head', 'b__Head__'),
        spineUpper: findBone(child, 'Spine2', 'b__Spine2__') ?? findBone(child, 'Spine1', 'b__Spine1__'),
        lArm: findBone(child, 'LeftArm', 'b__L_UpperArm__'),
        rArm: findBone(child, 'RightArm', 'b__R_UpperArm__'),
        pelvis,
        rStigmata: child.getObjectByName('b__R_Stigmata') ?? null,
        lStigmata: child.getObjectByName('b__L_Stigmata') ?? null,
        rProp: child.getObjectByName('b__R_Prop__') ?? null,
        lProp: child.getObjectByName('b__L_Prop__') ?? null,
        R: {
          hand: rHand,
          thumb: findFingerBone(child, 'Right', 'thumb', 'b__R_Thumb1__'),
          index1: findFingerBone(child, 'Right', 'index', 'b__R_Index0__'),
          middle1: findFingerBone(child, 'Right', 'middle', 'b__R_Mid0__'),
          pinky1: findFingerBone(child, 'Right', 'pinky', 'b__R_Pinky0__'),
        },
        L: {
          hand: lHand,
          thumb: findFingerBone(child, 'Left', 'thumb', 'b__L_Thumb1__'),
          index1: findFingerBone(child, 'Left', 'index', 'b__L_Index0__'),
          middle1: findFingerBone(child, 'Left', 'middle', 'b__L_Mid0__'),
          pinky1: findFingerBone(child, 'Left', 'pinky', 'b__L_Pinky0__'),
        },
      };
    }
  }
  return null;
}

function resolveTargetAttachment(
  objectKey: string | null,
  propAttachment: Sims4PropAttachment | null | undefined,
  time: number,
  fallbackActorIndex: number,
  actorIndexByRole?: Record<string, number>,
): { bone: Sims4PropAttachBone; actorIndex: number } | null {
  const key = objectKey?.toLowerCase() ?? '';
  const allEvents = propAttachment?.events ?? [];
  const activeEvent = resolveSims4PropEvent(key, propAttachment, time);
  const parentRole = activeEvent?.parent?.toLowerCase();
  if (key === 'gift' && parentRole && actorIndexByRole && !(parentRole in actorIndexByRole)) return null;
  const actorIndex = parentRole && actorIndexByRole && parentRole in actorIndexByRole
    ? actorIndexByRole[parentRole]
    : fallbackActorIndex;
  const bone = resolveSims4PropBone(key, propAttachment, time)
    ?? allEvents.reduce((acc, event) => event.time <= time ? event.bone : acc, allEvents[0]?.bone)
    ?? propAttachment?.bone
    ?? (LEFT_DEFAULT_CATEGORIES.has(key) ? 'b__L_Stigmata' : 'b__R_Stigmata');
  return { bone, actorIndex };
}

// Reusable math temporaries (zero per-frame allocations in primary auRig path)
const _pHead = new THREE.Vector3();
const _pLArm = new THREE.Vector3();
const _pRArm = new THREE.Vector3();
const _pPelvis = new THREE.Vector3();
const _torsoRight = new THREE.Vector3();
const _torsoUp = new THREE.Vector3();
const _torsoFwd = new THREE.Vector3();
const _pRoot = new THREE.Vector3();
const _pHand = new THREE.Vector3();
const _pThumb = new THREE.Vector3();
const _pIdx = new THREE.Vector3();
const _pMid = new THREE.Vector3();
const _pPnk = new THREE.Vector3();
const _posLocal = new THREE.Vector3();
const _rotLocal = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _matInv = new THREE.Matrix4();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _localX = new THREE.Vector3(1, 0, 0);
// Map prop right, up and forward to palm normal, across and wrist-to-fingers.
const palmToVacuumFrame = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)),
);

function hasAttachmentEventForObject(
  objectKey: string | null,
  propAttachment: Sims4PropAttachment | null | undefined,
): boolean {
  if (!objectKey || !propAttachment) return false;
  const key = objectKey.toLowerCase();
  return Boolean(propAttachment.events?.some(ev => ev.child.toLowerCase() === key) || propAttachment.inheritedBones?.[key]);
}

export function resolveSims4PropAttachMode(
  objectKey: string | null,
  propAttachment?: Sims4PropAttachment | null,
): PropAttachMode {
  if (!objectKey) return 'world';
  const key = objectKey.toLowerCase();
  // Prefer the clip's own native parent-event data over static category hints.
  if (hasAttachmentEventForObject(key, propAttachment)) return 'attached';
  return PROP_MODES[key] ?? 'world';
}

export function isSims4WorldObject(
  objectKey: string | null,
  propAttachment?: Sims4PropAttachment | null,
): boolean {
  return resolveSims4PropAttachMode(objectKey, propAttachment) === 'world';
}

export function isSims4AttachedObject(
  objectKey: string | null,
  propAttachment?: Sims4PropAttachment | null,
): boolean {
  return resolveSims4PropAttachMode(objectKey, propAttachment) === 'attached';
}

function previewTime(playback: PreviewPlayback, duration: number) {
  if (playback.sceneDuration !== undefined || playback.loop === false || playback.time === duration) {
    return Math.min(playback.time, duration);
  }
  return playback.time % duration;
}

interface SoccerBallClipData {
  duration: number;
  pelvisRelative: boolean;
  positions: Array<[number, [number, number, number]]>;
}

let soccerBallClipsPromise: Promise<Record<string, SoccerBallClipData>> | null = null;
function loadSoccerBallClips(): Promise<Record<string, SoccerBallClipData>> {
  if (!soccerBallClipsPromise) {
    soccerBallClipsPromise = fetch('/animations/sims4/soccerball_clips.json')
      .then(r => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return soccerBallClipsPromise;
}

function resolveSoccerBallClip(
  clips: Record<string, SoccerBallClipData>,
  simClipName?: string
): SoccerBallClipData | null {
  if (!simClipName) return null;
  if (clips[simClipName]) return clips[simClipName];
  // e.g. a2a_soccerBall_y2x_loop_05_watch_x -> a2a_soccerBall_y2x_loop_05_y
  const watchMatch = simClipName.match(/^(.*)_watch_([xy])$/);
  if (watchMatch) {
    const juggler = watchMatch[2] === 'x' ? 'y' : 'x';
    const candidate = `${watchMatch[1]}_${juggler}`;
    if (clips[candidate]) return clips[candidate];
  }
  const stripped = simClipName.replace(/_[xy]$/, '');
  return clips[stripped] ?? null;
}

function sampleSoccerBallPos(clip: SoccerBallClipData, t: number): [number, number, number] {
  const pts = clip.positions;
  if (pts.length === 0) return [0, 0.11, 0.36];
  if (pts.length === 1 || t <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (t >= last[0]) return last[1];
  for (let i = 1; i < pts.length; i++) {
    const [t1, p1] = pts[i];
    if (t <= t1) {
      const [t0, p0] = pts[i - 1];
      const u = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
      return [
        p0[0] + (p1[0] - p0[0]) * u,
        p0[1] + (p1[1] - p0[1]) * u,
        p0[2] + (p1[2] - p0[2]) * u,
      ];
    }
  }
  return last[1];
}

export interface Sims4ObjectPropProps {
  actorRig?: THREE.Object3D;
  objectKey: string | null;
  objectUrl?: string;
  objectClip?: string | null;
  animUrl?: string;
  simClipName?: string;
  targetActorIndex?: number;
  actorIndexByRole?: Record<string, number>;
  propAttachment?: Sims4PropAttachment | null;
  bowlPlacement?: Sims4BowlPlacement;
  previewPlayback?: PreviewPlayback;
  scale?: number;
  wireframe?: boolean;
  worldPosition?: [number, number, number];
  worldQuaternion?: [number, number, number, number];
  onStatus?: (status: { loading: boolean; error: string | null }) => void;
  onLoaded?: (group: THREE.Group) => void;
  onAnimatedAnchors?: (animUrl: string, anchors: Record<string, Sims4RigAnchor>) => void;
  replacement?: ReactNode;
  animateReplacement?: boolean;
}

export function Sims4ObjectProp({
  actorRig,
  objectKey,
  objectUrl,
  objectClip = null,
  animUrl,
  simClipName,
  targetActorIndex = 0,
  actorIndexByRole,
  propAttachment = null,
  bowlPlacement,
  previewPlayback,
  scale = 100,
  wireframe = false,
  worldPosition,
  worldQuaternion,
  onStatus,
  onLoaded,
  onAnimatedAnchors,
  replacement,
  animateReplacement = false,
}: Sims4ObjectPropProps) {
  const { invalidate } = useThree();
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const wrapperRef = useRef<THREE.Group | null>(null);
  const replacementRef = useRef<THREE.Group | null>(null);
  const replacementMotion = useRef<{ bone: THREE.Object3D; inverseRest: THREE.Matrix4; delta: THREE.Matrix4 } | null>(null);
  const vacuumMotion = useRef<{ wheel: THREE.Object3D; handle: THREE.Object3D; restWheelY: number } | null>(null);
  const bonesByActorRef = useRef<Map<number, ResolvedRigBones>>(new Map());
  const restBonesRef = useRef<Array<{ bone: THREE.Bone; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }>>([]);
  const objMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const objActionRef = useRef<THREE.AnimationAction | null>(null);
  const previewPlaybackRef = useRef(previewPlayback);
  previewPlaybackRef.current = previewPlayback;
  const propAttachmentRef = useRef(propAttachment);
  propAttachmentRef.current = propAttachment;
  const soccerClipsRef = useRef<Record<string, SoccerBallClipData> | null>(null);
  useEffect(() => {
    if (objectKey !== 'soccerball') return;
    loadSoccerBallClips().then(data => { soccerClipsRef.current = data; });
  }, [objectKey]);
  const actorIndexByRoleRef = useRef(actorIndexByRole);
  actorIndexByRoleRef.current = actorIndexByRole;
  useEffect(() => {
    bonesByActorRef.current.clear();
  }, [objectKey, targetActorIndex, actorIndexByRole, actorRig]);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  const onAnimatedAnchorsRef = useRef(onAnimatedAnchors);
  onAnimatedAnchorsRef.current = onAnimatedAnchors;

  const attachMode: PropAttachMode = bowlPlacement?.kind === 'table' ? 'world' : resolveSims4PropAttachMode(objectKey, propAttachment);
  const timedCupClip = simClipName && (objectKey === 'drinkcuptea' || objectKey === 'drinkcupteahandle')
    && seatedDrinkForClip(simClipName) ? simClipName : undefined;
  const loadReference = !replacement || (attachMode === 'world' && Boolean(onLoaded));
  const transfersMotion = Boolean(replacement && animateReplacement);
  const animatedReference = !replacement || transfersMotion ? objectClip : null;
  const referenceAnimationTarget = replacement ? null : group;

  useEffect(() => {
    bonesByActorRef.current.clear();
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    if (attachMode === 'world') {
      wrapper.visible = true;
      if (worldPosition) wrapper.position.set(worldPosition[0], worldPosition[1], worldPosition[2]);
      else wrapper.position.set(0, 0, 0);
      if (worldQuaternion) wrapper.quaternion.set(worldQuaternion[0], worldQuaternion[1], worldQuaternion[2], worldQuaternion[3]).normalize();
      else wrapper.quaternion.identity();
      invalidate();
    } else {
      wrapper.position.set(0, 0, 0);
      wrapper.quaternion.identity();
    }
  }, [objectKey, group, attachMode, worldPosition, worldQuaternion, loadReference, invalidate]);

  const resolvedObjectUrl = objectUrl ?? (objectKey ? getSims4CacheObjectUrl(objectKey) : null);
  const resolvedAnimUrl = animUrl ?? (objectKey && animatedReference ? getSims4ObjectAnimUrl(objectKey, animatedReference) : null);

  useEffect(() => {
    if (!resolvedObjectUrl || !loadReference) {
      restBonesRef.current = [];
      setGroup(null);
      onStatusRef.current?.({ loading: false, error: null });
      return;
    }

    let cancelled = false;
    let loaded: THREE.Group | null = null;
    onStatusRef.current?.({ loading: true, error: null });

    const loader = new GLTFLoader();
    loader.load(
      resolvedObjectUrl,
      (gltf) => {
        if (cancelled) return;
        loaded = gltf.scene;
        const restBones: Array<{ bone: THREE.Bone; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }> = [];
        loaded.traverse((obj) => {
          if ((obj as THREE.Bone).isBone) {
            const bone = obj as THREE.Bone;
            restBones.push({
              bone,
              pos: bone.position.clone(),
              quat: bone.quaternion.clone(),
              scale: bone.scale.clone(),
            });
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            if (materials.every(material => material.transparent)) {
              // Draw glass after transparent hair and clothing without masking their depth.
              mesh.renderOrder = 1;
              for (const material of materials) material.depthWrite = false;
            }
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            // Animated skinned parts (e.g. coffin lid) can swing outside the static rest bounds.
            mesh.frustumCulled = false;
          }
        });
        restBonesRef.current = restBones;
        setGroup(loaded);
        onLoadedRef.current?.(loaded);
        onStatusRef.current?.({ loading: false, error: null });
        invalidate();
      },
      undefined,
      (err) => {
        if (cancelled) return;
        if (objectKey === 'soccerball') {
          const fallback = createFallbackSoccerBallGroup();
          loaded = fallback;
          restBonesRef.current = [];
          setGroup(fallback);
          onLoadedRef.current?.(fallback);
          onStatusRef.current?.({ loading: false, error: null });
          invalidate();
          return;
        }
        setGroup(null);
        const msg = err instanceof Error ? err.message : String(err);
        onStatusRef.current?.({ loading: false, error: msg });
      },
    );

    return () => {
      cancelled = true;
      restBonesRef.current = [];
      if (loaded) {
        loaded.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m?.dispose();
          }
        });
      }
      setGroup(null);
    };
  }, [objectKey, resolvedObjectUrl, loadReference, invalidate]);

  useEffect(() => {
    if (!resolvedAnimUrl || (!referenceAnimationTarget && !transfersMotion)) return;
    const replacementGroup = replacementRef.current;
    const restBones = referenceAnimationTarget ? restBonesRef.current : [];
    function restoreRestPose() {
      for (const entry of restBones) {
        entry.bone.position.copy(entry.pos);
        entry.bone.quaternion.copy(entry.quat);
        entry.bone.scale.copy(entry.scale);
      }
      if (replacementGroup) {
        replacementGroup.position.set(0, 0, 0);
        replacementGroup.quaternion.identity();
      }
    }
    let cancelled = false;
    let mixer: THREE.AnimationMixer | null = null;
    const loader = new GLTFLoader();
    loader.load(
      resolvedAnimUrl,
      (gltf) => {
        if (cancelled) return;
        const clip = gltf.animations[0];
        if (!clip) return;
        const target = referenceAnimationTarget ?? gltf.scene;
        if (transfersMotion && objectKey === 'vacuumstanding') {
          const wheel = target.getObjectByName('_bind_wheelRot');
          const handle = target.getObjectByName('_IKTarget_hand');
          if (!wheel || !handle) return;
          vacuumMotion.current = { wheel, handle, restWheelY: wheel.getWorldPosition(new THREE.Vector3()).y };
        } else if (transfersMotion) {
          // Sample the original object's rigid transform, independently of its mesh and seat IK.
          const bone = (objectKey === 'sled' ? target.getObjectByName('_bind_sled_rot') : null)
            ?? target.getObjectByName('transformBone')
            ?? target.getObjectByName('b__ROOT__');
          if (!bone) return;
          bone.updateWorldMatrix(true, false);
          replacementMotion.current = { bone, inverseRest: bone.matrixWorld.clone().invert(), delta: new THREE.Matrix4() };
        }
        mixer = new THREE.AnimationMixer(target);
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
        if (onAnimatedAnchorsRef.current) {
          action.time = 0;
          mixer.update(0);
          const anchors: Record<string, Sims4RigAnchor> = {};
          const localMat = new THREE.Matrix4();
          const parentMat = new THREE.Matrix4();
          const bonePos = new THREE.Vector3();
          const boneQuat = new THREE.Quaternion();
          const boneScale = new THREE.Vector3();
          target.traverse((obj) => {
            if (obj !== target && obj.name && !(obj as THREE.Mesh).isMesh) {
              localMat.identity();
              let cur: THREE.Object3D | null = obj;
              while (cur && cur !== target) {
                cur.updateMatrix();
                parentMat.multiplyMatrices(cur.matrix, localMat);
                localMat.copy(parentMat);
                cur = cur.parent;
              }
              localMat.decompose(bonePos, boneQuat, boneScale);
              anchors[obj.name] = {
                pos: [bonePos.x, bonePos.y, bonePos.z],
                rot: [boneQuat.x, boneQuat.y, boneQuat.z, boneQuat.w],
              };
            }
          });
          if (Object.keys(anchors).length > 0) {
            onAnimatedAnchorsRef.current(resolvedAnimUrl, anchors);
          }
        }
        const pb = previewPlaybackRef.current;
        if (pb && pb.ready && clip.duration > 0) {
          action.time = previewTime(pb, clip.duration);
        }
        mixer.update(0);
        objMixerRef.current = mixer;
        objActionRef.current = action;
        invalidate();
      },
      undefined,
      () => {
        // Companion clip missing or unindexed; keep object in rest pose without failing object display.
      },
    );

    return () => {
      cancelled = true;
      objActionRef.current = null;
      replacementMotion.current = null;
      vacuumMotion.current = null;
      mixer?.stopAllAction();
      if (mixer) mixer.uncacheRoot(mixer.getRoot());
      objMixerRef.current = null;
      restoreRestPose();
      invalidate();
    };
  }, [referenceAnimationTarget, resolvedAnimUrl, transfersMotion, objectKey, invalidate]);

  useEffect(() => {
    if (!group) return;
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mats = Array.isArray((obj as THREE.Mesh).material)
          ? ((obj as THREE.Mesh).material as THREE.Material[])
          : [(obj as THREE.Mesh).material as THREE.Material];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
    invalidate();
  }, [group, wireframe, invalidate]);

  // Synchronize object clip playback and attach handheld/wearable props to native Sims 4 bones
  useFrame(() => {
    const mixer = objMixerRef.current;
    const action = objActionRef.current;
    const pb = previewPlaybackRef.current;
    if (mixer && action && pb && pb.ready) {
      const dur = action.getClip().duration || 0;
      if (dur > 0) {
        action.time = previewTime(pb, dur);
        mixer.update(0);
        const motion = replacementMotion.current;
        const replacementGroup = replacementRef.current;
        const vacuum = vacuumMotion.current;
        const grip = vacuum && replacementGroup?.getObjectByName('VacuumHandGrip');
        if (vacuum && replacementGroup && grip) {
          // Follow the source brush and handle through pickup and put-down.
          replacementGroup.position.set(0, 0, 0);
          replacementGroup.quaternion.identity();
          replacementGroup.updateWorldMatrix(true, true);
          _matInv.copy(replacementGroup.matrixWorld).invert();
          grip.getWorldPosition(_posLocal).applyMatrix4(_matInv);
          vacuum.wheel.getWorldPosition(_pRoot);
          vacuum.handle.getWorldPosition(_pHand).sub(_pRoot);
          const yaw = Math.atan2(-_pHand.x, -_pHand.z);
          const tilt = Math.atan2(Math.hypot(_pHand.x, _pHand.z), _pHand.y);
          _qYaw.setFromAxisAngle(_worldUp, yaw);
          _qPitch.setFromAxisAngle(_localX, Math.atan2(-_posLocal.z, _posLocal.y) - tilt);
          replacementGroup.position.copy(_pRoot).setY(_pRoot.y - vacuum.restWheelY).multiplyScalar(scale);
          replacementGroup.quaternion.copy(_qYaw).multiply(_qPitch);
        } else if (motion && replacementGroup) {
          motion.bone.updateWorldMatrix(true, false);
          motion.delta.multiplyMatrices(motion.bone.matrixWorld, motion.inverseRest);
          replacementGroup.position.setFromMatrixPosition(motion.delta).multiplyScalar(scale);
          replacementGroup.quaternion.setFromRotationMatrix(motion.delta).normalize();
        }
      }
    }

    const wrapper = wrapperRef.current;
    if (!wrapper || attachMode === 'world') return;

    const curTime = pb?.ready && pb.duration > 0 ? previewTime(pb, pb.duration) : 0;
    const bowlHand = bowlPlacement?.kind === 'hand' ? bowlPlacement : undefined;
    const bowlTransition = bowlHand?.transition;
    if (bowlTransition && (curTime < bowlTransition.time) === bowlTransition.pickup) {
      wrapper.visible = Boolean(worldPosition && worldQuaternion);
      if (worldPosition && worldQuaternion) {
        wrapper.position.set(...worldPosition);
        wrapper.quaternion.set(...worldQuaternion);
      }
      return;
    }
    const attachment = propAttachmentRef.current;
    // Laundry bag clips call the prop carryObject. Seated pickups may only have a parent event.
    const propEventKey = objectKey === 'laundrybag' ? 'carryobject' : objectKey;
    const pickup = objectKey === 'laundrybag' && attachment?.events.find(event => event.child.toLowerCase() === propEventKey);
    const visibleInClip = !propEventKey || resolveSims4PropVisible(propEventKey, attachment, curTime, objectKey !== 'bottlemassage');
    wrapper.visible = visibleInClip && (!pickup || curTime >= pickup.time)
      && (!timedCupClip || Boolean(pb?.ready && heldSeatedDrink(timedCupClip, curTime)));
    if (!wrapper.visible) return;
    const target = bowlHand ? { bone: bowlHand.bone, actorIndex: targetActorIndex }
      : objectKey === 'soccerball'
      ? { bone: 'b__R_Prop__' as Sims4PropAttachBone, actorIndex: targetActorIndex }
      : resolveTargetAttachment(propEventKey, attachment, curTime, targetActorIndex, actorIndexByRoleRef.current);
    if (!target) {
      wrapper.visible = false;
      return;
    }
    const activeActorIndex = attachMode === 'follow_root' ? targetActorIndex : target.actorIndex;
    const targetName = target.bone;

    let bones = bonesByActorRef.current.get(activeActorIndex) ?? null;
    if (!bones || !bones.root.parent) {
      if (!wrapper.parent) return;
      bones = resolveCharacterBones(wrapper.parent, activeActorIndex, actorRig);
      if (!bones) return;
      bonesByActorRef.current.set(activeActorIndex, bones);
    }

    bones.root.updateMatrixWorld(true);

    if (attachMode === 'follow_root') {
      if (bones.lArm && bones.rArm) {
        bones.lArm.getWorldPosition(_pLArm);
        bones.rArm.getWorldPosition(_pRArm);
        _torsoRight.subVectors(_pLArm, _pRArm);
        if (_torsoRight.lengthSq() > 1e-6) _torsoRight.normalize();
        else _torsoRight.set(1, 0, 0);
      } else {
        _torsoRight.set(1, 0, 0);
      }
      if (bones.pelvis) bones.pelvis.getWorldPosition(_pPelvis);
      else if (bones.spineUpper) bones.spineUpper.getWorldPosition(_pPelvis);
      else _pPelvis.set(0, 0, 0);

      if (bones.head) bones.head.getWorldPosition(_pHead);
      else if (bones.spineUpper) bones.spineUpper.getWorldPosition(_pHead);
      else _pHead.copy(_pPelvis).add(new THREE.Vector3(0, 1, 0));

      _torsoUp.subVectors(_pHead, _pPelvis);
      if (_torsoUp.lengthSq() > 1e-6) _torsoUp.normalize();
      else _torsoUp.set(0, 1, 0);

      _torsoFwd.crossVectors(_torsoRight, _torsoUp);
      if (_torsoFwd.lengthSq() > 1e-6) _torsoFwd.normalize();
      else _torsoFwd.set(0, 0, 1);

      wrapper.position.set(_pPelvis.x, 0, _pPelvis.z);
      wrapper.rotation.set(0, Math.atan2(_torsoFwd.x, _torsoFwd.z), 0);
      return;
    }

    const side = targetName.startsWith('b__L_') ? 'L' : 'R';
    const landmarks = bones[side];

    // The standing vacuum follows the grip. Aim the brush toward the floor as far as the tube can reach.
    if (objectKey === 'vacuumstanding' && replacement && !vacuumMotion.current && landmarks.hand) {
      const gripNode = replacementRef.current?.getObjectByName('VacuumHandGrip');
      if (gripNode) {
        wrapper.updateMatrixWorld(true);
        _matInv.copy(wrapper.matrixWorld).invert();
        _posLocal.setFromMatrixPosition(gripNode.matrixWorld).applyMatrix4(_matInv);
        const gripDist = Math.hypot(_posLocal.y, _posLocal.z);
        if (gripDist > 1e-4) {
          if (landmarks.thumb && landmarks.middle1) {
            landmarks.thumb.getWorldPosition(_pThumb);
            landmarks.middle1.getWorldPosition(_pMid);
            _pHand.copy(_pMid).lerp(_pThumb, 0.5);
          } else {
            landmarks.hand.getWorldPosition(_pHand);
          }
          bones.root.getWorldPosition(_pRoot);
          // The handle runs toward the index finger. Use that heading even when the wrist turns away from the torso.
          _torsoFwd.set(0, 0, 0);
          if (landmarks.index1 && landmarks.pinky1) {
            landmarks.index1.getWorldPosition(_pIdx);
            landmarks.pinky1.getWorldPosition(_pPnk);
            _torsoFwd.subVectors(_pIdx, _pPnk).setY(0);
          }
          if (_torsoFwd.lengthSq() <= 1e-6) {
            bones.root.getWorldQuaternion(_rotLocal);
            _torsoFwd.set(0, 0, 1).applyQuaternion(_rotLocal).setY(0);
          }
          const dy = THREE.MathUtils.clamp(_pHand.y - _pRoot.y, 0, gripDist);
          const dHoriz = Math.sqrt(Math.max(0, gripDist * gripDist - dy * dy));
          const restTilt = Math.atan2(-_posLocal.z, _posLocal.y);
          const tilt = Math.atan2(dHoriz, dy);
          _qYaw.setFromAxisAngle(_worldUp, Math.atan2(_torsoFwd.x, _torsoFwd.z));
          _qPitch.setFromAxisAngle(_localX, restTilt - tilt);
          wrapper.quaternion.copy(_qYaw).multiply(_qPitch);
          // Apply the rotated grip offset so a raised hand lifts the brush instead of losing the grip.
          wrapper.position.copy(_pHand).sub(_posLocal.applyQuaternion(wrapper.quaternion));
          return;
        }
      }
    }

    const nativeBone = targetName === 'b__R_Stigmata'
      ? bones.rStigmata
      : targetName === 'b__L_Stigmata'
        ? bones.lStigmata
        : targetName === 'b__R_Prop__'
          ? bones.rProp
          : bones.lProp;

    const usesPalmGrip = isSims4SprayBottle(objectKey) || objectKey === 'vacuumhand';
    if (replacement && usesPalmGrip && landmarks.hand && landmarks.thumb
      && landmarks.index1 && landmarks.middle1 && landmarks.pinky1) {
      // The replacement's grip belongs between thumb and fingers, independent of the EA prop origin.
      landmarks.hand.getWorldPosition(_pHand);
      landmarks.thumb.getWorldPosition(_pThumb);
      landmarks.index1.getWorldPosition(_pIdx);
      landmarks.middle1.getWorldPosition(_pMid);
      landmarks.pinky1.getWorldPosition(_pPnk);
      wrapper.position.copy(_pMid).lerp(_pThumb, 0.5);
      if (objectKey === 'vacuumhand' && nativeBone) {
        nativeBone.getWorldQuaternion(wrapper.quaternion);
      } else {
        wrapper.quaternion.copy(palmFrame(_pHand, _pIdx, _pMid, _pPnk));
        if (objectKey === 'vacuumhand') wrapper.quaternion.multiply(palmToVacuumFrame);
      }
      return;
    }

    if (nativeBone) {
      nativeBone.getWorldPosition(wrapper.position);
      nativeBone.getWorldQuaternion(wrapper.quaternion);
      if (replacement && (objectKey === 'energydrink' || objectKey === 'laundrybag') && landmarks.thumb && landmarks.middle1) {
        // Keep the native prop rotation and place the replacement's grip between thumb and fingers.
        landmarks.thumb.getWorldPosition(_pThumb);
        landmarks.middle1.getWorldPosition(_pMid);
        wrapper.position.copy(_pMid).lerp(_pThumb, 0.5);
      }
      if (objectKey === 'soccerball' && group?.name === 'fallback_soccerball' && group.children[0]) {
        const ballMesh = group.children[0];
        const isPass = Boolean(simClipName && simClipName.includes('_pass'));
        const sbClip = !isPass && soccerClipsRef.current ? resolveSoccerBallClip(soccerClipsRef.current, simClipName) : null;
        if (sbClip && sbClip.duration > 0) {
          // Keep b__R_Prop__'s world quaternion (~-90° Y yaw) so local bx/bz align with character forward.
          const t = pb?.ready ? previewTime(pb, sbClip.duration) : 0;
          const [bx, by, bz] = sampleSoccerBallPos(sbClip, t);
          ballMesh.position.set(bx, by, bz);
          ballMesh.rotation.set(t * 4.5, t * 2.0, 0);
        } else {
          // On pass clips, b__R_Prop__ itself carries the full flight between actors.
          const t = pb?.ready && pb.duration > 0 ? previewTime(pb, pb.duration) : 0;
          ballMesh.position.set(0, 0, 0);
          ballMesh.rotation.set(t * 4.5, t * 2.0, 0);
        }
      }
      return;
    }

    // Fallback for Mixamo-only skeletons lacking b__*_Stigmata / b__*_Prop__ bones
    if (!landmarks.hand) return;

    landmarks.hand.getWorldPosition(_pHand);
    const palmOffset = attachment?.palmOffsets?.[side];
    if (palmOffset && landmarks.index1 && landmarks.middle1 && landmarks.pinky1) {
      landmarks.index1.getWorldPosition(_pIdx);
      landmarks.middle1.getWorldPosition(_pMid);
      landmarks.pinky1.getWorldPosition(_pPnk);
      if (_pIdx.distanceToSquared(_pPnk) > 1e-8 && _pMid.distanceToSquared(_pHand) > 1e-8) {
        const palmQ = palmFrame(_pHand, _pIdx, _pMid, _pPnk);
        _posLocal
          .set(palmOffset.pos[0] * scale, palmOffset.pos[1] * scale, palmOffset.pos[2] * scale)
          .applyQuaternion(palmQ);
        wrapper.position.copy(_pHand).add(_posLocal);
        _rotLocal.set(palmOffset.rot[0], palmOffset.rot[1], palmOffset.rot[2], palmOffset.rot[3]);
        wrapper.quaternion.copy(palmQ).multiply(_rotLocal).normalize();
        return;
      }
    }

    wrapper.position.copy(_pHand);
    landmarks.hand.getWorldQuaternion(wrapper.quaternion);
  });

  if (!group && !replacement) return null;

  const fxNode = !replacement && isSims4FireObjectKey(objectKey) ? group?.getObjectByName('_FX_') : null;
  const fxPos: [number, number, number] = fxNode
    ? [fxNode.position.x, fxNode.position.y, fxNode.position.z]
    : [0, 0, 0];

  return (
    <group ref={wrapperRef} name={bowlPlacement ? 'sims4-bowl' : undefined}>
      {replacement ? <group ref={replacementRef}>{replacement}</group> : (group && <group scale={scale}>
        <primitive object={group} />
        {isSims4FireObjectKey(objectKey) && (
          <Sims4BonfireFx position={fxPos} previewPlayback={previewPlayback} wireframe={wireframe} />
        )}
      </group>)}
    </group>
  );
}
