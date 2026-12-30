import type { Emotion } from '../autonomy/buffs';

export type SimsChatMood = 'neutral' | 'happy' | 'flirty' | 'sad' | 'angry' | 'bored' | 'embarrassed';

export function pickSimsVariant<T>(pool: readonly T[], previous?: T): T {
  const choices = pool.length > 1 ? pool.filter(item => item !== previous) : pool;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function resolveSimsChatMood(params: {
  emotion?: Emotion;
  friendship?: number;
  lonely?: boolean;
  bored?: boolean;
  upset?: boolean;
  embarrassed?: boolean;
}): SimsChatMood {
  const { emotion, friendship, lonely, bored, upset, embarrassed } = params;
  if (embarrassed) return 'embarrassed';
  if (upset || (friendship !== undefined && friendship < 0)) return 'angry';
  if (lonely) return 'sad';
  if (bored) return 'bored';
  if (friendship !== undefined && friendship > 0 && emotion === 'happy') return 'flirty';
  if (emotion === 'happy' || emotion === 'energized') return 'happy';
  if (emotion === 'tense') return 'angry';
  if (emotion === 'uncomfortable') return 'sad';
  return 'neutral';
}
