import { appLog } from '@features/ui/AppConsole';

const TRACKS = [
  'audio/house-music.mp3',
  'audio/Xysgex3e6UE.mp3',
  'audio/VQvRrQhA--o.mp3',
  'audio/bPJSsAr2iu0.mp3',
];

let cleanup: (() => void) | undefined;
let isPlaying = false;

export function isHouseMusicPlaying() { return isPlaying; }
export function stopHouseMusic() { cleanup?.(); }

/** Actions musique communes à toutes les enceintes (Nest Mini, JBL/Sony…). */
document.addEventListener('furniture-toggle', e => {
  const { key } = (e as CustomEvent<{ key: string }>).detail;
  if (key === 'nestMusic') void playHouseMusic();
  else if (key === 'nestMusicStop') stopHouseMusic();
});

/** The scene reacts to audible playback, never to requesting play. */
export function playHouseMusic(tempo = 1) {
  stopHouseMusic();
  const track = TRACKS[Math.floor(Math.random() * TRACKS.length)];
  const audio = new Audio(track);
  audio.playbackRate = tempo;
  let running = false, audible = false, disposed = false;
  const notify = () => {
    const next = running && !audio.muted && audio.volume > 0;
    if (next === audible) return;
    audible = next;
    isPlaying = audible;
    document.dispatchEvent(new CustomEvent('npc-life-music', { detail: { playing: audible, room: 'living' } }));
  };
  const playing = () => { if (!disposed) { running = true; notify(); } };
  const paused = () => { running = false; notify(); };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    isPlaying = false;
    paused(); audio.pause(); audio.removeAttribute('src'); audio.load();
    if (cleanup === dispose) cleanup = undefined;
  };
  audio.addEventListener('playing', playing);
  for (const event of ['pause', 'waiting', 'stalled']) audio.addEventListener(event, paused);
  audio.addEventListener('volumechange', notify);
  audio.addEventListener('ended', dispose, { once: true });
  audio.addEventListener('error', () => {
    if (disposed) return;
    appLog('Musique', 'Lecture de la musique impossible.', { category: 'object', action: 'music_error', data: { error: audio.error?.message } });
    dispose();
  }, { once: true });
  cleanup = dispose;
  void audio.play().catch(error => {
    if (disposed) return;
    dispose();
    appLog('Musique', 'Lecture de la musique refusée.', { category: 'object', action: 'music_error', data: { error: String(error) } });
  });
  return { stop: dispose, setTempo: (rate: number) => { if (!disposed) audio.playbackRate = rate; } };
}
