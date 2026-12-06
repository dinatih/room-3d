import type { StudioSimId } from './simsProfiles';

export type SimsRelations = Record<string, { affinity: number; encounters: number; latest: number }>;
const pairKey = (first: StudioSimId, second: StudioSimId) => [first, second].sort().join(':');
export const relationship = (relations: SimsRelations, first: StudioSimId, second: StudioSimId) =>
  relations[pairKey(first, second)] ?? { affinity: 0, encounters: 0, latest: 0 };

export function createSimsRelationships(onChange: (relations: SimsRelations) => void) {
  const relations: SimsRelations = {};
  let serial = 0;
  return {
    rank(host: StudioSimId, actors: StudioSimId[], preferred: StudioSimId) {
      const recent = Math.max(0, ...actors.map(actor => relationship(relations, host, actor).latest));
      const priority = (actor: StudioSimId) => {
        const relation = relationship(relations, host, actor);
        return relation.affinity - (relation.latest > 0 && relation.latest === recent ? 2 : 0);
      };
      return actors.sort((a, b) => priority(b) - priority(a) || Number(b === preferred) - Number(a === preferred));
    },
    met(actors: StudioSimId[], points: number) {
      serial++;
      for (const [index, actor] of actors.entries()) for (const other of actors.slice(index + 1)) {
        const previous = relationship(relations, actor, other);
        relations[pairKey(actor, other)] = { affinity: Math.min(20, previous.affinity + points), encounters: previous.encounters + 1, latest: serial };
      }
      onChange({ ...relations });
    },
  };
}
