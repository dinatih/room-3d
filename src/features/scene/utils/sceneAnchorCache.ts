import type { Object3D } from 'three';

type CacheEntry = { node: Object3D | null; checkedAt: number };

const NEGATIVE_TTL_MS = 1000;
const worldCaches = new WeakMap<Object3D, Map<string, CacheEntry>>();

function isAttachedTo(node: Object3D, root: Object3D): boolean {
  let current: Object3D | null = node;
  while (current) {
    if (current === root) return true;
    current = current.parent;
  }
  return false;
}

export function getCachedSceneObject(world: Object3D, name: string): Object3D | undefined {
  let cache = worldCaches.get(world);
  if (!cache) {
    cache = new Map();
    worldCaches.set(world, cache);
  }
  const entry = cache.get(name);
  if (entry) {
    if (entry.node) {
      if (isAttachedTo(entry.node, world)) return entry.node;
      cache.delete(name);
    } else if (performance.now() - entry.checkedAt < NEGATIVE_TTL_MS) {
      return undefined;
    }
  }
  const found = world.getObjectByName(name) ?? null;
  cache.set(name, { node: found, checkedAt: performance.now() });
  return found ?? undefined;
}
