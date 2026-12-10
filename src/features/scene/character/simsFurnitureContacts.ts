import type { AnimationAction } from 'three';

export const FURNITURE_CONTACTS = {
  sofa: 'Dos · canapé Est',
  seat: 'Assise · canapé ou lit',
  bath: 'Pieds · baignoire',
  counter: 'Main · plan de travail',
  fridge: 'Poignée · frigo',
  oven: 'Poignée · four',
  sink: 'Main · vaisselle',
  shower: 'Pieds · douche',
} as const;
export type FurnitureContact = keyof typeof FURNITURE_CONTACTS;
export const FURNITURE_ANCHORS: Record<FurnitureContact, string> = {
  sofa: 'SimsEastSofaSupport', bath: 'SimsBathFloor', counter: 'SimsWorktop',
  fridge: 'FridgeDoorGrip', oven: 'SimsOvenGrip', sink: 'SimsKitchenSink', shower: 'SimsShowerFloor', seat: '',
};
type Offset = [number, number, number];
type Offsets = Partial<Record<FurnitureContact, Offset>>;
type ModelOffsets = { furniture: Offsets; animations: Record<string, Offsets> };
type Calibrations = ModelOffsets & { models: Record<string, ModelOffsets> };
export type FurnitureContacts = {
  target: FurnitureContact;
  show: boolean;
  paused: boolean;
  ik: boolean;
  calibrations: Calibrations;
};

const STORAGE_KEY = 'room-3d:sims-furniture-contacts';
const ZERO: Readonly<Offset> = [0, 0, 0];
// The native Sims 4 bath clip extends past our 150 cm tub; shifting -25 cm along
// local Z seats the back against the rear rim while keeping the feet inside.
const DEFAULT_OFFSETS: Partial<Record<FurnitureContact, Readonly<Offset>>> = {
  bath: [0, 0, -25],
};

function readOffsets(value: unknown): Offsets {
  if (!value || typeof value !== 'object') return {};
  const data = value as Record<string, unknown>;
  const offsets: Offsets = {};
  for (const contact of Object.keys(FURNITURE_CONTACTS) as FurnitureContact[]) {
    const offset = data[contact];
    if (Array.isArray(offset) && offset.length === 3 && offset.every(Number.isFinite)) offsets[contact] = offset as Offset;
  }
  return offsets;
}

export function initialFurnitureContacts(): FurnitureContacts {
  const empty = { furniture: {}, animations: {}, models: {} };
  const defaults: FurnitureContacts = { target: 'sofa', show: false, paused: false, ik: true, calibrations: empty };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Calibrations> | null;
    if (!saved) return defaults;
    const read = (scope: Partial<ModelOffsets>) => ({ furniture: readOffsets(scope.furniture),
      animations: Object.fromEntries(Object.entries(scope.animations ?? {}).map(([clip, offsets]) => [clip, readOffsets(offsets)])) });
    return { ...defaults, calibrations: { ...read(saved),
      models: Object.fromEntries(Object.entries(saved.models ?? {}).map(([model, offsets]) => [model, read(offsets)])) } };
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof DOMException)) throw error;
    return defaults;
  }
}

export function saveFurnitureContacts(calibrations: Calibrations) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(calibrations)); }
  catch (error) { if (!(error instanceof DOMException)) throw error; }
}

export function furnitureOffset({ calibrations }: FurnitureContacts, contact: FurnitureContact, clip?: string, model?: string): Readonly<Offset> {
  const specific = model ? calibrations.models[model] : undefined;
  return (clip ? specific?.animations[clip]?.[contact] : undefined) ?? specific?.furniture[contact]
    ?? (clip ? calibrations.animations[clip]?.[contact] : undefined) ?? calibrations.furniture[contact]
    ?? DEFAULT_OFFSETS[contact] ?? ZERO;
}

export function editFurnitureOffset(settings: FurnitureContacts, clip: string | undefined, offset?: Offset, model?: string): FurnitureContacts {
  const { target, calibrations } = settings;
  const scope = model ? calibrations.models[model] ?? { furniture: {}, animations: {} } : calibrations;
  const offsets = { ...(clip ? scope.animations[clip] : scope.furniture) };
  if (offset) offsets[target] = offset;
  else delete offsets[target];
  const updated = { furniture: clip ? scope.furniture : offsets, animations: { ...scope.animations } };
  if (clip && Object.keys(offsets).length) updated.animations[clip] = offsets;
  else if (clip) delete updated.animations[clip];
  return { ...settings, calibrations: model ? { ...calibrations, models: { ...calibrations.models, [model]: updated } }
    : { ...calibrations, ...updated } };
}

// Navigation enters from the front. The lounge pose turns so the head rests toward
// the raised armrest at the +Z end of the east sofa.
export const LOUNGE_YAW_OFFSET = -Math.PI / 2;

// Upholstery top in cm. The calibrated auRig posture rests at 0.332 m
// above the floor on the source rig, before either avatar is scaled.
export const SOFA_CUSHION_TOP = 48.4;
export const LOUNGE_SUPPORT_Y = 0.332;

export function loungeWeight(action: AnimationAction, entry: boolean, exit: boolean, seated: boolean) {
  if (seated) return 1;
  if (!entry && !exit) return 0;
  const progress = Math.min(1, action.time / action.getClip().duration);
  return entry ? progress : 1 - progress;
}
