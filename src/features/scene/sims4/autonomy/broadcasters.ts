import type { SimId } from './simInfo';

export type BroadcastKind = 'dancing' | 'fitness' | 'cooking' | 'call_to_meal' | 'upset' | 'hugging' | 'music' | 'dirty_fixture';

export type BroadcastSource = SimId | 'object';

export interface SocialBroadcast {
  id: string;
  source: BroadcastSource;
  kind: BroadcastKind;
  position: { x: number; z: number };
  radiusCm: number;
  until: number;
}

export interface BroadcastEvent {
  broadcast: SocialBroadcast;
  distanceCm: number;
}

export function createSocialBroadcaster(clock: () => number) {
  const active = new Map<string, SocialBroadcast>();

  const prune = (now = clock()) => {
    for (const [id, item] of active) {
      if (item.until <= now) active.delete(id);
    }
  };

  return {
    emit(input: {
      id: string;
      source: BroadcastSource;
      kind: BroadcastKind;
      position: { x: number; z: number };
      radiusCm: number;
      ttlMinutes: number;
    }): SocialBroadcast {
      const now = clock();
      prune(now);
      const broadcast: SocialBroadcast = {
        id: input.id,
        source: input.source,
        kind: input.kind,
        position: { x: input.position.x, z: input.position.z },
        radiusCm: input.radiusCm,
        until: now + input.ttlMinutes,
      };
      active.set(broadcast.id, broadcast);
      return broadcast;
    },
    clear(id: string): boolean {
      return active.delete(id);
    },
    clearBySource(source: SimId): void {
      for (const [id, item] of active) {
        if (item.source === source) active.delete(id);
      }
    },
    prune,
    active(): SocialBroadcast[] {
      prune();
      return [...active.values()];
    },
    sampleForListener(listener: SimId, position: { x: number; z: number }): BroadcastEvent[] {
      prune();
      const heard: BroadcastEvent[] = [];
      for (const broadcast of active.values()) {
        if (broadcast.source === listener) continue;
        const distanceCm = Math.hypot(broadcast.position.x - position.x, broadcast.position.z - position.z);
        if (distanceCm <= broadcast.radiusCm) heard.push({ broadcast, distanceCm });
      }
      return heard.sort((a, b) => a.distanceCm - b.distanceCm);
    },
  };
}

export type SocialBroadcaster = ReturnType<typeof createSocialBroadcaster>;
