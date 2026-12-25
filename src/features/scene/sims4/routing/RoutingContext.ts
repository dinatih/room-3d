import { createContext, useContext } from 'react';
/** Zone previews render the same placements but must not write to the main navigation world. */
export const RoutingEnabledContext = createContext(true);
export const useRoutingEnabled = () => useContext(RoutingEnabledContext);
