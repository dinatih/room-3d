import { devLog } from './devLog';

export type AppLogCategory = 'anim' | 'multi-actor' | 'nav' | 'object' | 'life' | 'system' | 'perf' | 'download';

export interface AppLogAnimationRef {
  id: string;
  mode?: 'solo' | 'multi-actor';
  label?: string;
  actorId?: string;
  partnerId?: string;
}

export interface AppLogObjectRef {
  id: string;
  inventoryId?: string;
  label?: string;
  slotId?: string;
  actorId?: string;
  animationId?: string;
}

export interface AppLogMetadata {
  data?: unknown;
  category?: AppLogCategory;
  action?: string;
  reason?: string;
  actors?: string[];
  animation?: AppLogAnimationRef;
  object?: AppLogObjectRef;
}

export interface AppLogEntry {
  data?: unknown;
  id: number;
  tag: string;
  message: string;
  timestamp: number;
  category: AppLogCategory;
  action?: string;
  reason?: string;
  actors: string[];
  animation?: AppLogAnimationRef;
  object?: AppLogObjectRef;
}

const MAX_LOGS = 1_000;
const history: AppLogEntry[] = [];
let logCounter = 0;
let snapshot: AppLogEntry[] = [];

export function getAppLogSnapshot(): readonly AppLogEntry[] {
  if (snapshot[snapshot.length - 1] !== history[history.length - 1]) {
    snapshot = history.slice();
  }
  return snapshot;
}

export function subscribeToAppLogs(listener: (entry: AppLogEntry) => void): () => void {
  const onLog = (event: Event) => listener((event as CustomEvent<AppLogEntry>).detail);
  document.addEventListener('app-log', onLog);
  return () => document.removeEventListener('app-log', onLog);
}

function inferLogCategory(tag: string, meta?: AppLogMetadata): AppLogCategory {
  if (meta?.category) return meta.category;
  if (meta?.animation) return meta.animation.mode === 'multi-actor' ? 'multi-actor' : 'anim';
  if (meta?.object) return 'object';
  const lower = tag.toLowerCase();
  if (lower === 'perf') return 'perf';
  if (lower === 'download') return 'download';
  if (lower === 'anim') return 'anim';
  if (lower === 'system') return 'system';
  if (lower.includes('+')) return 'multi-actor';
  return 'nav';
}

export const appLog = (tag: string, message: string, meta?: AppLogMetadata): void => {
  const entry: AppLogEntry = {
    id: ++logCounter,
    tag,
    message,
    timestamp: Date.now(),
    category: inferLogCategory(tag, meta),
    action: meta?.action,
    reason: meta?.reason,
    data: meta?.data,
    actors: meta?.actors ?? [],
    animation: meta?.animation,
    object: meta?.object,
  };
  history.push(entry);
  devLog(entry);
  if (history.length > MAX_LOGS) history.shift();
  document.dispatchEvent(new CustomEvent('app-log', { detail: entry }));
};
