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

function playRandomVariant(urls: string[], volume = 0.7) {
  if (!urls.length) return;
  const url = urls[Math.floor(Math.random() * urls.length)];
  const audio = new Audio(url);
  audio.volume = volume;
  void audio.play().catch(err => {
    console.error(`[Sims4Audio] Échec de lecture audio (${url}) :`, err);
  });
}

export function Sims4AudioPlayer({
  clipName,
  playback,
  playing,
}: {
  clipName: string;
  playback: PreviewPlayback;
  playing: boolean;
}) {
  const prevTimeRef = useRef<number>(-1);
  const eventsRef = useRef<Sims4ClipAudioEvent[]>([]);

  useEffect(() => {
    let active = true;
    prevTimeRef.current = -1;
    eventsRef.current = [];
    void loadSims4AudioManifest().then(manifest => {
      if (!active || !manifest) return;
      eventsRef.current = manifest.clips[clipName] ?? [];
    });
    return () => { active = false; };
  }, [clipName]);

  useEffect(() => {
    if (!playing) {
      prevTimeRef.current = playback.time;
      return;
    }
    return runVisibleFrames(() => {
      const events = eventsRef.current;
      if (!events.length || !playback.ready || playback.duration <= 0) return;
      const now = playback.time;
      const prev = prevTimeRef.current;
      prevTimeRef.current = now;
      if (prev < 0) return;
      const looped = now < prev && (prev - now) > playback.duration * 0.5;
      for (const ev of events) {
        const crossed = looped
          ? (ev.time > prev || ev.time <= now)
          : (ev.time > prev && ev.time <= now && (now - prev) <= 0.25);
        if (crossed) playRandomVariant(ev.urls);
      }
    });
  }, [playback, playing]);

  return null;
}
