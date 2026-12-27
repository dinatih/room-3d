/**
 * Shared TypeScript contracts mirroring The Sims 4 tuning & runtime concepts
 * (OutfitCategory, ASM state graph, SuperInteraction) for future mod parity.
 */

export type OutfitCategory = 'EVERYDAY' | 'SLEEP' | 'BATHING' | 'UNDERWEAR' | 'NUDE';

export const OUTFIT_LABELS: Record<OutfitCategory, string> = {
  EVERYDAY: 'Quotidien',
  SLEEP: 'Pyjama',
  BATHING: 'Maillot de bain',
  UNDERWEAR: 'Sous-vêtements',
  NUDE: 'Nu (nudiste)',
};

export type InteractionAvailability = 'ready' | 'missing_prop' | 'missing_outfit' | 'missing_animation';

export interface AsmStateNode<TRole extends string> {
  id: string;
  roles: Record<TRole, { clip: string }>;
  durationSeconds: number;
  loop: boolean;
  next?: string;
  branches?: Record<string, string>;
  mirrored?: boolean;
  outfitChange?: OutfitCategory;
}

export interface AsmStateMachine<TRole extends string> {
  initialState: string;
  states: Record<string, AsmStateNode<TRole>>;
}

export interface SampledAsmState {
  state: string;
  animation: string;
  time: number;
  loop: boolean;
}

function walkAsmChain<TRole extends string>(asm: AsmStateMachine<TRole>): AsmStateNode<TRole>[] {
  const ordered: AsmStateNode<TRole>[] = [];
  const visited = new Set<string>();
  let currentId: string | undefined = asm.initialState;

  while (currentId !== undefined) {
    if (visited.has(currentId)) {
      throw new Error(`Cycle ASM détecté sur l'état "${currentId}".`);
    }
    const node: AsmStateNode<TRole> | undefined = asm.states[currentId];
    if (!node) {
      throw new Error(`État ASM introuvable : "${currentId}".`);
    }
    if (!Number.isFinite(node.durationSeconds) || node.durationSeconds < 0) {
      throw new Error(`Durée ASM invalide pour l'état "${currentId}" : ${node.durationSeconds}.`);
    }
    visited.add(currentId);
    ordered.push(node);
    currentId = node.next;
  }

  return ordered;
}

export function asmDuration<TRole extends string>(asm: AsmStateMachine<TRole>): number {
  return walkAsmChain(asm).reduce((total, node) => total + node.durationSeconds, 0);
}

export function sampleAsmState<TRole extends string>(
  asm: AsmStateMachine<TRole>,
  time: number,
  role: TRole,
): SampledAsmState {
  const chain = walkAsmChain(asm);
  const clampedTime = Math.max(0, time);
  let elapsed = 0;

  for (let index = 0; index < chain.length; index++) {
    const node = chain[index];
    const isLast = index === chain.length - 1;
    if (isLast || clampedTime < elapsed + node.durationSeconds) {
      const roleEntry = node.roles[role];
      if (!roleEntry) {
        throw new Error(`Rôle ASM "${role}" absent de l'état "${node.id}".`);
      }
      return {
        state: node.id,
        animation: roleEntry.clip,
        time: clampedTime - elapsed,
        loop: node.loop,
      };
    }
    elapsed += node.durationSeconds;
  }

  throw new Error('La machine à états ASM ne contient aucun état.');
}

export function resolveAsmBranch<TRole extends string>(
  asm: AsmStateMachine<TRole>,
  stateId: string,
  branchKey: string,
): string {
  const node = asm.states[stateId];
  if (!node) throw new Error(`État ASM introuvable : "${stateId}".`);
  const target = node.branches?.[branchKey] ?? node.next;
  if (!target) throw new Error(`Branche ASM "${branchKey}" introuvable sur l'état "${stateId}".`);
  if (!asm.states[target]) throw new Error(`État cible ASM introuvable : "${target}".`);
  return target;
}

export interface SuperInteractionPreconditions {
  minEnergy?: number;
  minHygiene?: number;
  requiredPosture?: string;
  weather?: 'any' | 'dry';
}

export interface SuperInteractionOutcome {
  motives?: Partial<Record<string, number>>;
  buff?: string;
  outfitChange?: OutfitCategory;
}

/** Mirrors The Sims 4 SuperInteraction tuning contract. */
export interface SuperInteraction {
  id: string;
  label: string;
  objectId?: string;
  slotId?: string;
  asmState?: string;
  asm?: AsmStateMachine<string>;
  outfitChange?: OutfitCategory;
  mirrored?: boolean;
  durationMinutes?: number;
  preconditions?: SuperInteractionPreconditions;
  outcome?: SuperInteractionOutcome;
  availability: InteractionAvailability;
  note?: string;
}

export function canRunSuperInteraction(
  interaction: SuperInteraction,
  context: { energy?: number; hygiene?: number; posture?: string; dry?: boolean },
): boolean {
  if (interaction.availability !== 'ready') return false;
  const pre = interaction.preconditions;
  if (!pre) return true;
  if (pre.minEnergy !== undefined && (context.energy ?? 100) < pre.minEnergy) return false;
  if (pre.minHygiene !== undefined && (context.hygiene ?? 100) < pre.minHygiene) return false;
  if (pre.requiredPosture && context.posture !== pre.requiredPosture) return false;
  if (pre.weather === 'dry' && context.dry === false) return false;
  return true;
}
