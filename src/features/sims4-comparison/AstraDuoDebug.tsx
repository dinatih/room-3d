import { createContext, useContext } from 'react';

export const AstraDuoContext = createContext({ adapt: false, targets: false });
export const useAstraDuo = () => useContext(AstraDuoContext);
