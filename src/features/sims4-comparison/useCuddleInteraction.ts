import { useEffect, useLayoutEffect, useMemo, useReducer, useState } from 'react';
import { CuddlePlayer, CUDDLE_CLIP, loadCuddle, type CuddleAssets } from './sims4Asm';
import { CuddlePose } from './sims4CuddlePose';

export function useCuddleInteraction(clip: string, playing: boolean, speed: number, setPlaying: (playing: boolean) => void) {
  const active = CUDDLE_CLIP.test(clip);
  const [assets, setAssets] = useState<CuddleAssets>();
  const [error, setError] = useState<string>();
  const [, refresh] = useReducer(value => value + 1, 0);

  useEffect(() => {
    if (!active || assets) return;
    const controller = new AbortController();
    setError(undefined);
    loadCuddle(controller.signal).then(result => {
      if (!controller.signal.aborted) setAssets(result);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : String(error));
    });
    return () => controller.abort();
  }, [active, assets]);

  const interaction = useMemo(() => {
    if (!assets || !active) return null;
    const first = assets.asm.states.Asleep_Idle.variants[0].controllers.x.clip;
    const player = new CuddlePlayer(assets, first);
    return { player, pose: new CuddlePose(player) };
  }, [active, assets]);

  const player = interaction?.player;
  useLayoutEffect(() => {
    if (!player) return;
    player.select(clip);
    refresh();
  }, [player, clip]);

  useEffect(() => {
    if (!player) return;
    let previous = performance.now();
    const resetTime = () => { previous = performance.now(); };
    let frameId = 0;
    const step = (now: number) => {
      const variant = player.variant;
      player.tick(Math.max(0, (now - previous) / 1000) * speed, playing);
      previous = now;
      if (variant !== player.variant) refresh();
      if (player.finished && playing) {
        setPlaying(false);
        refresh();
      }
      frameId = requestAnimationFrame(step);
    };
    document.addEventListener('visibilitychange', resetTime);
    frameId = requestAnimationFrame(step);
    return () => {
      document.removeEventListener('visibilitychange', resetTime);
      cancelAnimationFrame(frameId);
    };
  }, [player, playing, speed, setPlaying]);

  return {
    active, error, loading: active && !assets && !error, interaction,
    play() {
      player?.play();
      setPlaying(true);
      refresh();
    },
    stop() {
      player?.stop();
      setPlaying(true);
      refresh();
    },
    mirror(mirrored: boolean) {
      if (player) player.mirrored = mirrored;
      refresh();
    },
  };
}
