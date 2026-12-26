import type { AnimationCategory, AnimationDefinition } from './animationRegistry';
import rawManifest from './interxAurigManifest.json';

export interface InterXAurigAction {
  code: string;
  key: string;
  label: string;
  category: AnimationCategory;
  icon: string;
  isCombat: boolean;
  tags: string[];
}

export interface InterXAurigMultiActorEntry {
  id: string;
  actionCode: string;
  variation: string;
  recording: string;
  p1Path: string;
  p2Path: string;
  duration: number;
  frames: number;
  tags: string[];
}

export interface InterXAurigManifest {
  schemaVersion: number;
  dataset: string;
  actions: InterXAurigAction[];
  multiActors: InterXAurigMultiActorEntry[];
}

const manifest = rawManifest as InterXAurigManifest;

export const INTERX_AURIG_ACTIONS = manifest.actions;
export const INTERX_AURIG_MULTI_ACTORS = manifest.multiActors;

const actionByCode = new Map<string, InterXAurigAction>(
  INTERX_AURIG_ACTIONS.map((a) => [a.code, a]),
);

export function getInterXAurigAction(code: string): InterXAurigAction | undefined {
  return actionByCode.get(code);
}

/** Exposes both P1 and P2 clips so sims4AurigRuntime resolves their .aurig.glb paths directly. */
export const INTERX_AURIG_DEFINITIONS: AnimationDefinition[] = INTERX_AURIG_MULTI_ACTORS.flatMap((multiActor) => {
  const action = actionByCode.get(multiActor.actionCode);
  const category: AnimationCategory = action?.category ?? 'interactions';
  const baseLabel = action?.label ?? multiActor.actionCode;
  return [
    {
      id: `${multiActor.id}-p1`,
      category,
      path: multiActor.p1Path,
      label: `${baseLabel} · ${multiActor.recording} (P1)`,
      tags: multiActor.tags,
      duration: multiActor.duration,
    },
    {
      id: `${multiActor.id}-p2`,
      category,
      path: multiActor.p2Path,
      label: `${baseLabel} · ${multiActor.recording} (P2)`,
      tags: multiActor.tags,
      duration: multiActor.duration,
    },
  ];
});
