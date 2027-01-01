import { useEffect, useRef } from 'react';
import { runVisibleFrames } from '../../hooks/pageVisibility';
import type { PreviewPlayback } from '../scene/character/characterTypes';

export interface Sims4ClipAudioEvent {
  time: number;
  event: string;
  urls: string[];
}

interface Sims4AudioManifest {
  clips: Record<string, Sims4ClipAudioEvent[]>;
  sounds: Record<string, string[]>;
}

let manifestPromise: Promise<Sims4AudioManifest | null> | undefined;

export function loadSims4AudioManifest(): Promise<Sims4AudioManifest | null> {
  if (!manifestPromise) {
    manifestPromise = fetch('/audio/sims4/manifest.json')
      .then(res => {
        if (!res.ok) {
          console.error(`[Sims4Audio] Échec du chargement du manifeste audio : HTTP ${res.status}`);
          return null;
        }
        return res.json() as Promise<Sims4AudioManifest>;
      })
      .catch(err => {
        console.error('[Sims4Audio] Erreur réseau lors du chargement du manifeste audio :', err);
        return null;
      });
  }
  return manifestPromise;
}

export function getPlayableAudioClipSet(manifest: Sims4AudioManifest | null): Set<string> {
  const set = new Set<string>();
  if (!manifest) return set;
  for (const [clipName, events] of Object.entries(manifest.clips)) {
    if (events.some(ev => ev.urls.length > 0)) set.add(clipName);
  }
  return set;
}

function collectClipAudioEvents(
  manifest: Sims4AudioManifest,
  clipNames: readonly string[],
): Sims4ClipAudioEvent[] {
  const merged: Sims4ClipAudioEvent[] = [];
  const seen = new Set<string>();
  for (const clipName of clipNames) {
    for (const ev of manifest.clips[clipName] ?? []) {
      const key = `${ev.time}\0${ev.event}\0${ev.urls.join('\0')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(ev);
    }
  }
  return merged;
}

function playRandomVariant(
  urls: string[],
  activeAudios: Set<HTMLAudioElement>,
  volume = 0.7,
) {
  if (!urls.length) return;
  const url = urls[Math.floor(Math.random() * urls.length)];
  const audio = new Audio(url);
  audio.volume = volume;
  const cleanup = () => { activeAudios.delete(audio); };
  activeAudios.add(audio);
  audio.addEventListener('ended', cleanup, { once: true });
  audio.addEventListener('error', cleanup, { once: true });
  void audio.play().catch(err => {
    cleanup();
    console.error(`[Sims4Audio] Échec de lecture audio (${url}) :`, err);
  });
}

export function Sims4AudioPlayer({
  clipNames,
  playback,
  playing,
}: {
  clipNames: readonly string[];
  playback: PreviewPlayback;
  playing: boolean;
}) {
  const clipKey = clipNames.join('\0');
  const prevTimeRef = useRef<number>(-1);
  const eventsRef = useRef<Sims4ClipAudioEvent[]>([]);
  const activeAudiosRef = useRef<Set<HTMLAudioElement>>(new Set());

  const stopActiveAudios = () => {
    for (const audio of activeAudiosRef.current) {
      audio.pause();
      audio.currentTime = 0;
    }
    activeAudiosRef.current.clear();
  };

  useEffect(() => {
    let active = true;
    stopActiveAudios();
    prevTimeRef.current = -1;
    eventsRef.current = [];
    const names = clipKey ? clipKey.split('\0') : [];
    if (!names.length) return;
    void loadSims4AudioManifest().then(manifest => {
      if (!active || !manifest) return;
      eventsRef.current = collectClipAudioEvents(manifest, names);
    });
    return () => {
      active = false;
      stopActiveAudios();
    };
  }, [clipKey]);

  useEffect(() => {
    if (!playing) {
      for (const audio of activeAudiosRef.current) audio.pause();
      if (prevTimeRef.current >= 0) prevTimeRef.current = playback.time;
      return;
    }
    for (const audio of activeAudiosRef.current) {
      if (audio.paused && !audio.ended) {
        void audio.play().catch(err => {
          console.error(`[Sims4Audio] Échec de reprise audio (${audio.src}) :`, err);
        });
      }
    }
    return runVisibleFrames(() => {
      const events = eventsRef.current;
      if (!events.length || !playback.ready || playback.duration <= 0) return;
      const now = playback.time;
      const prev = prevTimeRef.current;
      prevTimeRef.current = now;
      if (prev < 0) {
        for (const ev of events) {
          if (ev.time === 0) playRandomVariant(ev.urls, activeAudiosRef.current);
        }
        return;
      }
      const looped = now < prev && (prev - now) > playback.duration * 0.5;
      for (const ev of events) {
        const crossed = looped
          ? (ev.time > prev || ev.time <= now)
          : (ev.time > prev && ev.time <= now && (now - prev) <= 0.25);
        if (crossed) playRandomVariant(ev.urls, activeAudiosRef.current);
      }
    });
  }, [playback, playing]);

  return null;
}
