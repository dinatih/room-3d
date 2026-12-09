import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PreviewPlayback } from '../scene/character/characterTypes';
import { getSims4CacheObjectUrl, getSims4ObjectAnimUrl } from './sims4Types';

type PropAttachMode = 'world' | 'guitar' | 'violin' | 'dual_hands' | 'single_hand' | 'palm_tray' | 'follow_root';

const PROP_MODES: Record<string, PropAttachMode> = {
  guitar: 'guitar',
  violin: 'violin',
  archery: 'single_hand',
  bicycle: 'follow_root',
  book: 'dual_hands',
  bookthin: 'dual_hands',
  homework: 'dual_hands',
  magazine: 'dual_hands',
  sketchpad: 'dual_hands',
  tablet: 'dual_hands',
  pizzabox: 'palm_tray',
  bowl: 'dual_hands',
  mixingbowl: 'dual_hands',
  plate: 'single_hand',
  dirtydish: 'single_hand',
  dirtydishes: 'single_hand',
  phone: 'single_hand',
  drinkstemmed: 'single_hand',
  drinktumbler: 'single_hand',
  drinksippycup: 'single_hand',
  bottle: 'single_hand',
  potion: 'single_hand',
  potions: 'single_hand',
  babybottle: 'single_hand',
  handfan: 'single_hand',
  shaker: 'single_hand',
  egg: 'single_hand',
  jar: 'single_hand',
  voodoodoll: 'single_hand',
  futurecube: 'single_hand',
  clayblob: 'single_hand',
  broom: 'single_hand',
  scythe: 'single_hand',
};

interface ResolvedRigBones {
  root: THREE.Object3D;
  head: THREE.Object3D | null;
  spine: THREE.Object3D | null;
  spineUpper: THREE.Object3D | null;
  lArm: THREE.Object3D | null;
  rArm: THREE.Object3D | null;
  lHand: THREE.Object3D | null;
  rHand: THREE.Object3D | null;
  lMid: THREE.Object3D | null;
  rMid: THREE.Object3D | null;
  lIndex: THREE.Object3D | null;
  rIndex: THREE.Object3D | null;
  lPinky: THREE.Object3D | null;
  rPinky: THREE.Object3D | null;
  pelvis: THREE.Object3D | null;
}

const BONE_ALIASES = {
  head: ['b__Head__', 'mixamorigHead'],
  spine: ['b__Spine1__', 'mixamorigSpine1', 'b__Spine0__', 'mixamorigSpine'],
  spineUpper: ['b__Spine2__', 'mixamorigSpine2', 'b__Spine1__'],
  lArm: ['b__L_UpperArm__', 'mixamorigLeftArm'],
  rArm: ['b__R_UpperArm__', 'mixamorigRightArm'],
  lHand: ['b__L_Hand__', 'mixamorigLeftHand'],
  rHand: ['b__R_Hand__', 'mixamorigRightHand'],
  lMid: ['b__L_Mid0__', 'mixamorigLeftHandMiddle1'],
  rMid: ['b__R_Mid0__', 'mixamorigRightHandMiddle1'],
  lIndex: ['b__L_Index0__', 'mixamorigLeftHandIndex1'],
  rIndex: ['b__R_Index0__', 'mixamorigRightHandIndex1'],
  lPinky: ['b__L_Pinky0__', 'mixamorigLeftHandPinky1'],
  rPinky: ['b__R_Pinky0__', 'mixamorigRightHandPinky1'],
  pelvis: ['b__ROOT_bind__', 'b__Pelvis__', 'mixamorigHips'],
} as const;

function findFirstMatch(root: THREE.Object3D, names: readonly string[]): THREE.Object3D | null {
  for (const name of names) {
    const obj = root.getObjectByName(name);
    if (obj) return obj;
  }
  return null;
}

function resolveCharacterBones(sceneRoot: THREE.Object3D): ResolvedRigBones | null {
  for (const child of sceneRoot.children) {
    const lHand = findFirstMatch(child, BONE_ALIASES.lHand);
    const rHand = findFirstMatch(child, BONE_ALIASES.rHand);
    const pelvis = findFirstMatch(child, BONE_ALIASES.pelvis);
    if (lHand || rHand || pelvis) {
      return {
        root: child,
        head: findFirstMatch(child, BONE_ALIASES.head),
        spine: findFirstMatch(child, BONE_ALIASES.spine),
        spineUpper: findFirstMatch(child, BONE_ALIASES.spineUpper),
        lArm: findFirstMatch(child, BONE_ALIASES.lArm),
        rArm: findFirstMatch(child, BONE_ALIASES.rArm),
        lHand,
        rHand,
        lMid: findFirstMatch(child, BONE_ALIASES.lMid),
        rMid: findFirstMatch(child, BONE_ALIASES.rMid),
        lIndex: findFirstMatch(child, BONE_ALIASES.lIndex),
        rIndex: findFirstMatch(child, BONE_ALIASES.rIndex),
        lPinky: findFirstMatch(child, BONE_ALIASES.lPinky),
        rPinky: findFirstMatch(child, BONE_ALIASES.rPinky),
        pelvis,
      };
    }
  }
  return null;
}

// Reusable math temporaries (zero per-frame allocations)
const _pL = new THREE.Vector3();
const _pR = new THREE.Vector3();
const _pHead = new THREE.Vector3();
const _pSpine = new THREE.Vector3();
const _pSpineUp = new THREE.Vector3();
const _pLArm = new THREE.Vector3();
const _pRArm = new THREE.Vector3();
const _pPelvis = new THREE.Vector3();
const _torsoRight = new THREE.Vector3();
const _torsoUp = new THREE.Vector3();
const _torsoFwd = new THREE.Vector3();
const _xAxis = new THREE.Vector3();
const _yAxis = new THREE.Vector3();
const _zAxis = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _tiltQuat = new THREE.Quaternion();
const _tiltEuler = new THREE.Euler();
const _deltaTmp = new THREE.Vector3();
const _pMid = new THREE.Vector3();
const _pIdx = new THREE.Vector3();
const _pPky = new THREE.Vector3();
const _dIdx = new THREE.Vector3();
const _dPky = new THREE.Vector3();
const _dMid = new THREE.Vector3();

export function isSims4WorldObject(objectKey: string | null): boolean {
  return !objectKey || !PROP_MODES[objectKey.toLowerCase()];
}

function previewTime(playback: PreviewPlayback, duration: number) {
  if (playback.sceneDuration !== undefined || playback.loop === false || playback.time === duration) {
    return Math.min(playback.time, duration);
  }
  return playback.time % duration;
}

export interface Sims4ObjectPropProps {
  objectKey: string | null;
  objectClip?: string | null;
  previewPlayback?: PreviewPlayback;
  scale?: number;
  wireframe?: boolean;
  worldPosition?: [number, number, number];
  worldQuaternion?: [number, number, number, number];
  onStatus?: (status: { loading: boolean; error: string | null }) => void;
  onLoaded?: (group: THREE.Group) => void;
}

export function Sims4ObjectProp({
  objectKey,
  objectClip = null,
  previewPlayback,
  scale = 100,
  wireframe = false,
  worldPosition,
  worldQuaternion,
  onStatus,
  onLoaded,
}: Sims4ObjectPropProps) {
  const { invalidate } = useThree();
  const [group, setGroup] = useState<THREE.Group | null>(null);
  const [localCenter, setLocalCenter] = useState<[number, number, number]>([0, 0, 0]);
  const [localSize, setLocalSize] = useState<[number, number, number]>([0, 0, 0]);
  const wrapperRef = useRef<THREE.Group | null>(null);
  const bonesRef = useRef<ResolvedRigBones | null>(null);
  const restBonesRef = useRef<Array<{ bone: THREE.Bone; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 }>>([]);
  const objMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const objActionRef = useRef<THREE.AnimationAction | null>(null);
  const previewPlaybackRef = useRef(previewPlayback);
  previewPlaybackRef.current = previewPlayback;
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const attachMode: PropAttachMode = (objectKey && PROP_MODES[objectKey.toLowerCase()]) || 'world';

  useEffect(() => {
    bonesRef.current = null;
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    if (attachMode === 'world') {
      if (worldPosition) wrapper.position.set(worldPosition[0], worldPosition[1], worldPosition[2]);
      else wrapper.position.set(0, 0, 0);
      if (worldQuaternion) wrapper.quaternion.set(worldQuaternion[0], worldQuaternion[1], worldQuaternion[2], worldQuaternion[3]).normalize();
      else wrapper.quaternion.identity();
      invalidate();
    } else {
      wrapper.position.set(0, 0, 0);
      wrapper.quaternion.identity();
    }
  }, [objectKey, group, attachMode, worldPosition, worldQuaternion, invalidate]);

  useEffect(() => {
    if (!objectKey) {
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
      getSims4CacheObjectUrl(objectKey),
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
        const box = new THREE.Box3().setFromObject(loaded);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        setLocalCenter([center.x, center.y, center.z]);
        setLocalSize([size.x, size.y, size.z]);
        setGroup(loaded);
        onLoadedRef.current?.(loaded);
        onStatusRef.current?.({ loading: false, error: null });
        invalidate();
      },
      undefined,
      (err) => {
        if (cancelled) return;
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
  }, [objectKey, invalidate]);

  useEffect(() => {
    objActionRef.current = null;
    if (objMixerRef.current) {
      objMixerRef.current.stopAllAction();
      if (group) objMixerRef.current.uncacheRoot(group);
      objMixerRef.current = null;
    }
    for (const entry of restBonesRef.current) {
      entry.bone.position.copy(entry.pos);
      entry.bone.quaternion.copy(entry.quat);
      entry.bone.scale.copy(entry.scale);
    }
    if (!group || !objectKey || !objectClip) {
      invalidate();
      return;
    }

    let cancelled = false;
    const mixer = new THREE.AnimationMixer(group);
    const loader = new GLTFLoader();
    loader.load(
      getSims4ObjectAnimUrl(objectKey, objectClip),
      (gltf) => {
        if (cancelled) {
          mixer.stopAllAction();
          mixer.uncacheRoot(group);
          return;
        }
        const clip = gltf.animations[0];
        if (!clip) return;
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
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
      mixer.stopAllAction();
      mixer.uncacheRoot(group);
      if (objMixerRef.current === mixer) objMixerRef.current = null;
      for (const entry of restBonesRef.current) {
        entry.bone.position.copy(entry.pos);
        entry.bone.quaternion.copy(entry.quat);
        entry.bone.scale.copy(entry.scale);
      }
    };
  }, [group, objectKey, objectClip, invalidate]);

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

  // Synchronize object clip playback and handheld/wearable props each frame
  useFrame(() => {
    const mixer = objMixerRef.current;
    const action = objActionRef.current;
    const pb = previewPlaybackRef.current;
    if (mixer && action && pb && pb.ready) {
      const dur = action.getClip().duration || 0;
      if (dur > 0) {
        action.time = previewTime(pb, dur);
        mixer.update(0);
      }
    }

    const wrapper = wrapperRef.current;
    if (!wrapper || !group || attachMode === 'world') return;

    let bones = bonesRef.current;
    if (!bones || !bones.root.parent) {
      if (!wrapper.parent) return;
      bones = resolveCharacterBones(wrapper.parent);
      bonesRef.current = bones;
      if (!bones) return;
    }

    bones.root.updateMatrixWorld(true);

    const hasHands = Boolean(bones.lHand && bones.rHand);
    if (bones.lHand) bones.lHand.getWorldPosition(_pL);
    if (bones.rHand) bones.rHand.getWorldPosition(_pR);
    if (bones.head) bones.head.getWorldPosition(_pHead);
    if (bones.spine) bones.spine.getWorldPosition(_pSpine);
    if (bones.spineUpper) bones.spineUpper.getWorldPosition(_pSpineUp);
    else _pSpineUp.copy(_pSpine);
    if (bones.lArm) bones.lArm.getWorldPosition(_pLArm);
    if (bones.rArm) bones.rArm.getWorldPosition(_pRArm);
    if (bones.pelvis) bones.pelvis.getWorldPosition(_pPelvis);
    else _pPelvis.copy(_pSpine);

    // Derive torso right -> left vector and world torso forward (+Z for upright facing actor)
    if (bones.lArm && bones.rArm) {
      _torsoRight.subVectors(_pLArm, _pRArm);
      if (_torsoRight.lengthSq() > 1e-6) _torsoRight.normalize();
      else _torsoRight.set(1, 0, 0);
    } else {
      _torsoRight.set(1, 0, 0);
    }

    _torsoUp.subVectors(bones.head ? _pHead : _pSpineUp, _pPelvis);
    if (_torsoUp.lengthSq() > 1e-6) _torsoUp.normalize();
    else _torsoUp.set(0, 1, 0);

    _torsoFwd.crossVectors(_torsoRight, _torsoUp);
    if (_torsoFwd.lengthSq() > 1e-6) _torsoFwd.normalize();
    else _torsoFwd.set(0, 0, 1);

    if (attachMode === 'follow_root') {
      wrapper.position.set(_pPelvis.x, 0, _pPelvis.z);
      wrapper.rotation.set(0, Math.atan2(_torsoFwd.x, _torsoFwd.z), 0);
      return;
    }

    if (!hasHands) return;

    if (attachMode === 'guitar') {
      // Guitar body centered near strumming RightHand, neck (+Y) pointing straight into LeftHand
      _yAxis.subVectors(_pL, _pR);
      if (_yAxis.lengthSq() < 1e-6) return;
      _yAxis.normalize();

      _xAxis.crossVectors(_yAxis, _torsoFwd);
      if (_xAxis.lengthSq() < 1e-6) _xAxis.copy(_torsoRight);
      else _xAxis.normalize();

      _zAxis.crossVectors(_xAxis, _yAxis).normalize();
      _basisMat.makeBasis(_xAxis, _yAxis, _zAxis);
      wrapper.quaternion.setFromRotationMatrix(_basisMat);

      _pivot.lerpVectors(_pR, _pL, 0.12).addScaledVector(_zAxis, 0.045 * scale);
      wrapper.position.copy(_pivot);
      return;
    }

    if (attachMode === 'violin') {
      // Violin rests near left chin/clavicle and neck (+Y) points out to LeftHand
      _pivot.copy(_pSpineUp).lerp(_pHead, 0.45).addScaledVector(_torsoRight, 0.10 * scale).addScaledVector(_torsoFwd, 0.06 * scale);
      _yAxis.subVectors(_pL, _pivot);
      if (_yAxis.lengthSq() < 1e-6) return;
      _yAxis.normalize();

      _xAxis.crossVectors(_yAxis, _torsoFwd);
      if (_xAxis.lengthSq() < 1e-6) _xAxis.copy(_torsoRight);
      else _xAxis.normalize();

      _zAxis.crossVectors(_xAxis, _yAxis).normalize();
      _basisMat.makeBasis(_xAxis, _yAxis, _zAxis);
      wrapper.quaternion.setFromRotationMatrix(_basisMat);
      wrapper.position.copy(_pivot);
      return;
    }

    if (attachMode === 'dual_hands') {
      const handDist = _pL.distanceTo(_pR);
      if (handDist < 0.48 * scale && Math.abs(_pR.y - _pL.y) < 0.16 * scale) {
        _pivot.addVectors(_pL, _pR).multiplyScalar(0.5);
      } else {
        const rScore = _pR.y + _deltaTmp.subVectors(_pR, _pSpine).dot(_torsoFwd);
        const lScore = _pL.y + _deltaTmp.subVectors(_pL, _pSpine).dot(_torsoFwd);
        _pivot.copy(rScore >= lScore ? _pR : _pL);
      }
      _pivot.addScaledVector(_torsoFwd, 0.025 * scale);
      wrapper.position.copy(_pivot);

      const yaw = Math.atan2(_torsoFwd.x, _torsoFwd.z);
      _tiltEuler.set(0.42, yaw, 0, 'YXZ');
      _tiltQuat.setFromEuler(_tiltEuler);
      wrapper.quaternion.copy(_tiltQuat);
      return;
    }

    if (attachMode === 'palm_tray') {
      const useRight = _pR.y >= _pL.y - 0.03 * scale;
      const handPos = useRight ? _pR : _pL;
      const midBone = useRight ? bones.rMid : bones.lMid;
      const idxBone = useRight ? bones.rIndex : bones.lIndex;
      const pkyBone = useRight ? bones.rPinky : bones.lPinky;

      if (midBone) {
        midBone.getWorldPosition(_pMid);
        _pivot.lerpVectors(handPos, _pMid, 0.75);
      } else {
        _pivot.copy(handPos);
      }

      if (idxBone && pkyBone) {
        idxBone.getWorldPosition(_pIdx);
        pkyBone.getWorldPosition(_pPky);
        _dIdx.subVectors(_pIdx, handPos);
        _dPky.subVectors(_pPky, handPos);
        if (useRight) _yAxis.crossVectors(_dIdx, _dPky);
        else _yAxis.crossVectors(_dPky, _dIdx);
        if (_yAxis.lengthSq() > 1e-6) {
          _yAxis.normalize();
          if (_yAxis.dot(_torsoUp) < 0.2) _yAxis.copy(_torsoUp);
        } else {
          _yAxis.copy(_torsoUp);
        }
      } else {
        _yAxis.copy(_torsoUp);
      }

      if (midBone) {
        _dMid.subVectors(_pMid, handPos);
      } else {
        _dMid.copy(_torsoFwd);
      }
      _xAxis.crossVectors(_yAxis, _dMid);
      if (_xAxis.lengthSq() < 1e-6) _xAxis.copy(_torsoRight);
      else _xAxis.normalize();
      _zAxis.crossVectors(_xAxis, _yAxis).normalize();

      _basisMat.makeBasis(_xAxis, _yAxis, _zAxis);
      wrapper.quaternion.setFromRotationMatrix(_basisMat);
      wrapper.position.copy(_pivot).addScaledVector(_yAxis, 0.015 * scale);
      return;
    }

    // single_hand: pick whichever hand sits higher relative to spine
    const useRight = _pR.y >= _pL.y - 0.03 * scale;
    const activeHand = useRight ? bones.rHand! : bones.lHand!;
    activeHand.getWorldPosition(_pivot);
    wrapper.position.copy(_pivot);
    const yaw = Math.atan2(_torsoFwd.x, _torsoFwd.z);
    wrapper.rotation.set(0, yaw, 0);
  });

  if (!group) return null;

  // Offset mesh around its anatomical grip point for attached props
  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  if (attachMode === 'guitar') {
    offsetX = -localCenter[0];
    offsetY = -localSize[1] * 0.28;
    offsetZ = -localCenter[2];
  } else if (attachMode === 'violin') {
    offsetX = -localCenter[0];
    offsetY = -localSize[1] * 0.16;
    offsetZ = -localCenter[2];
  } else if (attachMode === 'dual_hands' || attachMode === 'single_hand') {
    offsetX = -localCenter[0];
    offsetY = -localCenter[1] * 0.45;
    offsetZ = -localCenter[2];
  }

  return (
    <group ref={wrapperRef}>
      <group scale={[scale, scale, scale]}>
        <group position={[offsetX, offsetY, offsetZ]}>
          <primitive object={group} />
        </group>
      </group>
    </group>
  );
}
