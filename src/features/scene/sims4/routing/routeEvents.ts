import type { Point } from './geometry';

export interface RouteEvent {
  id: string;
  /** Fires when remaining path distance drops to or below this value (cm). */
  atDistanceRemaining?: number;
  /** Fires when fraction of the route completed reaches or exceeds this value (0..1). */
  atProgress?: number;
  /** Defaults to true (fires once per route run). */
  once?: boolean;
  onTrigger: (context: { position: Point; remainingDistance: number; totalDistance: number; progress: number }) => void;
}

export function createRouteEventRunner(events: readonly RouteEvent[]) {
  const fired = new Set<string>();
  return {
    reset() {
      fired.clear();
    },
    evaluate(position: Point, remainingDistance: number, totalDistance: number): string[] {
      const progress = totalDistance > 0
        ? Math.max(0, Math.min(1, 1 - remainingDistance / totalDistance))
        : 1;
      const triggered: string[] = [];
      for (const event of events) {
        const once = event.once !== false;
        if (once && fired.has(event.id)) continue;
        const matchesRemaining = event.atDistanceRemaining !== undefined && remainingDistance <= event.atDistanceRemaining;
        const matchesProgress = event.atProgress !== undefined && progress >= event.atProgress;
        if (!matchesRemaining && !matchesProgress) continue;
        event.onTrigger({ position, remainingDistance, totalDistance, progress });
        if (once) fired.add(event.id);
        triggered.push(event.id);
      }
      return triggered;
    },
  };
}
