export type PostureId = 'stand' | 'table' | 'chair' | 'toilet' | 'sofa' | 'upright' | 'bed' | 'shower' | 'bath' | 'carry';
export type PostureClipSet = 'chair' | 'toilet' | 'sofa';

export interface PostureNode {
  id: PostureId;
  mobile: boolean;
  seatFloorContact: boolean;
  clipSet?: PostureClipSet;
  instantCurve?: boolean;
  usesLoungeYaw?: boolean;
}

export interface PostureEdge {
  from: PostureId;
  to: PostureId;
  cost: number;
  phase: 'enter' | 'exit';
  clipSet?: PostureClipSet;
}

export const POSTURE_NODES: Readonly<Record<PostureId, PostureNode>> = {
  stand: { id: 'stand', mobile: true, seatFloorContact: false },
  table: { id: 'table', mobile: false, seatFloorContact: true, clipSet: 'chair' },
  chair: { id: 'chair', mobile: false, seatFloorContact: true, clipSet: 'chair' },
  toilet: { id: 'toilet', mobile: false, seatFloorContact: false, clipSet: 'toilet' },
  sofa: { id: 'sofa', mobile: false, seatFloorContact: true, clipSet: 'sofa', instantCurve: true, usesLoungeYaw: true },
  upright: { id: 'upright', mobile: false, seatFloorContact: true, clipSet: 'chair' },
  bed: { id: 'bed', mobile: false, seatFloorContact: false },
  shower: { id: 'shower', mobile: false, seatFloorContact: false },
  bath: { id: 'bath', mobile: false, seatFloorContact: false },
  carry: { id: 'carry', mobile: true, seatFloorContact: false },
};

const NON_STAND_POSTURES: readonly PostureId[] = ['table', 'chair', 'toilet', 'sofa', 'upright', 'bed', 'shower', 'bath', 'carry'];

export const POSTURE_EDGES: readonly PostureEdge[] = NON_STAND_POSTURES.flatMap(posture => {
  const clipSet = POSTURE_NODES[posture].clipSet;
  return [
    { from: 'stand' as const, to: posture, cost: 1, phase: 'enter' as const, ...(clipSet ? { clipSet } : {}) },
    { from: posture, to: 'stand' as const, cost: 1, phase: 'exit' as const, ...(clipSet ? { clipSet } : {}) },
  ];
});

export function getPostureNode(id: PostureId): PostureNode {
  return POSTURE_NODES[id];
}

export function canTransitionPosture(from: PostureId, to: PostureId): boolean {
  return from === to || POSTURE_EDGES.some(edge => edge.from === from && edge.to === to);
}

/** Shortest sequence of posture transitions from `from` to `to` (e.g. `sofa -> stand -> toilet`). */
export function findPosturePath(from: PostureId, to: PostureId): PostureEdge[] {
  if (from === to) return [];
  const queue: { node: PostureId; path: PostureEdge[] }[] = [{ node: from, path: [] }];
  const visited = new Set<PostureId>([from]);
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of POSTURE_EDGES) {
      if (edge.from !== current.node || visited.has(edge.to)) continue;
      const nextPath = [...current.path, edge];
      if (edge.to === to) return nextPath;
      visited.add(edge.to);
      queue.push({ node: edge.to, path: nextPath });
    }
  }
  return [];
}

export function resolveTargetPosture(params: {
  hasUpright: boolean;
  hasTableStep: boolean;
  useToilet: boolean;
  useSofa: boolean;
  useChair: boolean;
  useBed?: boolean;
  useShower?: boolean;
  useBath?: boolean;
  carrying?: boolean;
}): PostureId {
  if (params.hasUpright) return 'upright';
  if (params.hasTableStep) return 'table';
  if (params.useToilet) return 'toilet';
  if (params.useSofa) return 'sofa';
  if (params.useChair) return 'chair';
  if (params.useBed) return 'bed';
  if (params.useShower) return 'shower';
  if (params.useBath) return 'bath';
  if (params.carrying) return 'carry';
  return 'upright';
}
