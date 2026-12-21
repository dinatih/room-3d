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

export interface InterXAurigDuoEntry {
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
  duos: InterXAurigDuoEntry[];
}

const manifest = rawManifest as InterXAurigManifest;

export const INTERX_AURIG_ACTIONS = manifest.actions;
export const INTERX_AURIG_DUOS = manifest.duos;

const actionByCode = new Map<string, InterXAurigAction>(
  INTERX_AURIG_ACTIONS.map((a) => [a.code, a]),
);

export function getInterXAurigAction(code: string): InterXAurigAction | undefined {
  return actionByCode.get(code);
}

/** Exposes both P1 and P2 clips so sims4AurigRuntime resolves their .aurig.glb paths directly. */
export const INTERX_AURIG_DEFINITIONS: AnimationDefinition[] = INTERX_AURIG_DUOS.flatMap((duo) => {
  const action = actionByCode.get(duo.actionCode);
  const category: AnimationCategory = action?.category ?? 'interactions';
  const baseLabel = action?.label ?? duo.actionCode;
  return [
    {
      id: `${duo.id}-p1`,
      category,
      path: duo.p1Path,
      label: `${baseLabel} · ${duo.recording} (P1)`,
      tags: duo.tags,
      duration: duo.duration,
    },
    {
      id: `${duo.id}-p2`,
      category,
      path: duo.p2Path,
      label: `${baseLabel} · ${duo.recording} (P2)`,
      tags: duo.tags,
      duration: duo.duration,
    },
  ];
});
