import type { SimId } from './simInfo';

const MEMORY_LIMIT = 5;
const RECENT_PARTNER_PENALTY = 10;
const POSITIVE_MEMORY_BONUS = 15;
const SENTIMENT_DURATION_MINUTES = 180;

export const SIMS_MEMORY_LABELS = {
  meal: 'Repas partagé', hug: 'Câlin', disagreement: 'Désaccord', reconciliation: 'Réconciliation',
  danceTogether: 'Danse à deux',
  kissNGrindDance: 'Danse en duo', kissNGrindKiss: 'Baiser', kissNGrindTease: 'Taquinerie',
} as const;
export const SIMS_SENTIMENT_LABELS = {
  close: 'Proche',
  hurt: 'Blessé',
  inspired: 'Inspiré',
} as const;
export type SentimentKind = keyof typeof SIMS_SENTIMENT_LABELS;
export type Sentiment = { kind: SentimentKind; until: number };
type MemoryKind = keyof typeof SIMS_MEMORY_LABELS;
type Relation = {
  friendship: number;
  romance: number;
  sentiments: Sentiment[];
  encounters: number;
  latest: number;
  memories: { kind: MemoryKind; minutes: number }[];
  disagreement: boolean;
};
export type RelationTrackUpdate = {
  friendship?: number;
  romance?: number;
  sentiment?: SentimentKind;
};
export type SimsRelations = Record<string, Relation>;

const clampTrack = (value: number) => Math.max(-100, Math.min(100, value));
const SENTIMENT_RANK_BONUS: Readonly<Record<SentimentKind, number>> = {
  close: 10,
  inspired: 8,
  hurt: -12,
};
/** Slow drift toward neutral per simulated hour without interaction. */
const RELATIONSHIP_DECAY_PER_HOUR = 0.5;
const pairKey = (first: SimId, second: SimId) => [first, second].sort().join(':');
export const relationship = (relations: SimsRelations, first: SimId, second: SimId): Relation =>
  relations[pairKey(first, second)] ?? {
    friendship: 0, romance: 0, sentiments: [], encounters: 0, latest: 0, memories: [], disagreement: false,
  };
export const activeSentiments = (relation: Relation, minutes: number): Sentiment[] =>
  relation.sentiments.filter(sentiment => sentiment.until > minutes);

export function createRelationships(onChange: (relations: SimsRelations) => void, clock = () => 0) {
  let relations: SimsRelations = {};
  let serial = 0;
  return {
    snapshot: () => relations,
    restore(snapshot: SimsRelations) {
      relations = { ...snapshot };
      serial = Math.max(0, ...Object.values(relations).map(relation => relation.latest));
      onChange(relations);
    },
    rank(host: SimId, actors: SimId[], preferred: SimId) {
      const minutes = clock();
      const recent = Math.max(0, ...actors.map(actor => relationship(relations, host, actor).latest));
      const priority = (relation: Relation) => {
        const sentimentBonus = activeSentiments(relation, minutes)
          .reduce((sum, s) => sum + SENTIMENT_RANK_BONUS[s.kind], 0);
        return relation.friendship + relation.romance + sentimentBonus
          + (relation.memories.some(memory => memory.kind !== 'disagreement') ? POSITIVE_MEMORY_BONUS : 0)
          - (relation.latest > 0 && relation.latest === recent ? RECENT_PARTNER_PENALTY : 0);
      };
      return actors.sort((a, b) => {
        const first = relationship(relations, host, a);
        const second = relationship(relations, host, b);
        return Number(first.disagreement) - Number(second.disagreement)
          || priority(second) - priority(first) || Number(b === preferred) - Number(a === preferred);
      });
    },
    decay(elapsedMinutes: number) {
      if (elapsedMinutes <= 0) return;
      const step = (elapsedMinutes / 60) * RELATIONSHIP_DECAY_PER_HOUR;
      const minutes = clock();
      let changed = false;
      const next: SimsRelations = {};
      const drift = (value: number) => Math.abs(value) <= step ? 0 : value - Math.sign(value) * step;
      for (const [key, relation] of Object.entries(relations)) {
        const friendship = drift(relation.friendship);
        const romance = drift(relation.romance);
        const sentiments = activeSentiments(relation, minutes);
        if (friendship !== relation.friendship || romance !== relation.romance || sentiments.length !== relation.sentiments.length) {
          changed = true;
          next[key] = { ...relation, friendship, romance, sentiments };
        } else {
          next[key] = relation;
        }
      }
      if (changed) {
        relations = next;
        onChange(relations);
      }
    },
    met(actors: SimId[], track: RelationTrackUpdate = {}, moments: MemoryKind[] = []) {
      serial++;
      const minutes = clock();
      const next = { ...relations };
      for (const [index, actor] of actors.entries()) for (const other of actors.slice(index + 1)) {
        const previous = relationship(relations, actor, other);
        const sentiments = activeSentiments(previous, minutes).filter(s => s.kind !== track.sentiment);
        if (track.sentiment) sentiments.push({ kind: track.sentiment, until: minutes + SENTIMENT_DURATION_MINUTES });
        next[pairKey(actor, other)] = {
          friendship: clampTrack(previous.friendship + (track.friendship ?? 0)),
          romance: clampTrack(previous.romance + (track.romance ?? 0)),
          sentiments,
          encounters: previous.encounters + 1,
          latest: serial,
          memories: [...moments.map(kind => ({ kind, minutes })), ...previous.memories].slice(0, MEMORY_LIMIT),
          disagreement: moments.includes('disagreement') || (previous.disagreement && !moments.includes('reconciliation')),
        };
      }
      relations = next;
      onChange(relations);
    },
  };
}
