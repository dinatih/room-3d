import { createContext, useContext } from 'react';

export const AstraMultiActorContext = createContext({ targets: false });
export const useAstraMultiActor = () => useContext(AstraMultiActorContext);
