import { createContext, useContext } from 'react';

export const AstraDuoContext = createContext({ targets: false });
export const useAstraDuo = () => useContext(AstraDuoContext);
