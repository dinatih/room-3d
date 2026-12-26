import { createStore } from 'zustand';
import type { HugControls } from '../../../sims4-comparison/sims4Hug';
import type { SimsActivityStatus } from './activity';
import type { BuffStates } from './buffs';
import type { SimsRelations } from './relationships';
import type { SimsAppointment } from './agenda';
import type { SimsGroupSnapshot } from '../interactions/multiActorScenes';
import type { SimsSocialInteraction } from '../interactions/social';
import type { SimsCommandQueues } from '../interactions/commands';
import { initialFurnitureContacts, saveFurnitureContacts, type FurnitureContacts } from '../postures/furnitureContacts';
import { loadSimsHousehold, type SimsHouseholdState } from './household';

interface SimsUiState {
  status: SimsActivityStatus;
  moods: BuffStates;
  household: SimsHouseholdState;
  relations: SimsRelations;
  group: SimsGroupSnapshot | undefined;
  social: SimsSocialInteraction | undefined;
  commands: SimsCommandQueues;
  agendaChanges: SimsAppointment[] | undefined;
  furnitureContacts: FurnitureContacts;
  hugControls: HugControls;
}

export function createSimsUi() {
  const store = createStore<SimsUiState>(() => ({
    status: 'loading',
    moods: {},
    household: loadSimsHousehold(window.localStorage),
    relations: {},
    group: undefined,
    social: undefined,
    commands: {},
    agendaChanges: undefined,
    furnitureContacts: initialFurnitureContacts(),
    hugControls: { showContacts: false, paused: false, ik: true },
  }));

  return {
    ...store,
    setStatus: (status: SimsActivityStatus) => store.setState({ status }),
    setMoods: (moods: BuffStates) => store.setState({ moods }),
    setHousehold: (household: SimsHouseholdState) => store.setState({ household }),
    setRelations: (relations: SimsRelations) => store.setState({ relations }),
    setGroup: (group: SimsGroupSnapshot | undefined) => store.setState({ group }),
    setSocial: (social: SimsSocialInteraction | undefined) => store.setState({ social }),
    setCommands: (commands: SimsCommandQueues) => store.setState({ commands }),
    setAgendaChanges: (agendaChanges: SimsAppointment[]) => store.setState({ agendaChanges }),
    setFurnitureContacts(furnitureContacts: FurnitureContacts) {
      if (furnitureContacts.calibrations !== store.getState().furnitureContacts.calibrations) {
        saveFurnitureContacts(furnitureContacts.calibrations);
      }
      store.setState({ furnitureContacts });
    },
    setHugControls: (hugControls: HugControls) => store.setState({ hugControls }),
    resumeFurniture() {
      const { furnitureContacts } = store.getState();
      if (furnitureContacts.paused) store.setState({ furnitureContacts: { ...furnitureContacts, paused: false } });
    },
    resumeHug() {
      const { hugControls } = store.getState();
      if (hugControls.paused) store.setState({ hugControls: { ...hugControls, paused: false } });
    },
  };
}

export type SimsUiStore = ReturnType<typeof createSimsUi>;
