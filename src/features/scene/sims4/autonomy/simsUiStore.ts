import { createStore } from 'zustand';
import type { HugControls } from '../../../sims4-comparison/sims4Hug';
import type { SimsActivityStatus } from './simsActivity';
import type { SimsMoods } from './simsMoods';
import type { SimsRelations } from './simsRelationships';
import type { ServicePlate } from '../interactions/simsMealService';
import type { SimsGroupSnapshot } from '../interactions/simsMultiActorScenes';
import type { SimsSocialInteraction } from '../interactions/simsSocial';
import type { SimsCommandQueues } from '../interactions/simsaCommands';
import type { SimsAppointment } from './simsAgenda';
import { initialFurnitureContacts, saveFurnitureContacts, type FurnitureContacts } from '../postures/simsFurnitureContacts';
import { loadSimsHousehold, type SimsHouseholdState } from './simsHousehold';

interface SimsUiState {
  status: SimsActivityStatus;
  moods: SimsMoods;
  household: SimsHouseholdState;
  relations: SimsRelations;
  plates: ServicePlate[];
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
    plates: [],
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
    setMoods: (moods: SimsMoods) => store.setState({ moods }),
    setHousehold: (household: SimsHouseholdState) => store.setState({ household }),
    setRelations: (relations: SimsRelations) => store.setState({ relations }),
    setPlates: (plates: ServicePlate[]) => store.setState({ plates }),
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
