/**
 * Shared TypeScript contracts mirroring The Sims 4 tuning & runtime concepts
 * (OutfitCategory, ASM state graph, SuperInteraction) for future mod parity.
 */

export type OutfitCategory = 'EVERYDAY' | 'SLEEP' | 'BATHING' | 'UNDERWEAR';

export const OUTFIT_LABELS: Record<OutfitCategory, string> = {
  EVERYDAY: 'Quotidien',
  SLEEP: 'Pyjama',
  BATHING: 'Nu (douche)',
  UNDERWEAR: 'Sous-vêtements',
};

export type InteractionAvailability = 'ready' | 'missing_prop' | 'missing_outfit' | 'missing_animation';

export interface AsmStateNode<TRole extends string> {
  id: string;
  roles: Record<TRole, { clip: string }>;
  durationSeconds: number;
  loop: boolean;
  next?: string;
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

/** Mirrors The Sims 4 SuperInteraction tuning contract. */
export interface SuperInteraction {
  id: string;
  label: string;
  smartObjectId?: string;
  slotId?: string;
  asmState?: string;
  asm?: AsmStateMachine<string>;
  outfitChange?: OutfitCategory;
  durationMinutes?: number;
  availability: InteractionAvailability;
  note?: string;
}
