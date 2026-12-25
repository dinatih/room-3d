import type { StudioSimId } from './simInfo';

const MEMORY_LIMIT = 5;
const RECENT_PARTNER_PENALTY = 2;
const POSITIVE_MEMORY_BONUS = 3;
const SENTIMENT_DURATION_MINUTES = 180;

export const SIMS_MEMORY_LABELS = {
  meal: 'Repas partagé', visit: 'Visite', hug: 'Câlin', disagreement: 'Désaccord', reconciliation: 'Réconciliation',
  comfortHug: 'Câlin de réconfort', groupHug: 'Câlin collectif',
  danceTogether: 'Danse à deux',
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
  affinity: number;
  friendship?: number;
  romance?: number;
  sentiments?: Sentiment[];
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
const pairKey = (first: StudioSimId, second: StudioSimId) => [first, second].sort().join(':');
export const relationship = (relations: SimsRelations, first: StudioSimId, second: StudioSimId): Relation =>
  relations[pairKey(first, second)] ?? {
    affinity: 0, friendship: 0, romance: 0, sentiments: [], encounters: 0, latest: 0, memories: [], disagreement: false,
  };
export const activeSentiments = (relation: Relation, minutes: number): Sentiment[] =>
  (relation.sentiments ?? []).filter(sentiment => sentiment.until > minutes);

export function createSimsRelationships(onChange: (relations: SimsRelations) => void, clock = () => 0) {
  let relations: SimsRelations = {};
  let serial = 0;
  return {
    snapshot: () => relations,
    restore(snapshot: SimsRelations) {
      relations = { ...snapshot };
      serial = Math.max(0, ...Object.values(relations).map(relation => relation.latest));
      onChange(relations);
    },
    rank(host: StudioSimId, actors: StudioSimId[], preferred: StudioSimId) {
      const recent = Math.max(0, ...actors.map(actor => relationship(relations, host, actor).latest));
      const priority = (relation: Relation) => relation.affinity
        + (relation.memories.some(memory => memory.kind !== 'disagreement') ? POSITIVE_MEMORY_BONUS : 0)
        - (relation.latest > 0 && relation.latest === recent ? RECENT_PARTNER_PENALTY : 0);
      return actors.sort((a, b) => {
        const first = relationship(relations, host, a);
        const second = relationship(relations, host, b);
        return Number(first.disagreement) - Number(second.disagreement)
          || priority(second) - priority(first) || Number(b === preferred) - Number(a === preferred);
      });
    },
    met(actors: StudioSimId[], points: number, moments: MemoryKind[] = [], track?: RelationTrackUpdate) {
      serial++;
      const minutes = clock();
      const next = { ...relations };
      for (const [index, actor] of actors.entries()) for (const other of actors.slice(index + 1)) {
        const previous = relationship(relations, actor, other);
        const friendshipDelta = track?.friendship ?? points * 5;
        const romanceDelta = track?.romance ?? 0;
        const sentiments = activeSentiments(previous, minutes).filter(s => s.kind !== track?.sentiment);
        if (track?.sentiment) sentiments.push({ kind: track.sentiment, until: minutes + SENTIMENT_DURATION_MINUTES });
        next[pairKey(actor, other)] = {
          affinity: Math.min(20, previous.affinity + points),
          friendship: clampTrack((previous.friendship ?? previous.affinity * 5) + friendshipDelta),
          romance: clampTrack((previous.romance ?? 0) + romanceDelta),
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
