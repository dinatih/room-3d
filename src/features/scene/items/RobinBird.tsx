import { stampBirdTracks } from '../snowFootprints';
import { updateClipPreview } from '@features/inventory/updateClipPreview';
import { useRef, useLayoutEffect, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTFClone } from '@features/scene/useGLTFClone';
import { enableAnimatedFrustumCulling } from '../utils/animatedFrustumCulling';
import * as THREE from 'three';
import { useHelper } from '@react-three/drei';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { isAppIdle } from '@features/scene/idleState';
import { glbLocalBBox } from '@features/scene/glbUtils';
import { appLog } from '@features/ui/AppConsole';
import { cameraState } from '@features/scene/cameraState';
import { useAnimalCamera } from '../camera/useAnimalCamera';
import { SubjectDriver } from '../camera/subjectControls';
import {
  chooseBirdPerch,
  chooseBirdForagePerch,
  birdGroundStep,
  resolveBirdPerch,
  supportIsAvailable,
  RobinFootContact,
  ROBIN_HEIGHT,
  type BirdPerch,
  type BirdFootPose,
} from '../birdPerches';
import { BlobShadow } from '../BlobShadow';

const GLB_PATH = '/characters/robin/robin.glb';

const ANIMATION_FADE = 0.2; // secondes de transition entre les poses
const IDLE_CHANGE_RATE = 0.6; // changements par seconde, indépendant du FPS
const FLY_SPEED = 150; // cm/s
const GRAVITY = 981; // cm/s²
const ORIGIN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const IDLE_FEEDER_ANIMS = ['Robin_Bird_Eat', 'Robin_Bird_Eat2', 'Robin_Bird_Eat3', 'Robin_Bird_Idle', 'Robin_Bird_Call', 'Robin_Bird_Call2'] as const;
const IDLE_PERCH_ANIMS = ['Robin_Bird_Idle', 'Robin_Bird_Idle2', 'Robin_Bird_Call', 'Robin_Bird_Call2'] as const;
const EAT_ANIMS = ['Robin_Bird_Eat', 'Robin_Bird_Eat2', 'Robin_Bird_Eat3'] as const;
const FORAGE_AFTER_PECK: readonly ForagePhase[] = ['walk', 'hop', 'observe', 'backstep'];
const FORAGE_DEFAULT_PHASES: readonly ForagePhase[] = ['walk', 'hop', 'peck', 'peck', 'observe', 'call'];

// Module-level scratch objects (single Robin instance, zero per-frame allocations)
const _tmpBirdDir = new THREE.Vector3();
const _tmpNegDir = new THREE.Vector3();
const _tmpHeadPos = new THREE.Vector3();
const _tmpBeakPos = new THREE.Vector3();
const _tmpSourceBasis = new THREE.Matrix4();
const _tmpTargetBasis = new THREE.Matrix4();
const _tmpSourceRotation = new THREE.Quaternion();
const _tmpStrideMat = new THREE.Matrix4();
const _tmpStrideStart = new THREE.Vector3();
const _tmpStrideEnd = new THREE.Vector3();

type ForagePhase = 'observe' | 'walk' | 'hop' | 'peck' | 'call' | 'backstep' | 'startled';
type ForageState = {
  phase: ForagePhase;
  remaining: number;
  elapsed: number;
  duration: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  step: BirdPerch | null;
  pecks: number;
};

type AIState = {
  state: 'waiting' | 'idle' | 'flying' | 'foraging';
  forage: ForageState | null;
  nextVisitForage: boolean;
  perch: BirdPerch | null;
  groundedFeet: BirdFootPose | null;
  targetPos: THREE.Vector3;
  timer: number;
};

export function RobinBird({
  isPreview = false,
  previewAnim = '',
  showSkeletonPreview = false,
  onSize,
}: {
  isPreview?: boolean;
  previewAnim?: string;
  showSkeletonPreview?: boolean;
  onSize?: (size: THREE.Vector3) => void;
}) {
  const { scene, animations } = useGLTFClone(GLB_PATH);
  const clipMap = useMemo(() => new Map(animations.map(clip => [clip.name, clip])), [animations]);
  const { invalidate, scene: world } = useThree();
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const modelRef = useRef<THREE.Group>(null);
  const driver = useRef(new SubjectDriver('robin'));
  const footContact = useRef<RobinFootContact | null>(null);
  const strideRef = useRef(0);
  const cameraWasNear = useRef(false);
  const landingRotation = useRef(new THREE.Quaternion());
  const currentAction = useRef<THREE.AnimationAction | null>(null);
  const headRef = useRef<THREE.Object3D | null>(null);
  const beakRef = useRef<THREE.Object3D | null>(null);
  const lastPerchRef = useRef<BirdPerch | null>(null);
  const lastPerchMatrix = useRef(new THREE.Matrix4());
  const perchResolveCooldown = useRef(0);
  const takeOffRef = useRef<() => void>(() => {});

  const aiStateRef = useRef<AIState>({
    state: 'waiting',
    forage: null,
    nextVisitForage: true,
    perch: null,
    groundedFeet: null,
    targetPos: new THREE.Vector3(),
    timer: 2.0,
  });

  function getClip(name: string): THREE.AnimationClip {
    const clip = clipMap.get(name);
    if (!clip) throw new Error(`Animation Robin manquante : ${name}`);
    return clip;
  }

  function playAnimation(name: string, once = false, speed = 1) {
    const next = mixerRef.current!.clipAction(getClip(name));
    const previous = currentAction.current;
    if (previous === next && !once && next.loop === THREE.LoopRepeat && next.isRunning() && next.timeScale === speed) return;
    next.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 0 : Infinity)
      .setEffectiveTimeScale(speed).setEffectiveWeight(1).play();
    next.clampWhenFinished = once;
    if (previous && previous !== next) next.crossFadeFrom(previous, ANIMATION_FADE, false);
    currentAction.current = next;
  }

  function faceGroundDirection(direction: THREE.Vector3) {
    const model = modelRef.current!;
    headRef.current!.getWorldPosition(_tmpHeadPos);
    beakRef.current!.getWorldPosition(_tmpBeakPos);
    model.worldToLocal(_tmpHeadPos);
    model.worldToLocal(_tmpBeakPos);
    _tmpBeakPos.sub(_tmpHeadPos);
    _tmpBeakPos.y = 0;
    if (_tmpBeakPos.lengthSq() === 0) throw new Error('Robin : direction au sol nulle');
    _tmpSourceBasis.lookAt(ORIGIN, _tmpBeakPos.normalize().negate(), UP);
    _tmpTargetBasis.lookAt(ORIGIN, _tmpNegDir.copy(direction).negate(), UP);
    _tmpSourceRotation.setFromRotationMatrix(_tmpSourceBasis).invert();
    model.quaternion.setFromRotationMatrix(_tmpTargetBasis).multiply(_tmpSourceRotation);
  }

  function takeOff() {
    const ai = aiStateRef.current;
    const next = (ai.nextVisitForage ? chooseBirdForagePerch(world, ai.groundedFeet!) : null)
      ?? chooseBirdPerch(world, ai.groundedFeet!, ai.perch);
    if (!next) return;
    ai.nextVisitForage = !next.forageWall;
    ai.perch = next;
    resolveBirdPerch(next, world, ai.groundedFeet!, ai.targetPos, landingRotation.current);
    ai.state = 'flying';
    ai.forage = null;
    playAnimation('Robin_Bird_Fly');
  }
  takeOffRef.current = takeOff;

  function startForagePhase(phase: ForagePhase) {
    const ai = aiStateRef.current, forage = ai.forage!, model = modelRef.current!;
    forage.phase = phase;
    forage.elapsed = 0;
    forage.step = null;
    let animation: string;
    if (phase === 'walk' || phase === 'hop' || phase === 'backstep') {
      headRef.current!.getWorldPosition(_tmpHeadPos);
      beakRef.current!.getWorldPosition(_tmpBeakPos);
      _tmpBirdDir.subVectors(_tmpBeakPos, _tmpHeadPos);
      _tmpBirdDir.y = 0;
      _tmpBirdDir.normalize();
      if (phase === 'backstep') _tmpBirdDir.negate();
      else _tmpBirdDir.applyAxisAngle(UP, (Math.random() - 0.5) * Math.PI);
      const cycles = phase === 'walk' ? 1 + Math.floor(Math.random() * 3) : 1;
      const step = birdGroundStep(ai.perch!, world, ai.groundedFeet!, model.position, _tmpBirdDir, strideRef.current * cycles);
      if (!step) { startForagePhase('observe'); return; }
      forage.step = step;
      forage.from.copy(model.position);
      resolveBirdPerch(step, world, ai.groundedFeet!, forage.to, landingRotation.current);
      animation = phase === 'backstep' ? 'Robin_Bird_WalkBack' : 'Robin_Bird_Walk';
      const duration = getClip(animation).duration;
      // A small, closed-wing hop follows a ballistic arc (cm, seconds).
      forage.duration = phase === 'hop' ? 2 * Math.sqrt(2 * (ROBIN_HEIGHT / 4) / GRAVITY) : duration * cycles;
      playAnimation(animation, phase === 'hop', phase === 'hop' ? duration / forage.duration : 1);
      return;
    }
    if (phase === 'peck') animation = EAT_ANIMS[forage.pecks++ % EAT_ANIMS.length];
    else if (phase === 'call') animation = Math.random() < 0.5 ? 'Robin_Bird_Call' : 'Robin_Bird_Call2';
    else if (phase === 'startled') animation = 'Robin_Bird_Hit';
    else animation = Math.random() < 0.5 ? 'Robin_Bird_Idle' : 'Robin_Bird_Idle2';
    forage.duration = getClip(animation).duration;
    playAnimation(animation, true);
  }

  const showSkeletonGlobal = useSceneStore(s => s.layers.skeleton);
  const showSkeleton = isPreview ? showSkeletonPreview : showSkeletonGlobal;
  useHelper(showSkeleton ? (modelRef as unknown as React.RefObject<THREE.Object3D>) : null, THREE.SkeletonHelper);

  useLayoutEffect(() => {
    scene.scale.set(1, 1, 1);
    scene.position.set(0, 0, 0);
    scene.rotation.set(0, 0, 0);

    headRef.current = scene.getObjectByName('Head_011') ?? null;
    beakRef.current = scene.getObjectByName('Beak_012') ?? null;
    if (!headRef.current || !beakRef.current) throw new Error('Robin : os de tête/bec manquants');

    const box = glbLocalBBox(scene);
    const size = box.getSize(_tmpHeadPos);

    if (size.y <= 0) throw new Error('Robin : hauteur du modèle invalide');
    scene.scale.setScalar(ROBIN_HEIGHT / size.y);
    const scaledBox = glbLocalBBox(scene);
    scene.position.set(0, -scaledBox.min.y, 0);
    onSize?.(scaledBox.getSize(new THREE.Vector3()));

    scene.traverse(c => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = isPreview;
      m.receiveShadow = true;
      if (m.geometry) {
        m.geometry.computeBoundingBox();
        m.geometry.computeBoundingSphere();
        enableAnimatedFrustumCulling(m);
      }
      if (m.material) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.metalness = 0;
        mat.roughness = 0.8;
        mat.transparent = false;
        mat.alphaTest = 0;
        mat.depthWrite = true;
      }
    });

    if (animations.length > 0) {
      const mixer = new THREE.AnimationMixer(scene);
      mixerRef.current = mixer;
      const targetAnimName = isPreview && previewAnim ? previewAnim : 'Robin_Bird_Idle';
      const clip = clipMap.get(targetAnimName) ?? animations[0];
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.reset().play();
      currentAction.current = action;
      mixer.update(0);
    }

    if (modelRef.current && !isPreview) {
      modelRef.current.rotation.reorder('YXZ');
      footContact.current = new RobinFootContact(scene);
      const ai = aiStateRef.current;
      ai.state = 'waiting';
      ai.forage = null;
      ai.nextVisitForage = true;
      ai.perch = null;
      ai.groundedFeet = footContact.current.ground(modelRef.current, scene);
      const root = scene.getObjectByName('Root_06');
      const walk = clipMap.get('Robin_Bird_Walk');
      const track = walk?.tracks.find(t => t.name === 'Root_06.position');
      if (!root?.parent || !track) throw new Error('Robin : déplacement de marche manquant');
      scene.updateMatrixWorld(true);
      _tmpStrideStart.fromArray(track.values, 0);
      _tmpStrideEnd.fromArray(track.values, track.values.length - 3);
      _tmpStrideMat.copy(root.parent.matrixWorld).setPosition(0, 0, 0);
      strideRef.current = _tmpStrideEnd.sub(_tmpStrideStart).applyMatrix4(_tmpStrideMat).length();
      if (strideRef.current <= 0) throw new Error('Robin : pas de marche nul');
      modelRef.current.visible = false;
    }

    invalidate();

    return () => {
      if (!isPreview) {
        driver.current.dispose();
        delete cameraState.positions['robin'];
      }
      mixerRef.current?.stopAllAction();
      mixerRef.current?.uncacheRoot(scene);
      currentAction.current = null;
    };
  }, [scene, animations, clipMap, isPreview, previewAnim, invalidate, onSize]);

  // Listener événements de l'UI (Menu Hover)
  useEffect(() => {
    if (isPreview) return;
    const handler = (e: Event) => {
      const { key } = (e as CustomEvent).detail as { key: string };
      if (key === 'robin-bird-replay') {
        const ai = aiStateRef.current;
        if (ai.state === 'flying') ai.perch = null;
        if (ai.state === 'foraging') takeOffRef.current();
        ai.timer = 0;
      }
    };
    document.addEventListener('furniture-toggle', handler);
    return () => document.removeEventListener('furniture-toggle', handler);
  }, [isPreview]);

  // Boucle de jeu (IA & Animation)
  useFrame((state, delta) => {
    if (isAppIdle() || !modelRef.current || !mixerRef.current) return;
    if (isPreview) {
      const targetAnimName = previewAnim || 'Robin_Bird_Idle';
      const clip = clipMap.get(targetAnimName) ?? animations[0];
      if (clip && clip.duration > 0) {
        updateClipPreview(mixerRef.current, clip, delta, 'Robin');
      }
      invalidate();
      return;
    }
    mixerRef.current.update(delta);

    const ai = aiStateRef.current;
    const model = modelRef.current;
    const feet = ai.groundedFeet!;
    driver.current.step(model, delta, FLY_SPEED, cameraState.subjectViews.robin?.radius);
    if (driver.current.active) {
      ai.perch = null;
      ai.forage = null;
      ai.state = 'flying';
      playAnimation('Robin_Bird_Fly');
      invalidate();
      return;
    }
    if (driver.current.resumed) takeOff();

    if (ai.state === 'waiting') {
      ai.perch = chooseBirdPerch(world, feet, null, 'feeder');
      if (!ai.perch) return; // Suspense may still be mounting the garden surfaces.
      if (!resolveBirdPerch(ai.perch, world, feet, ai.targetPos, landingRotation.current)) return;
      model.position.copy(ai.targetPos);
      model.quaternion.copy(landingRotation.current);
      model.visible = true;
      ai.timer = 2;
      playAnimation(ai.perch.descriptor.kind === 'feeder' ? 'Robin_Bird_Eat' : 'Robin_Bird_Idle');
      ai.state = 'idle';
    }

    let available = false;
    if (ai.perch && supportIsAvailable(ai.perch.support, world)) {
      perchResolveCooldown.current -= delta;
      const needsResolve =
        ai.perch !== lastPerchRef.current ||
        !ai.perch.mesh.matrixWorld.equals(lastPerchMatrix.current) ||
        perchResolveCooldown.current <= 0;
      if (needsResolve) {
        available = resolveBirdPerch(ai.perch, world, feet, ai.targetPos, landingRotation.current);
        if (available) {
          lastPerchRef.current = ai.perch;
          lastPerchMatrix.current.copy(ai.perch.mesh.matrixWorld);
          perchResolveCooldown.current = 0.35;
        }
      } else {
        available = true;
      }
    }
    if (!available) {
      lastPerchRef.current = null;
      const next = chooseBirdPerch(world, feet, ai.perch);
      if (!next) {
        model.visible = false;
        ai.state = 'waiting';
        delete cameraState.positions['robin'];
        return;
      }
      ai.perch = next;
      resolveBirdPerch(next, world, feet, ai.targetPos, landingRotation.current);
      ai.state = 'flying';
      playAnimation('Robin_Bird_Fly');
    }

    if (ai.state === 'idle') {
      model.position.copy(ai.targetPos);
      model.quaternion.copy(landingRotation.current);
      footContact.current!.ground(model, scene);
      ai.timer -= delta;
      if (ai.timer <= 0) {
        takeOff();
      } else if (Math.random() < 1 - Math.exp(-IDLE_CHANGE_RATE * delta)) {
        const list = ai.perch!.descriptor.kind === 'feeder' ? IDLE_FEEDER_ANIMS : IDLE_PERCH_ANIMS;
        playAnimation(list[Math.floor(Math.random() * list.length)]);
      }
    } else if (ai.state === 'foraging') {
      const forage = ai.forage!;
      forage.remaining -= delta;
      forage.elapsed = Math.min(forage.elapsed + delta, forage.duration);
      const near = cameraState.subjectTarget !== 'robin' && state.camera.position.distanceTo(model.position) < feet.radius * 3;
      if (near && !cameraWasNear.current && forage.phase !== 'hop') startForagePhase('startled');
      cameraWasNear.current = near && forage.phase !== 'hop';
      if (forage.step) {
        _tmpBirdDir.subVectors(forage.to, forage.from);
        _tmpBirdDir.y = 0;
        _tmpBirdDir.normalize();
        if (forage.phase === 'backstep') _tmpBirdDir.negate();
        faceGroundDirection(_tmpBirdDir);
        model.position.lerpVectors(forage.from, forage.to, forage.elapsed / forage.duration);
        if (forage.phase === 'hop') model.position.y += GRAVITY * forage.elapsed * (forage.duration - forage.elapsed) / 2;
      }
      footContact.current!.ground(model, scene);
      if (forage.elapsed >= forage.duration) {
        if (forage.step) {
          ai.perch = forage.step;
          model.position.copy(forage.to);
          if (ai.perch.descriptor.id === 'garden-ground') stampBirdTracks(model, feet);
        }
        if (forage.remaining <= 0) takeOff();
        else if (forage.phase === 'startled') startForagePhase('backstep');
        else {
          const phases = forage.phase === 'peck' ? FORAGE_AFTER_PECK : FORAGE_DEFAULT_PHASES;
          startForagePhase(phases[Math.floor(Math.random() * phases.length)]);
        }
      }
    } else if (ai.state === 'flying') {
      const step = FLY_SPEED * delta;
      const dist = model.position.distanceTo(ai.targetPos);
      if (dist <= step) {
        model.position.copy(ai.targetPos);
        model.quaternion.copy(landingRotation.current);
        ai.state = 'idle';
        const isAtFeeder = ai.perch!.descriptor.kind === 'feeder';
        ai.timer = isAtFeeder ? 5 + Math.random() * 5 : 3 + Math.random() * 5;
        playAnimation(isAtFeeder ? 'Robin_Bird_Eat' : 'Robin_Bird_Idle');
        footContact.current!.ground(model, scene);
        if (ai.perch!.descriptor.id === 'garden-ground') stampBirdTracks(model, feet);
        if (ai.perch!.descriptor.kind === 'ground') {
          ai.state = 'foraging';
          ai.forage = {
            phase: 'observe',
            remaining: 20 + Math.random() * 20,
            elapsed: 0,
            duration: 0,
            from: model.position.clone(),
            to: model.position.clone(),
            step: null,
            pecks: 0,
          };
          startForagePhase('observe');
        }
        appLog('robin', `Se pose : ${ai.perch!.descriptor.id}`);
      } else {
        _tmpBirdDir.subVectors(ai.targetPos, model.position).normalize();
        model.position.addScaledVector(_tmpBirdDir, step);
        // Use the animated head-to-beak direction, including animation crossfades.
        headRef.current!.getWorldPosition(_tmpHeadPos);
        beakRef.current!.getWorldPosition(_tmpBeakPos);
        model.worldToLocal(_tmpHeadPos);
        model.worldToLocal(_tmpBeakPos);
        _tmpBeakPos.sub(_tmpHeadPos).normalize();
        if (_tmpBeakPos.lengthSq() === 0) throw new Error('Robin : direction du bec nulle');
        _tmpSourceBasis.lookAt(ORIGIN, _tmpBeakPos.negate(), UP);
        _tmpTargetBasis.lookAt(ORIGIN, _tmpNegDir.copy(_tmpBirdDir).negate(), UP);
        _tmpSourceRotation.setFromRotationMatrix(_tmpSourceBasis).invert();
        model.quaternion.setFromRotationMatrix(_tmpTargetBasis).multiply(_tmpSourceRotation);
      }
    }

    const pos = (cameraState.positions['robin'] ??= { x: 0, y: 0, z: 0, yaw: 0 });
    pos.x = model.position.x;
    pos.y = model.position.y;
    pos.z = model.position.z;
    pos.yaw = model.rotation.y;
    invalidate();
  });

  useAnimalCamera('robin', modelRef, scene, isPreview, 'Head_011', 'Beak_012', ['L_Eye_016', 'R_Eye_024']);

  return (
    <group ref={modelRef}>
      <BlobShadow size={[12, 12]} groundY opacity={0.3} />
      <primitive object={scene} />
    </group>
  );
}
