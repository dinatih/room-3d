export interface RoutingJob<T> {
  readonly id?: number;
  readonly graphId?: number;
  readonly description: string;
  status: 'pending' | 'ready' | 'error' | 'cancelled';
  result?: T; error?: Error; settled: Promise<void>; cancel(): void;
  onRead?: () => void;
  onWait?: () => void;
}
/** A pending computation is an explicit wait, never an inaccessible destination. */
export class RoutingPending {
  constructor(readonly job: RoutingJob<unknown>) {}
}
export function readRoutingJob<T>(job: RoutingJob<T>): T {
  if (job.status === 'pending') { job.onWait?.(); throw new RoutingPending(job); }
  if (job.status === 'error') throw job.error;
  if (job.status === 'cancelled') throw new Error('Cancelled navigation computation still in use');
  job.onRead?.();
  return job.result!;
}
let activeScope: RoutingScope | undefined;
export class RoutingScope {
  private jobs = new Map<string, RoutingJob<unknown>>();
  private values = new Map<string, unknown>();
  private disposers = new Map<string, () => void>();
  value<T>(key: string, create: () => T, dispose?: (value: T) => void): T {
    if (!this.values.has(key)) {
      const value = create();
      this.values.set(key, value);
      if (dispose) this.disposers.set(key, () => dispose(value));
    }
    return this.values.get(key) as T;
  }
  read<T>(key: string, create: () => RoutingJob<T>): T {
    let job = this.jobs.get(key) as RoutingJob<T> | undefined;
    if (!job) { job = create(); this.jobs.set(key, job); }
    return readRoutingJob(job);
  }
  clear(): void {
    for (const job of this.jobs.values()) job.cancel();
    this.jobs.clear();
    for (const dispose of this.disposers.values()) dispose();
    this.disposers.clear();
    this.values.clear();
  }
  run<T>(operation: () => T): T {
    const previous = activeScope; activeScope = this;
    try { const result = operation(); this.clear(); return result; }
    catch (error) { if (!(error instanceof RoutingPending)) this.clear(); throw error; }
    finally { activeScope = previous; }
  }
  poll(operation: () => void): boolean {
    try { this.run(operation); return true; }
    catch (error) { if (!(error instanceof RoutingPending)) throw error; return false; }
  }
}
export const getRoutingScope = (): RoutingScope | undefined => activeScope;
export function routingValue<T>(key: string, create: () => T): T {
  if (!activeScope) throw new Error('Navigation value requires a RoutingScope');
  return activeScope.value(key, create);
}
export function routingQuery<T>(key: string, create: () => RoutingJob<T>): T {
  if (!activeScope) throw new Error('Navigation query requires a RoutingScope');
  return activeScope.read(key, create);
}

/** UI commands wait for geometry before committing reservations or dispatching events. */
export async function resolveNavigation<T>(operation: () => T): Promise<T> {
  const scope = new RoutingScope();
  try {
    for (;;) {
      try { return scope.run(operation); }
      catch (error) {
        if (!(error instanceof RoutingPending)) throw error;
        await error.job.settled;
      }
    }
  } finally { scope.clear(); }
}
