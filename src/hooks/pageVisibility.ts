import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

export function usePageVisible() {
  return useSyncExternalStore(subscribe, () => !document.hidden, () => true);
}

export function runVisibleFrames(update: (delta: number) => void | false) {
  let frame = 0;
  let previous: number | undefined;
  let finished = false;

  const step = (now: number) => {
    if (document.hidden) return;
    const delta = previous === undefined ? 0 : (now - previous) / 1000;
    previous = now;
    finished = update(delta) === false;
    if (!finished) frame = requestAnimationFrame(step);
  };
  const sync = () => {
    cancelAnimationFrame(frame);
    previous = undefined;
    if (!document.hidden && !finished) frame = requestAnimationFrame(step);
  };

  const unsubscribe = subscribe(sync);
  sync();
  return () => {
    unsubscribe();
    cancelAnimationFrame(frame);
  };
}
