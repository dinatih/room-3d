import { useEffect, useState } from 'react';
import { loadDuoSequence, type Sims4Duo } from './sims4Duos';

export function useSims4Duo(duo: Sims4Duo | undefined, playing: boolean, speed: number, setPlaying: (value: boolean) => void) {
  const [loaded, setLoaded] = useState<{ duo: Sims4Duo; value?: Awaited<ReturnType<typeof loadDuoSequence>>; error?: string }>();
  useEffect(() => {
    if (!duo) return;
    const controller = new AbortController();
    loadDuoSequence(duo, controller.signal).then(value => {
      if (!controller.signal.aborted) setLoaded({ duo, value });
    }).catch(error => {
      if (!controller.signal.aborted) setLoaded({ duo, error: String(error) });
    });
    return () => controller.abort();
  }, [duo]);

  const result = loaded?.duo === duo ? loaded : undefined;
  const player = result?.value?.player;
  useEffect(() => {
    if (!player) return;
    player.clock.playing = playing;
    if (!playing) return;
    let previous = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      player.seek(player.clock.time + (now - previous) / 1000 * speed);
      previous = now;
      if (player.clock.time === player.clock.duration) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [player, playing, speed, setPlaying]);
  return result;
}
