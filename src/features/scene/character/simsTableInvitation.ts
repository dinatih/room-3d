import type { AgentInstruction } from '../ai/aiTypes';
import { OccupancyManager } from '../ai/occupancyManager';
import { SIMS_TABLE } from '../simsDining';
import type { SimsCommandRequest } from './simsaCommands';
import { tableRoute } from './simsaLife';
import { EXTRA_SIMS, type ExtraSim } from './simsProfiles';

type ActorId = ExtraSim['id'];
type Place = { route: AgentInstruction[]; arrived: boolean; played: boolean; left: boolean };

export type SimsTableInvitation = {
  host: ActorId;
  meal: boolean;
  request?: SimsCommandRequest;
  places: Map<ActorId, Place>;
  aborted: boolean;
};

export function createSimsTableInvitations() {
  const guests = new Map<ActorId, () => boolean>();
  let current: SimsTableInvitation | undefined;
  const release = (id: ActorId, place: Place) => OccupancyManager.releaseSlot(SIMS_TABLE, place.route[0].slotId!, id);
  return {
    get current() { return current; },
    register(id: ActorId, canAccept: () => boolean) {
      guests.set(id, canAccept);
      return () => {
        guests.delete(id);
        if (current?.places.has(id)) {
          current.aborted = true;
          for (const [actor, place] of current.places) release(actor, place);
          current = undefined;
        }
      };
    },
    invite(host: ActorId, meal: boolean, request?: SimsCommandRequest) {
      if (current) return false;
      const guest = EXTRA_SIMS.find(actor => actor.id !== host)!.id;
      if (!guests.get(guest)?.()) return false;
      const places = new Map<ActorId, Place>();
      for (const id of [host, guest]) {
        const route = tableRoute(id, meal ? 'eat' : id === host ? 'tableTalk' : 'tableListen');
        if (!route.length || !OccupancyManager.claimSlot(SIMS_TABLE, route[0].slotId!, id)) {
          for (const [actor, place] of places) release(actor, place);
          return false;
        }
        places.set(id, { route, arrived: false, played: false, left: false });
      }
      current = { host, meal, request, places, aborted: false };
      return true;
    },
    leave(invitation: SimsTableInvitation, id: ActorId) {
      const place = invitation.places.get(id)!;
      if (!place.played) invitation.aborted = true;
      place.left = true;
      release(id, place);
      if (current === invitation && [...invitation.places.values()].every(item => item.left)) current = undefined;
    },
  };
}
