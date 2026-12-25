import { distance, type Point } from './geometry';

export type Passage = { label: string; center: Point; across: Point; width: number };
type Intent = { id: string; from: Point; toward: Point; radius: number };
type Yield = { to: string; passage: Passage; bank: number; place: Point };

function coordinates(passage: Passage, point: Point) {
  const x = point.x - passage.center.x, z = point.z - passage.center.z;
  return { side: x * passage.across.x + z * passage.across.z, depth: -x * passage.across.z + z * passage.across.x };
}

function approaching(passage: Passage, intent: Intent) {
  const { side, depth } = coordinates(passage, intent.from);
  const goal = coordinates(passage, intent.toward);
  if (Math.abs(depth) > passage.width || Math.abs(side) > passage.width / 2 + intent.radius
    || depth === 0 || depth * goal.depth > 0) return 0;
  const crossing = side + (goal.side - side) * depth / (depth - goal.depth);
  return Math.abs(crossing) <= passage.width / 2 ? Math.sign(depth) : 0;
}

export function createSimsPassing(passages: Passage[]) {
  const intents = new Map<string, Intent>();
  const yielding = new Map<string, Yield>();
  return {
    forget(id: string) { intents.delete(id); yielding.delete(id); },
    step(intent: Intent, isFree: (point: Point) => boolean, travel: number) {
      intents.set(intent.id, intent);
      let plan = yielding.get(intent.id);
      if (plan) {
        const peer = intents.get(plan.to);
        if (!peer || coordinates(plan.passage, peer.from).depth * plan.bank > intent.radius + peer.radius || !isFree(plan.place)) {
          yielding.delete(intent.id);
          plan = undefined;
        }
      }
      if (!plan) for (const passage of passages) {
        const bank = approaching(passage, intent);
        if (!bank) continue;
        const ownDepth = Math.abs(coordinates(passage, intent.from).depth);
        const peer = [...intents.values()].find(peer => {
          if (peer.id === intent.id || yielding.has(peer.id) || approaching(passage, peer) !== -bank) return false;
          const peerDepth = Math.abs(coordinates(passage, peer.from).depth);
          return peerDepth < ownDepth || peerDepth === ownDepth && peer.id < intent.id;
        });
        if (!peer) continue;
        const separation = intent.radius + peer.radius;
        const lateral = passage.width / 2 + intent.radius;
        const depth = Math.max(ownDepth, separation) * bank;
        const { center, across } = passage;
        const candidates = [depth, depth + bank * separation].flatMap(d => [lateral, -lateral].map(side => ({
          x: center.x + across.x * side - across.z * d,
          z: center.z + across.z * side + across.x * d,
        }))).sort((a, b) => distance(intent.from, a) - distance(intent.from, b));
        const place = candidates.find(isFree);
        if (!place) continue;
        plan = { place, passage, bank, to: peer.id };
        yielding.set(intent.id, plan);
        break;
      }
      if (!plan) return;
      const remaining = distance(intent.from, plan.place);
      const position = remaining <= travel ? plan.place : {
        x: intent.from.x + (plan.place.x - intent.from.x) * travel / remaining,
        z: intent.from.z + (plan.place.z - intent.from.z) * travel / remaining,
      };
      return { position, to: plan.to, label: plan.passage.label };
    },
  };
}
