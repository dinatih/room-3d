/**
 * Cecotec ReadyWarm 5350 Power Box Ceramic Connected (Ref. 05822)
 * Controls and sensor definitions for Home Assistant integration + local simulation.
 *
 * Official manual features:
 * - Physical side rocker switch (I / O)
 * - Power ON / Standby
 * - Modes: fan (ventilation "--"), eco (1000 W), max (2000 W), auto (thermostat)
 * - Target temperature (ST): 10..49 °C
 * - Motorized oscillating lower louver flap
 * - Timer: Off or 1h..12h auto shut-off / scheduled start
 * - Open-window detection mode
 * - Child lock
 * - Weekly schedule indicator
 * - Display clock source: real-world time or virtual scene time (simulationTime.ts)
 * - Room temperature (RT): read from Home Assistant sensor when linked, else local fallback
 * - Wi-Fi indicator: live HA connection state when linked, else local toggle
 */

export type CecotecMode = 'fan' | 'eco' | 'max' | 'auto';
export type CecotecClockSource = 'real' | 'virtual';

export const CECOTEC_MODES: readonly CecotecMode[] = ['fan', 'eco', 'max', 'auto'];
export const CECOTEC_MODE_LABELS: Record<CecotecMode, string> = {
  fan: 'Ventilateur (--)',
  eco: 'Eco · 1000 W',
  max: 'Max · 2000 W',
  auto: 'Auto · Thermostat',
};

export const CECOTEC_TIMERS = ['Off', ...Array.from({ length: 12 }, (_, i) => `${i + 1}h`)] as const;
export const CECOTEC_TEMPS = Array.from({ length: 40 }, (_, i) => i + 10); // 10..49 °C (official manual)
export const CECOTEC_ROOM_TEMPS = Array.from({ length: 31 }, (_, i) => i + 10); // 10..40 °C local simulation

/** Real Home Assistant-backed controls (climate / select / switch entities). */
export const CECOTEC_HA_CONTROLS = {
  cecotecPower: { entity: 'climate.readywarm_5350', label: 'Alimentation', initialValue: true },
  cecotecMode: { entity: 'climate.readywarm_5350', label: 'Mode', values: [...CECOTEC_MODES], initialValue: 'max' as CecotecMode },
  cecotecTemperature: { entity: 'climate.readywarm_5350', label: 'Température cible (ST)', values: CECOTEC_TEMPS, initialValue: 23 },
  cecotecOscillation: { entity: 'climate.readywarm_5350', label: 'Oscillation volet', initialValue: true },
  cecotecTimer: { entity: 'select.readywarm_5350_timer', label: 'Minuterie', values: [...CECOTEC_TIMERS], initialValue: 'Off' },
  cecotecWindowOpen: { entity: 'switch.readywarm_5350_open_window', label: 'Fenêtre ouverte', initialValue: false },
  cecotecChildLock: { entity: 'switch.readywarm_5350_child_lock', label: 'Verrouillage enfant', initialValue: false },
  cecotecWeeklySchedule: { entity: 'switch.readywarm_5350_weekly_schedule', label: 'Prog. hebdomadaire', initialValue: false },
} satisfies Record<string, { entity: string; label: string; values?: (string | number)[]; initialValue: string | number | boolean }>;

/** Scene/display controls always available locally (even while HA is linked). */
export const CECOTEC_LOCAL_CONTROLS = {
  cecotecSwitch: { label: 'Interrupteur latéral (I/O)', initialValue: true },
  cecotecClockSource: { label: 'Horloge affichée', values: ['real', 'virtual'] as CecotecClockSource[], initialValue: 'real' as CecotecClockSource },
  cecotecRoomTemp: { label: 'Température ambiante (RT sim.)', values: CECOTEC_ROOM_TEMPS, initialValue: 21 },
  cecotecWifi: { label: 'Wi-Fi (simulation)', initialValue: true },
} satisfies Record<string, { label: string; values?: (string | number)[]; initialValue: string | number | boolean }>;

export const CECOTEC_HEATER_CONTROLS = {
  ...CECOTEC_LOCAL_CONTROLS,
  ...CECOTEC_HA_CONTROLS,
};

export type CecotecHaAction = keyof typeof CECOTEC_HA_CONTROLS;
export type CecotecHeaterAction = keyof typeof CECOTEC_HEATER_CONTROLS;

export const CECOTEC_HA_ACTION_IDS = Object.keys(CECOTEC_HA_CONTROLS) as CecotecHaAction[];
export const CECOTEC_HEATER_ACTION_IDS = Object.keys(CECOTEC_HEATER_CONTROLS) as CecotecHeaterAction[];

export const isCecotecHaAction = (key: string): key is CecotecHaAction =>
  Object.prototype.hasOwnProperty.call(CECOTEC_HA_CONTROLS, key);

export const isCecotecHeaterAction = (key: string): key is CecotecHeaterAction =>
  Object.prototype.hasOwnProperty.call(CECOTEC_HEATER_CONTROLS, key);

export const CECOTEC_HEATER_SENSORS = {
  'climate.readywarm_5350': 'Thermostat ReadyWarm 5350',
  'sensor.salle_de_bain_temperature': 'Température SDB (réelle)',
  'sensor.salle_de_bain_humidite': 'Humidité SDB',
} as const;

/** Map Home Assistant climate state to ReadyWarm 5350 mode. */
export function haClimateToCecotecMode(state?: string, preset?: string | null): CecotecMode | undefined {
  if (!state || state === 'unavailable' || state === 'unknown') return undefined;
  const p = String(preset ?? '').toLowerCase();
  if (p.includes('eco') || p.includes('low')) return 'eco';
  if (p.includes('boost') || p.includes('max') || p.includes('high') || p.includes('turbo')) return 'max';
  if (p.includes('auto')) return 'auto';
  if (state === 'fan_only') return 'fan';
  if (state === 'auto' || state === 'heat_cool') return 'auto';
  if (state === 'heat') return 'max';
  return undefined;
}

/** Map ReadyWarm 5350 mode to Home Assistant climate hvac_mode / preset_mode. */
export function cecotecModeToHaClimate(mode: CecotecMode): { hvac_mode: string; preset_mode?: string } {
  switch (mode) {
    case 'fan':
      return { hvac_mode: 'fan_only' };
    case 'eco':
      return { hvac_mode: 'heat', preset_mode: 'eco' };
    case 'max':
      return { hvac_mode: 'heat', preset_mode: 'boost' };
    case 'auto':
      return { hvac_mode: 'auto' };
  }
}

/** Format an action's label for PieMenu / sidepanel / previews. */
export function formatCecotecActionLabel(id: CecotecHeaterAction, value: unknown): string {
  const cfg = CECOTEC_HEATER_CONTROLS[id];
  if (id === 'cecotecMode') {
    const label = CECOTEC_MODE_LABELS[value as CecotecMode] ?? (value === undefined ? '—' : String(value));
    return `Mode : ${label}`;
  }
  if (id === 'cecotecClockSource') {
    return `Horloge : ${value === 'virtual' ? 'Virtuelle (scène)' : 'Réelle (système)'}`;
  }
  if (id === 'cecotecTemperature' || id === 'cecotecRoomTemp') {
    return `${cfg.label} : ${value === undefined ? '—' : `${value} °C`}`;
  }
  if (id === 'cecotecSwitch') {
    return `Interrupteur : ${value === false ? 'O (coupé)' : 'I (alimenté)'}`;
  }
  if (typeof value === 'boolean') {
    return `${cfg.label} : ${value ? 'Oui' : 'Non'}`;
  }
  return `${cfg.label} : ${value === undefined ? '—' : String(value)}`;
}
