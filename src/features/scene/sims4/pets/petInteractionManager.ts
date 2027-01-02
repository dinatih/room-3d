import { Quaternion, Vector3, type AnimationClip } from 'three';
import { appLog } from '@/appLog';
import { BATHTUB } from '../../bathtubData';
import { dogFeedingStation } from '../../items/dogBowlData';
import { getObjectDefinition } from '../objects/definitionManager';
import { GARDEN_SOFAS, GARDEN_SOFA_SEAT_Y } from '../postures/seating';
import type { SimId } from '../autonomy/simInfo';
import {
  loadPetInteractionsCatalog,
  resolveInteractionSteps,
  type PetInteractionContext,
  type PetInteractionPair,
  type PetInteractionPrefix,
  type PetSoloClip,
} from './petInteractionsCatalog';
import { loadRawPetClip } from './petClipCache';

export type PetActorId = 'ushiro' | 'ulotte';

export interface PetActorState {
  id: PetActorId;
  label: string;
  modelPath: string;
  getPose: () => { x: number; y: number; z: number; yaw: number } | null;
}

export interface SimPetHandle {
  id: SimId;
  getPose: () => { x: number; y: number; z: number; yaw: number } | null;
  getBoneWorldPose: (boneName: string) => { position: Vector3; quaternion: Quaternion } | null;
}

export type PetSessionMode = 'sim_pet' | 'pet_pet' | 'pet_solo' | 'sim_solo';
export type PetSessionPhase = 'loading' | 'approaching' | 'playing';

export interface PetInteractionSession {
  id: number;
  mode: PetSessionMode;
  interactionId: string;
  label: string;
  context: PetInteractionContext;
  prefix: PetInteractionPrefix;
  phase: PetSessionPhase;
  simId?: SimId;
  /** Primary anchor actor (Y for a2al / al2al, X for al2a). */
  petAId?: PetActorId;
  /** Secondary pet actor for dog↔dog (al2al). */
  petBId?: PetActorId;
  /** Anchor pose locked when approaching begins. */
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  anchorYaw: number;
  /** Partner target pose computed from native clip initial_position / initial_rotation. */
  partnerX: number;
  partnerY: number;
  partnerZ: number;
  partnerYaw: number;
  spacingCm: number;
  /** Carry state derived strictly from native clip parent_events. */
  carried: boolean;
  carryBoneName: string | null;
  /** Which role each actor plays (x or y). */
  simRole?: 'x' | 'y';
  petARole?: 'x' | 'y';
  petBRole?: 'x' | 'y';
  steps: PetInteractionPair[];
  soloClip?: PetSoloClip;
  stepIndex: number;
  stepTime: number;
  loadedClipsX: AnimationClip[];
  loadedClipsY: AnimationClip[];
  /** Signals per-actor playback initialization for current step. */
  startedStepFor: Set<string>;
  /** Arrival flags for approaching actors. */
  simArrived: boolean;
  petBArrived: boolean;
  error?: string;
}

/**
 * Compute the partner's world position and yaw from the native Sims 4 clip
 * header (`spacingCm`, `initPosX`, `initYawX`, `initYawY`).
 */
export function computeNativePartnerPose(
  anchor: { x: number; y: number; z: number; yaw: number },
  spacingCm: number,
  step?: Pick<PetInteractionPair, 'initPosX' | 'initYawX' | 'initYawY'>,
): { x: number; z: number; yaw: number } {
  const dist = spacingCm > 0 ? spacingCm : (step ? Math.hypot(step.initPosX[0], step.initPosX[2]) * 100 : 0);
  const localX = step ? step.initPosX[0] * 100 : 0;
  const localZ = step && Math.abs(step.initPosX[2]) > 0.001 ? Math.abs(step.initPosX[2]) * 100 : dist;
  const sin = Math.sin(anchor.yaw);
  const cos = Math.cos(anchor.yaw);
  return {
    x: anchor.x + sin * localZ + cos * localX,
    z: anchor.z + cos * localZ - sin * localX,
    yaw: anchor.yaw + Math.PI,
  };
}

class PetInteractionManager {
  private serial = 0;
  private actors = new Map<PetActorId, PetActorState>();
  private sims = new Map<SimId, SimPetHandle>();
  private sessions = new Map<number, PetInteractionSession>();
  private listeners = new Set<() => void>();

  registerSim(handle: SimPetHandle): () => void {
    this.sims.set(handle.id, handle);
    return () => {
      if (this.sims.get(handle.id) === handle) this.sims.delete(handle.id);
    };
  }

  /**
   * Resolve native world anchor/partner transforms for furniture-bound contexts
   * (bathtub-garden, garden sofas) directly from scene object definitions and
   * clip header initial_position / initial_rotation.
   */
  private resolveContextPlacement(
    context: PetInteractionContext,
    petPose: { x: number; y: number; z: number; yaw: number },
    spacingCm: number,
    firstStep: PetInteractionPair,
  ): { anchorX: number; anchorY: number; anchorZ: number; anchorYaw: number; partnerX: number; partnerY: number; partnerZ: number; partnerYaw: number } {
    if (context === 'bathtub') {
      const tubYaw = BATHTUB.rotation[1];
      const sin = Math.sin(tubYaw);
      const cos = Math.cos(tubYaw);
      // Native offset of Sim X and dog Y in bathtub frame (meters -> cm).
      const lx = firstStep.initPosX[0] * 100;
      const lz = firstStep.initPosX[2] * 100;
      const anchorX = BATHTUB.position[0];
      const anchorZ = BATHTUB.position[2];
      return {
        anchorX,
        anchorY: BATHTUB.floorHeight,
        anchorZ,
        anchorYaw: tubYaw,
        partnerX: anchorX + sin * lz + cos * lx,
        partnerY: BATHTUB.position[1],
        partnerZ: anchorZ + cos * lz - sin * lx,
        partnerYaw: tubYaw + Math.PI,
      };
    }
    if (context === 'sofa') {
      let best: { x: number; z: number; yaw: number; distSq: number } | null = null;
      for (const sofaId of GARDEN_SOFAS) {
        const def = getObjectDefinition(sofaId);
        if (!def) continue;
        for (const slot of def.slots) {
          if (!slot.slotId.startsWith('seat-') || !slot.offset) continue;
          const dSq = (slot.offset[0] - petPose.x) ** 2 + (slot.offset[2] - petPose.z) ** 2;
          if (!best || dSq < best.distSq) {
            best = { x: slot.offset[0], z: slot.offset[2], yaw: slot.rotY ?? 0, distSq: dSq };
          }
        }
      }
      if (best) {
        return {
          anchorX: best.x,
          anchorY: GARDEN_SOFA_SEAT_Y,
          anchorZ: best.z,
          anchorYaw: best.yaw,
          partnerX: best.x,
          partnerY: 0,
          partnerZ: best.z,
          partnerYaw: best.yaw,
        };
      }
    }
    const partner = computeNativePartnerPose(petPose, spacingCm, firstStep);
    return {
      anchorX: petPose.x,
      anchorY: petPose.y,
      anchorZ: petPose.z,
      anchorYaw: petPose.yaw,
      partnerX: partner.x,
      partnerY: 0,
      partnerZ: partner.z,
      partnerYaw: partner.yaw,
    };
  }

  /** Return world pose of the Sim's carry bone while a native parent_event keeps the pet attached. */
  getCarryBonePose(session: PetInteractionSession): { position: Vector3; quaternion: Quaternion } | null {
    if (!session.carried || !session.simId || !session.carryBoneName) return null;
    const sim = this.sims.get(session.simId);
    if (!sim) return null;
    return sim.getBoneWorldPose(session.carryBoneName);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  registerPet(actor: PetActorState): () => void {
    this.actors.set(actor.id, actor);
    return () => {
      this.cancelForActor(actor.id);
      this.actors.delete(actor.id);
    };
  }

  getPet(id: PetActorId): PetActorState | undefined {
    return this.actors.get(id);
  }

  listPets(): PetActorState[] {
    return [...this.actors.values()];
  }

  getOtherPet(id: PetActorId): PetActorId | null {
    for (const candidate of this.actors.keys()) {
      if (candidate !== id) return candidate;
    }
    return null;
  }

  getSessionForPet(petId: PetActorId): PetInteractionSession | null {
    for (const session of this.sessions.values()) {
      if (session.petAId === petId || session.petBId === petId) return session;
    }
    return null;
  }

  getSessionForSim(simId: SimId): PetInteractionSession | null {
    for (const session of this.sessions.values()) {
      if (session.simId === simId) return session;
    }
    return null;
  }

  getActiveSessions(): PetInteractionSession[] {
    return [...this.sessions.values()];
  }

  cancelSession(sessionId: number): void {
    if (this.sessions.delete(sessionId)) this.emit();
  }

  cancelForActor(actorId: string): void {
    let changed = false;
    for (const [id, session] of this.sessions) {
      if (session.simId === actorId || session.petAId === actorId || session.petBId === actorId) {
        this.sessions.delete(id);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  cancelAll(): void {
    if (!this.sessions.size) return;
    this.sessions.clear();
    this.emit();
  }

  async startPairOrSequence(opts: {
    interactionId: string;
    petAId: PetActorId;
    simId?: SimId;
    petBId?: PetActorId;
  }): Promise<PetInteractionSession | null> {
    const petA = this.actors.get(opts.petAId);
    if (!petA) throw new Error(`Animal introuvable : ${opts.petAId}`);
    const poseA = petA.getPose();
    if (!poseA) throw new Error(`Pose indisponible pour ${opts.petAId}`);

    const catalog = await loadPetInteractionsCatalog();
    const resolved = resolveInteractionSteps(catalog, opts.interactionId);
    if (!resolved) throw new Error(`Interaction animale inconnue : ${opts.interactionId}`);

    const isDog2Dog = resolved.prefix === 'al2al';
    const petBId = isDog2Dog ? (opts.petBId ?? this.getOtherPet(opts.petAId) ?? undefined) : undefined;
    if (isDog2Dog && !petBId) {
      appLog(opts.petAId, `⚠️ Aucun second chien disponible pour « ${resolved.label} ».`);
      return null;
    }
    if (!isDog2Dog && !opts.simId) {
      throw new Error(`Un Sim est requis pour « ${resolved.label} ».`);
    }

    // Release any previous session involving these participants.
    this.cancelForActor(opts.petAId);
    if (petBId) this.cancelForActor(petBId);
    if (opts.simId) this.cancelForActor(opts.simId);

    const firstStep = resolved.steps[0];
    const spacingCm = resolved.spacingCm > 0 ? resolved.spacingCm : firstStep.spacingCm;
    const placement = this.resolveContextPlacement(resolved.context, poseA, spacingCm, firstStep);
    const isAl2a = resolved.prefix === 'al2a';

    const session: PetInteractionSession = {
      id: ++this.serial,
      mode: isDog2Dog ? 'pet_pet' : 'sim_pet',
      interactionId: opts.interactionId,
      label: resolved.label,
      context: resolved.context,
      prefix: resolved.prefix,
      phase: 'loading',
      simId: isDog2Dog ? undefined : opts.simId,
      petAId: opts.petAId,
      petBId,
      anchorX: placement.anchorX,
      anchorY: placement.anchorY,
      anchorZ: placement.anchorZ,
      anchorYaw: placement.anchorYaw,
      partnerX: placement.partnerX,
      partnerY: placement.partnerY,
      partnerZ: placement.partnerZ,
      partnerYaw: placement.partnerYaw,
      spacingCm,
      carried: false,
      carryBoneName: null,
      simRole: isDog2Dog ? undefined : (isAl2a ? 'y' : 'x'),
      petARole: isDog2Dog ? 'y' : (isAl2a ? 'x' : 'y'),
      petBRole: isDog2Dog ? 'x' : undefined,
      steps: resolved.steps,
      stepIndex: 0,
      stepTime: 0,
      loadedClipsX: [],
      loadedClipsY: [],
      startedStepFor: new Set(),
      simArrived: isDog2Dog,
      petBArrived: !isDog2Dog,
    };

    this.sessions.set(session.id, session);
    this.emit();

    try {
      const [clipsX, clipsY] = await Promise.all([
        Promise.all(resolved.steps.map(step => loadRawPetClip(step.clipX, step.rigX))),
        Promise.all(resolved.steps.map(step => loadRawPetClip(step.clipY, step.rigY))),
      ]);
      // Make sure the session wasn't cancelled while loading.
      if (this.sessions.get(session.id) !== session) return null;
      session.loadedClipsX = clipsX;
      session.loadedClipsY = clipsY;
      session.phase = 'approaching';
      appLog(opts.petAId, `🐾 ${resolved.label}${petBId ? ` avec ${this.actors.get(petBId)?.label ?? petBId}` : ''}`);
      this.emit();
      return session;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      session.error = message;
      appLog(opts.petAId, `❌ Échec chargement « ${resolved.label} » : ${message}`);
      this.cancelSession(session.id);
      throw err;
    }
  }

  async startDogSoloClip(petId: PetActorId, clip: PetSoloClip): Promise<PetInteractionSession | null> {
    const pet = this.actors.get(petId);
    if (!pet) throw new Error(`Animal introuvable : ${petId}`);
    const pose = pet.getPose();
    if (!pose) throw new Error(`Pose indisponible pour ${petId}`);

    this.cancelForActor(petId);
    const session: PetInteractionSession = {
      id: ++this.serial,
      mode: 'pet_solo',
      interactionId: clip.id,
      label: clip.label,
      context: 'ground',
      prefix: 'al2a',
      phase: 'loading',
      petAId: petId,
      anchorX: pose.x,
      anchorY: pose.y,
      anchorZ: pose.z,
      anchorYaw: pose.yaw,
      partnerX: pose.x,
      partnerY: pose.y,
      partnerZ: pose.z,
      partnerYaw: pose.yaw,
      spacingCm: 0,
      carried: false,
      carryBoneName: null,
      petARole: 'x',
      steps: [],
      soloClip: clip,
      stepIndex: 0,
      stepTime: 0,
      loadedClipsX: [],
      loadedClipsY: [],
      startedStepFor: new Set(),
      simArrived: true,
      petBArrived: true,
    };
    this.sessions.set(session.id, session);
    this.emit();

    try {
      const raw = await loadRawPetClip(clip.clip, clip.rig);
      if (this.sessions.get(session.id) !== session) return null;
      session.loadedClipsX = [raw];
      session.phase = 'playing';
      appLog(petId, `🐾 ${clip.label}`);
      this.emit();
      return session;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      appLog(petId, `❌ Échec chargement « ${clip.label} » : ${message}`);
      this.cancelSession(session.id);
      throw err;
    }
  }

  async startSimSoloClip(simId: SimId, clip: PetSoloClip): Promise<PetInteractionSession | null> {
    this.cancelForActor(simId);
    // Anchor Sim-solo pet bowl fill directly to the real feeding station when present.
    const isBowlFill = clip.sourceCategory === 'petfoodbowl' && dogFeedingStation.position;
    const anchorX = isBowlFill ? dogFeedingStation.position!.x : 0;
    const anchorZ = isBowlFill ? dogFeedingStation.position!.z : 0;
    const session: PetInteractionSession = {
      id: ++this.serial,
      mode: 'sim_solo',
      interactionId: clip.id,
      label: clip.label,
      context: 'ground',
      prefix: 'a2al',
      phase: 'loading',
      simId,
      anchorX,
      anchorY: 0,
      anchorZ,
      anchorYaw: 0,
      partnerX: anchorX,
      partnerY: 0,
      partnerZ: isBowlFill ? anchorZ + 55 : anchorZ,
      partnerYaw: isBowlFill ? Math.PI : 0,
      spacingCm: 0,
      carried: false,
      carryBoneName: null,
      simRole: 'x',
      steps: [],
      soloClip: clip,
      stepIndex: 0,
      stepTime: 0,
      loadedClipsX: [],
      loadedClipsY: [],
      startedStepFor: new Set(),
      simArrived: true,
      petBArrived: true,
    };
    this.sessions.set(session.id, session);
    this.emit();
    try {
      const raw = await loadRawPetClip(clip.clip, 'auRig');
      if (this.sessions.get(session.id) !== session) return null;
      session.loadedClipsX = [raw];
      session.phase = 'playing';
      appLog(simId, `🐾 ${clip.label}`);
      this.emit();
      return session;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      appLog(simId, `❌ Échec chargement « ${clip.label} » : ${message}`);
      this.cancelSession(session.id);
      throw err;
    }
  }

  markArrived(session: PetInteractionSession, role: 'sim' | 'petB'): void {
    if (this.sessions.get(session.id) !== session) return;
    if (role === 'sim') session.simArrived = true;
    if (role === 'petB') session.petBArrived = true;
    if (session.simArrived && session.petBArrived && session.phase === 'approaching') {
      session.phase = 'playing';
      session.stepIndex = 0;
      session.stepTime = 0;
      session.startedStepFor.clear();
      this.emit();
    }
  }

  /** Called by the session's primary clock owner (petA, or sim for sim_solo). */
  advance(session: PetInteractionSession, delta: number): boolean {
    if (this.sessions.get(session.id) !== session || session.phase !== 'playing') return false;
    session.stepTime += delta;
    if (session.mode === 'pet_solo' || session.mode === 'sim_solo') {
      const duration = session.loadedClipsX[0]?.duration ?? session.soloClip?.duration ?? 0;
      if (session.stepTime >= duration) {
        this.cancelSession(session.id);
        return true;
      }
      return false;
    }
    const step = session.steps[session.stepIndex];
    // Apply native parent_events strictly for pet-actor carry/transfer contexts.
    if (step?.parentEvents?.length && (session.context === 'carry' || session.context === 'sofa' || session.context === 'bathtub')) {
      for (const ev of step.parentEvents) {
        if (session.stepTime >= ev.time) {
          if (ev.action === 'attach' && ev.bone) {
            session.carried = true;
            session.carryBoneName = ev.bone;
          } else if (ev.action === 'detach') {
            session.carried = false;
            session.carryBoneName = null;
          }
        }
      }
    }
    const clipX = session.loadedClipsX[session.stepIndex];
    const clipY = session.loadedClipsY[session.stepIndex];
    const duration = Math.max(clipX?.duration ?? 0, clipY?.duration ?? 0, step?.duration ?? 0);
    if (session.stepTime >= duration) {
      if (session.stepIndex + 1 < session.steps.length) {
        session.stepIndex += 1;
        session.stepTime = 0;
        session.startedStepFor.clear();
        this.emit();
      } else {
        session.carried = false;
        session.carryBoneName = null;
        this.cancelSession(session.id);
        return true;
      }
    }
    return false;
  }

  getActiveRawClip(session: PetInteractionSession, role: 'x' | 'y'): AnimationClip | undefined {
    if (session.mode === 'pet_solo' || session.mode === 'sim_solo') return session.loadedClipsX[0];
    return role === 'x' ? session.loadedClipsX[session.stepIndex] : session.loadedClipsY[session.stepIndex];
  }
}

export const petInteractionManager = new PetInteractionManager();
