import type { StudioSimId } from './simsProfiles';

const MEMORY_LIMIT = 5;
const RECENT_PARTNER_PENALTY = 2;
const POSITIVE_MEMORY_BONUS = 3;

export const SIMS_MEMORY_LABELS = {
  meal: 'Repas partagé', visit: 'Visite', hug: 'Câlin', disagreement: 'Désaccord', reconciliation: 'Réconciliation',
  comfortHug: 'Câlin de réconfort', groupHug: 'Câlin collectif',
  danceTogether: 'Danse à deux',
} as const;
type MemoryKind = keyof typeof SIMS_MEMORY_LABELS;
type Relation = {
  affinity: number;
  encounters: number;
  latest: number;
  memories: { kind: MemoryKind; minutes: number }[];
  disagreement: boolean;
};
export type SimsRelations = Record<string, Relation>;

const pairKey = (first: StudioSimId, second: StudioSimId) => [first, second].sort().join(':');
export const relationship = (relations: SimsRelations, first: StudioSimId, second: StudioSimId): Relation =>
  relations[pairKey(first, second)] ?? { affinity: 0, encounters: 0, latest: 0, memories: [], disagreement: false };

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
    met(actors: StudioSimId[], points: number, moments: MemoryKind[] = []) {
      serial++;
      const minutes = clock();
      const next = { ...relations };
      for (const [index, actor] of actors.entries()) for (const other of actors.slice(index + 1)) {
        const previous = relationship(relations, actor, other);
        next[pairKey(actor, other)] = {
          affinity: Math.min(20, previous.affinity + points), encounters: previous.encounters + 1, latest: serial,
          memories: [...moments.map(kind => ({ kind, minutes })), ...previous.memories].slice(0, MEMORY_LIMIT),
          disagreement: moments.includes('disagreement') || (previous.disagreement && !moments.includes('reconciliation')),
        };
      }
      relations = next;
      onChange(relations);
    },
  };
}
