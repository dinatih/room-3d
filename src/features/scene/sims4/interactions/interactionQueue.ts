export type CancelReason =
  | 'user'
  | 'need_urgent'
  | 'blocked'
  | 'target_unavailable'
  | 'preempted'
  | 'scene_aborted'
  | 'completed';

export type InteractionPriority = 'user' | 'urgent_need' | 'scheduled' | 'social' | 'autonomy';

export const INTERACTION_PRIORITY_RANK: Readonly<Record<InteractionPriority, number>> = {
  user: 100,
  urgent_need: 80,
  scheduled: 60,
  social: 40,
  autonomy: 20,
};

export interface QueuedInteraction<T = unknown> {
  id: number;
  label: string;
  priority: InteractionPriority;
  cancellable: boolean;
  payload: T;
  cancelReason?: CancelReason;
}

export function createInteractionQueue<T = unknown>(
  onCancel?: (entry: QueuedInteraction<T>, reason: CancelReason) => void,
) {
  let serial = 0;
  let items: QueuedInteraction<T>[] = [];

  const insertSorted = (entry: QueuedInteraction<T>) => {
    const rank = INTERACTION_PRIORITY_RANK[entry.priority];
    const index = items.findIndex(item => INTERACTION_PRIORITY_RANK[item.priority] < rank);
    if (index === -1) items = [...items, entry];
    else items = [...items.slice(0, index), entry, ...items.slice(index)];
  };

  const notifyCancel = (entry: QueuedInteraction<T>, reason: CancelReason) => {
    const cancelled = { ...entry, cancelReason: reason };
    onCancel?.(cancelled, reason);
    return cancelled;
  };

  return {
    current(): QueuedInteraction<T> | undefined {
      return items[0];
    },
    list(): readonly QueuedInteraction<T>[] {
      return items;
    },
    enqueue(input: { label: string; priority: InteractionPriority; cancellable?: boolean; payload: T }): {
      entry: QueuedInteraction<T>;
      preempted?: QueuedInteraction<T>;
    } {
      const entry: QueuedInteraction<T> = {
        id: ++serial,
        label: input.label,
        priority: input.priority,
        cancellable: input.cancellable !== false,
        payload: input.payload,
      };
      const head = items[0];
      if (head && head.cancellable
        && INTERACTION_PRIORITY_RANK[entry.priority] > INTERACTION_PRIORITY_RANK[head.priority]) {
        items = [entry, ...items.slice(1)];
        return { entry, preempted: notifyCancel(head, 'preempted') };
      }
      insertSorted(entry);
      return { entry };
    },
    cancel(id: number, reason: CancelReason): QueuedInteraction<T> | undefined {
      const target = items.find(item => item.id === id);
      if (!target) return undefined;
      items = items.filter(item => item.id !== id);
      return notifyCancel(target, reason);
    },
    complete(id: number): QueuedInteraction<T> | undefined {
      const head = items[0];
      if (!head || head.id !== id) return undefined;
      items = items.slice(1);
      return { ...head, cancelReason: 'completed' };
    },
    clear(reason: CancelReason): QueuedInteraction<T>[] {
      const removed = items;
      items = [];
      return removed.map(entry => notifyCancel(entry, reason));
    },
  };
}

export type InteractionQueue<T = unknown> = ReturnType<typeof createInteractionQueue<T>>;
