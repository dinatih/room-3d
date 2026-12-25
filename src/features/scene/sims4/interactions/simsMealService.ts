import { SIMS_TABLES, TABLE_SIZE, type SimsTableId } from '../../simsDining';
import { lateralObstacleApproach } from '../routing/obstacles';
import type { AgentInstruction } from '../objects/aiTypes';
import type { StudioSimId } from '../autonomy/simsProfiles';
import type { TableSeat } from '../autonomy/simsLife';

export type ServicePlace = { table: SimsTableId; seat: TableSeat };
export type ServicePlate = ServicePlace & { dirty: boolean };
type TaskKind = 'set' | 'clear' | 'wash';
type Task = { kind: TaskKind; actor: StudioSimId; places: ServicePlace[]; running: boolean };
const LABELS: Record<TaskKind, string> = { set: 'Met la table', clear: 'Débarrasse la table', wash: 'Fait la vaisselle' };
const TABLE_SERVICE_SECONDS = 1;

export function createSimsMealService(onPlates: (plates: ServicePlate[]) => void, needsWashing: () => boolean) {
  let preparation: { host: StudioSimId; task: Task } | undefined;
  let cleanup: { clear: Task; wash: Task; cleared: boolean } | undefined;
  let prepared: { host: StudioSimId; plates: ServicePlate[] } | undefined;
  const publish = () => onPlates([
    ...(prepared?.plates ?? []),
    ...(cleanup && !cleanup.cleared ? cleanup.clear.places.map(place => ({ ...place, dirty: true })) : []),
  ]);
  return {
    snapshot: () => ({ preparation, cleanup, prepared }),
    restore(snapshot: { preparation?: typeof preparation; cleanup?: typeof cleanup; prepared?: typeof prepared }) {
      ({ preparation, cleanup, prepared } = snapshot);
      publish();
    },
    prepare(host: StudioSimId, helper: StudioSimId, places: ServicePlace[]) {
      if (preparation || prepared || cleanup && !cleanup.cleared) return;
      preparation = { host, task: { kind: 'set', actor: helper, places, running: false } };
    },
    isSetting(host: StudioSimId) { return preparation?.host === host && preparation.task.running; },
    hasPreparation(host: StudioSimId) { return preparation?.host === host || prepared?.host === host; },
    handlesDishes() { return Boolean(cleanup); },
    cancelPreparation(host: StudioSimId) {
      if (preparation?.host !== host && prepared?.host !== host) return;
      preparation = undefined;
      prepared = undefined;
      publish();
    },
    dining() {
      preparation = undefined;
      prepared = undefined;
      publish();
    },
    afterMeal(places: ServicePlace[], cleaner: StudioSimId, washer: StudioSimId) {
      if (cleanup) return;
      cleanup = { clear: { kind: 'clear', actor: cleaner, places, running: false },
        wash: { kind: 'wash', actor: washer, places, running: false }, cleared: false };
      publish();
    },
    task(id: StudioSimId, takeover?: (assigned: StudioSimId) => boolean) {
      const current = cleanup?.cleared ? cleanup.wash : cleanup?.clear;
      if (current && (current.actor === id || (!current.running && takeover?.(current.actor)))) return current;
      return preparation?.task.actor === id ? preparation.task : undefined;
    },
    finish(task: Task, success: boolean) {
      if (task === preparation?.task) {
        if (success) prepared = { host: preparation.host, plates: task.places.map(place => ({ ...place, dirty: false })) };
        preparation = undefined;
      } else if (task === cleanup?.clear) {
        if (success) cleanup.cleared = true;
        else cleanup = undefined;
      }
      else if (task === cleanup?.wash && (success || !needsWashing())) cleanup = undefined;
      task.running = false;
      publish();
    },
    leave(id: StudioSimId) {
      if (preparation?.task.actor === id) preparation = undefined;
      if (cleanup?.clear.actor === id || cleanup?.wash.actor === id) cleanup = undefined;
      publish();
    },
  };
}
export type SimsMealService = ReturnType<typeof createSimsMealService>;

export function bindSimsMealWork(id: StudioSimId, service: SimsMealService, idle: string) {
  let task: Task | undefined;
  return {
    get active() { return task !== undefined; },
    get reason() { return task ? LABELS[task.kind] : undefined; },
    carriesPlate(step?: AgentInstruction) { return task?.kind === 'set' || task?.kind === 'clear' && step?.smartObjectId === 'cuisine-group'; },
    boundary(reached: boolean, clean: boolean, wash: () => AgentInstruction[], configure: (steps: AgentInstruction[]) => void,
      allowStart = true, from?: { x: number; z: number }, allowClean = true, takeover?: (assigned: StudioSimId) => boolean) {
      if (task) {
        service.finish(task, task.kind === 'wash' ? clean : reached);
        task = undefined;
      }
      if (!allowStart) return false;
      const next = service.task(id, takeover);
      if (!next || next.running) return false;
      if (next.kind !== 'set' && !allowClean) return false;
      if (next.kind === 'wash' && clean) { service.finish(next, true); return false; }
      const route: AgentInstruction[] = next.kind === 'wash' ? wash() : [...new Set(next.places.map(place => place.table))].flatMap(table => {
        const [x, y, z] = SIMS_TABLES[table].position;
        const edge = lateralObstacleApproach(table, { x, z }, 0, undefined, from)?.point;
        const target: [number, number, number] = edge ? [edge.x, y, edge.z] : [x + TABLE_SIZE[0] / 2 + 28, y, z];
        return [
          { type: 'MOVE_TO', targetPos: target },
          { type: 'WAIT', animation: idle, duration: TABLE_SERVICE_SECONDS, rotY: Math.atan2(x - target[0], z - target[2]) },
        ];
      });
      if (!route.length) return false;
      if (next.kind === 'clear') route.push({ type: 'MOVE_TO', smartObjectId: 'cuisine-group', slotId: 'wash-dishes' });
      next.actor = id;
      next.running = true;
      task = next;
      configure(route);
      return true;
    },
  };
}
