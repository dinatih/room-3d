export type Sims4Category = 'idle' | 'walk' | 'run' | 'dance' | 'wave' | 'talk' | 'custom';

export interface Sims4ClipMeta {
  id: string;
  name: string;
  label: string;
  category: Sims4Category;
  sourceClip: string;
  ticks: number;
  fps: number;
  duration: number;
  animatedBones: number;
}

export interface Sims4ReferenceMeta {
  rigName: string;
  rigInstance: string;
  boneCount: number;
  restHeightMeters: number;
  restHeightCm: number;
  coordinateSystem: string;
  glbSizeBytes: number;
  clips: Sims4ClipMeta[];
}

export interface Sims4LoadedInfo {
  clipNames: string[];
  clipDurations: Record<string, number>;
  boneCount: number;
  measuredHeightCm: number;
  rawHeightMeters: number;
}

export const SIMS4_GLB_PATH = '/models/sims4_reference_animations.glb';
export const SIMS4_REAL_SIM_GLB_PATH = '/models/sims4_real_sim.glb';
export const SIMS4_REAL_SIM_CURVY_GLB_PATH = '/models/sims4_real_sim_curvy.glb';
export const SIMS4_REAL_SIM_THIN_GLB_PATH = '/models/sims4_real_sim_thin.glb';
export const SIMS4_REAL_SIM_FIT_GLB_PATH = '/models/sims4_real_sim_fit.glb';
export const SIMS4_REAL_SIM_PETITE_GLB_PATH = '/models/sims4_real_sim_petite.glb';
export const SIMS4_PETITE_HEIGHT_RATIO = 0.835;
export const SIMS4_META_PATH = '/models/sims4_reference_animations.meta.json';
export const SIMS4_CATALOG_PATH = '/animations/sims4/catalog.json';
export const SIMS4_OBJECTS_INDEX_PATH = '/animations/sims4/objects_index.json';
export const SIMS4_CLOTHING_INDEX_PATH = '/animations/sims4/clothing_index.json';

export interface Sims4ClothingIndexJson {
  revision: string;
  counts: {
    top: number;
    bottom: number;
    fullBody: number;
    shoes: number;
    hair: number;
    total: number;
  };
  categories: {
    top: string[];
    bottom: string[];
    fullBody: string[];
    shoes: string[];
    hair: string[];
  };
}

export interface Sims4OutfitSelection {
  revision: string;
  mainType: 't' | 'f' | 'n';
  mainIdx: number;
  bottomIdx: number;
  shoesIdx: number;
  hairIdx: number;
  mainName: string;
  bottomName: string | null;
  shoesName: string;
  hairName: string;
}

export type Sims4MorphId = 'standard' | 'curvy' | 'thin' | 'fit' | 'petite';

export interface Sims4ObjectsIndexJson {
  totalA2oCategories: number;
  matchedCategories: number;
  categories: Record<string, { name: string; inst: string }>;
}

export type Vec3Tuple = [number, number, number];
export type QuatTuple = [number, number, number, number];

export interface Sims4RigAnchor {
  pos: Vec3Tuple;
  rot: QuatTuple;
}

export type Sims4BowlPlacement =
  | { kind: 'table'; anchor: Sims4RigAnchor }
  | { kind: 'hand'; bone: Sims4PropAttachBone; transition?: { time: number; pickup: boolean; anchor?: Sims4RigAnchor } };

export type Sims4DronaFrames = Array<[number, [number, number]]>;

export interface Sims4DronaPlacement {
  gripCenter: Vec3Tuple;
  wristRotation: QuatTuple;
  wristRotationR: QuatTuple;
  frames: Sims4DronaFrames;
  profiles: Record<'squat' | 'bend' | 'high', { asset: string; frames: Sims4DronaFrames; closedDepth?: number }>;
}

export function isSims4BowlPlacementClip(clip: string): boolean {
  return /^a2o_(?:bowl_|mixingBowl_carry_)/.test(clip);
}

export interface Sims4ObjectMeta {
  bbox?: { min: Vec3Tuple; max: Vec3Tuple };
  rigAnchors?: Record<string, Sims4RigAnchor>;
}

export type Sims4PropAttachBone = 'b__R_Stigmata' | 'b__L_Stigmata' | 'b__R_Prop__' | 'b__L_Prop__';

export interface Sims4PropPalmOffset {
  pos: Vec3Tuple;
  rot: QuatTuple;
}

export interface Sims4PropAttachEvent {
  time: number;
  child: string;
  parent?: string;
  bone: Sims4PropAttachBone;
}

export interface Sims4PropVisibilityEvent {
  time: number;
  child: string;
  visible: boolean;
}

export interface Sims4PropAttachment {
  bone: Sims4PropAttachBone;
  events: Sims4PropAttachEvent[];
  visibilityEvents?: Sims4PropVisibilityEvent[];
  inheritedBones?: Record<string, Sims4PropAttachBone>;
  palmOffsets?: {
    R?: Sims4PropPalmOffset;
    L?: Sims4PropPalmOffset;
  };
}

export function isSims4SprayBottle(category: string | null): boolean {
  return category === 'spraybottle' || category === 'bottlespray';
}

export function resolveSims4PropEvent(
  category: string,
  attachment: Sims4PropAttachment | null | undefined,
  time: number,
): Sims4PropAttachEvent | undefined {
  const key = category.toLowerCase();
  const events = attachment?.events.filter(event => event.child.toLowerCase() === key) ?? [];
  let active: Sims4PropAttachEvent | undefined;
  for (const event of events) {
    if (event.time > time) break;
    active = event;
  }
  return active;
}

export function resolveSims4PropBone(
  category: string,
  attachment: Sims4PropAttachment | null | undefined,
  time: number,
): Sims4PropAttachBone | undefined {
  const key = category.toLowerCase();
  const events = attachment?.events.filter(event => event.child.toLowerCase() === key) ?? [];
  return resolveSims4PropEvent(key, attachment, time)?.bone
    ?? attachment?.inheritedBones?.[key]
    ?? events[0]?.bone;
}

export function resolveSims4PropVisible(
  category: string,
  attachment: Sims4PropAttachment | null | undefined,
  time: number,
  defaultVisible = true,
): boolean {
  const key = category.toLowerCase();
  const events = attachment?.visibilityEvents?.filter(event => event.child.toLowerCase() === key) ?? [];
  if (!events.length) return defaultVisible;
  // When a clip hides a prop at its start and shows it later, it starts hidden before the first event too.
  let visible = !(events[0].visible === false && events.some(event => event.visible));
  for (const event of events) {
    if (event.time > time) break;
    visible = event.visible;
  }
  return visible;
}

export interface Sims4ClipPlacement {
  clip: string;
  referenceNamespace: number;
  referenceName: string | null;
  subrootBone?: string | null;
  objectClip?: string | null;
  initialPosition: Vec3Tuple;
  initialRotation: QuatTuple;
  rootBindStartPos: Vec3Tuple;
  rootBindStartRot: QuatTuple;
  hasReferenceFrameChanges: boolean;
  rootIk: {
    namespace: string;
    bone: string;
    weight: number;
    pos: Vec3Tuple;
    rot: QuatTuple;
  } | null;
  handIks: Array<{
    chain: number;
    namespace: string;
    bone: string;
    weight: number;
    pos: Vec3Tuple;
    rot: QuatTuple;
    simHandPos: Vec3Tuple;
    simHandRot: QuatTuple;
  }>;
  actorIks?: Array<{
    chain: number;
    namespace: string;
    bone: string;
    weight: number;
    frame?: 'start' | 'end';
    pos: Vec3Tuple;
    rot: QuatTuple;
    simHandPos: Vec3Tuple;
  }>;
  actorBonePose?: Record<string, Sims4RigAnchor> | null;
  actorBonePoseEnd?: Record<string, Sims4RigAnchor> | null;
  partnerIkOffset?: Vec3Tuple | null;
  partnerIkYaw?: number | null;
  propAttachment?: Sims4PropAttachment | null;
  bowl?: Sims4BowlPlacement | null;
  drona?: Sims4DronaPlacement;
}

export function getSims4ClipPlacementUrl(clipName: string): string {
  return clipName.startsWith('ww-')
    ? `/animations/sims4/cache/ww/${encodeURIComponent(clipName)}.placement.json`
    : `/animations/sims4/cache/comparison/${encodeURIComponent(clipName)}.placement.json`;
}

export function getSims4ObjectAnimUrl(objectKey: string, objectClip: string): string {
  return `/animations/sims4/cache/objanim/${encodeURIComponent(objectKey)}/${encodeURIComponent(objectClip)}.glb`;
}

export function getSims4WwPropObjectUrl(guid: string): string {
  return `/animations/sims4/cache/ww/props/obj_${encodeURIComponent(guid)}.glb`;
}

export function getSims4WwPropAnimUrl(guid: string, clipName: string): string {
  return `/animations/sims4/cache/ww/props/anim_${encodeURIComponent(guid)}/${encodeURIComponent(clipName)}.glb`;
}

export type Sims4ActorPrefix = 'a' | 'a2a' | 'a2o';

export const SECTIONAL_SOFA_TRANSITION_RE = /^a2a_sectionalSofas_trans_(sit_to_intimate|intimate_to_sit)_([xy])$/i;

export function isSectionalSofaSeatedClip(clip: string): boolean {
  return /^a2a_sectionalSofas_(?:seated_|sitIntimateWatch_|sit_trans_sitIntimate)/i.test(clip)
    || SECTIONAL_SOFA_TRANSITION_RE.test(clip);
}

export interface Sims4CatalogClip {
  source: string;
  displayName?: string;
  sceneId?: string;
  actorClipNames?: string[];
  locations?: string[];
  propCount?: number;
  name: string;
  prefix: Sims4ActorPrefix;
  category: string;
  ticks: number;
  duration: number;
}

export function sims4CatalogClipKey(clip: Sims4CatalogClip): string {
  return clip.sceneId ?? clip.name;
}

export function sims4CatalogSearchText(clip: Sims4CatalogClip): string {
  return [clip.name, clip.displayName, ...(clip.actorClipNames ?? [])].join(' ').toLowerCase();
}

export interface Sims4CatalogJson {
  schemaVersion: number;
  rig: {
    name: string;
    instanceHex: string;
  };
  prefixes: Sims4ActorPrefix[];
  categories: string[];
  categoryCounts: number[];
  packages: string[];
  multiActorPairs?: Record<string, string>;
  clipObjects?: Record<string, string[]>;
  clips: Array<[string, number, number, number, number, number, number, number, number]>;
}

export const SIMS4_PREFIX_LABELS: Record<Sims4ActorPrefix | 'all', string> = {
  all: 'Tous (adultes)',
  a: 'Solo (a_)',
  a2a: 'Multi-acteurs / Social (a2a_)',
  a2o: 'Objets (a2o_)',
};

/** URL for on-demand auRig animation-only GLB loaded by Sims4ReferenceCharacter */
export function getSims4CacheAurigUrl(clipName: string): string {
  return `/animations/sims4/cache/${clipName.startsWith('ww-') ? 'ww/' : ''}${encodeURIComponent(clipName)}.aurig.glb`;
}

export function getSims4ComparisonAurigUrl(clipName: string): string {
  return clipName.startsWith('ww-')
    ? getSims4CacheAurigUrl(clipName)
    : `/animations/sims4/cache/comparison/${encodeURIComponent(clipName)}.aurig.glb`;
}

/** URL for an on-demand Sims 4 object prop GLB. */
export function getSims4CacheObjectUrl(category: string): string {
  return `/animations/sims4/cache/obj_${encodeURIComponent(category)}.glb`;
}

/** URL for on-demand custom Sims 4 outfit + body morph GLB loaded strictly inside Sims4Comparison */
export function getSims4CacheOutfitUrl(morphId: Sims4MorphId, outfit: Sims4OutfitSelection): string {
  const mainToken = outfit.mainType === 'n' ? 'n' : `${outfit.mainType}${outfit.mainIdx}`;
  return getSims4OutfitPath(outfit.revision, `${morphId}_${mainToken}_${outfit.bottomIdx}_${outfit.shoesIdx}_${outfit.hairIdx}`);
}

export function getSims4OutfitPath(revision: string, outfit: string) {
  return `/animations/sims4/cache/outfits/${revision}/outfit_${outfit}.glb`;
}

export async function loadSims4ClothingIndex(signal?: AbortSignal): Promise<Sims4ClothingIndexJson> {
  const response = await fetch(SIMS4_CLOTHING_INDEX_PATH, { signal });
  if (!response.ok) throw new Error(`Catalogue de vêtements Sims 4 indisponible (${response.status}).`);
  const index = await response.json() as Sims4ClothingIndexJson;
  if (!index.revision) throw new Error('Le catalogue de vêtements Sims 4 nécessite le serveur de conversion Vite.');
  return index;
}

const FITTED_SHORT_TOP_INCLUDE = /bra|bralette|bikini|swim|tank|cami|camisole|crop|bustier|corset|halter|tube|bodysuit|underwear|sleeveless|backless|crossstrap|bandana/i;
const FITTED_SHORT_TOP_EXCLUDE = /jacket|hoodie|sweater|cardigan|blazer|coat|parka|sweatshirt|longsleeve|bomber|vest|flannel|apron|layered|blouson/i;
const FITTED_SHORT_BOTTOM_INCLUDE = /short|bikini|swim|yoga|legging|jegging|skinny|skintight|stretch|mini|underwear|brief|boycut|shapewear|yfronts/i;
const FITTED_SHORT_BOTTOM_EXCLUDE = /bermuda|loose|boyfriend/i;
const FITTED_SHORT_FULLBODY_INCLUDE = /swim|bikini|lingerie|romper|chemise|bathingwear|athleisure|shortsoverall|shortsleather|cocktaildressshort|dressshort|mini|tankstrappy|twopiece/i;
const FITTED_SHORT_FULLBODY_EXCLUDE = /coat|robe|suit|sweater|jacket|long|maxi|apron|uniform|pajama/i;
const LIGHT_SHOES_EXCLUDE = /clown|villain/i;

function pickIndexedClothing(
  items: readonly string[],
  predicate?: (name: string) => boolean,
): { index: number; name: string } {
  const matching: number[] = [];
  if (predicate) {
    for (let i = 0; i < items.length; i++) {
      if (predicate(items[i])) matching.push(i);
    }
  }
  const index = matching.length > 0
    ? matching[Math.floor(Math.random() * matching.length)]
    : Math.floor(Math.random() * items.length);
  return { index, name: items[index] };
}

export function buildNudeSims4Outfit(
  clothingIndex: Sims4ClothingIndexJson,
  hairIdx: number,
): Sims4OutfitSelection {
  const hairList = clothingIndex.categories.hair;
  return {
    revision: clothingIndex.revision,
    mainType: 'n',
    mainIdx: 0,
    bottomIdx: -1,
    shoesIdx: -1,
    hairIdx,
    mainName: 'Nu',
    bottomName: null,
    shoesName: 'Nu',
    hairName: hairList[hairIdx] ?? '',
  };
}

export function pickRandomSims4Outfit(
  clothingIndex: Sims4ClothingIndexJson,
  fittedShortOnly = false,
): Sims4OutfitSelection | null {
  const { top, bottom, fullBody, shoes, hair } = clothingIndex.categories;
  if (shoes.length === 0 || hair.length === 0) return null;
  if (fullBody.length === 0 && (top.length === 0 || bottom.length === 0)) return null;

  const useFullBody = fullBody.length > 0 && (top.length === 0 || bottom.length === 0 || Math.random() < (fittedShortOnly ? 0.25 : 0.38));
  const mainPick = useFullBody
    ? pickIndexedClothing(fullBody, fittedShortOnly ? name => FITTED_SHORT_FULLBODY_INCLUDE.test(name) && !FITTED_SHORT_FULLBODY_EXCLUDE.test(name) : undefined)
    : pickIndexedClothing(top, fittedShortOnly ? name => FITTED_SHORT_TOP_INCLUDE.test(name) && !FITTED_SHORT_TOP_EXCLUDE.test(name) : undefined);
  const bottomPick = useFullBody
    ? { index: -1, name: null }
    : pickIndexedClothing(bottom, fittedShortOnly ? name => FITTED_SHORT_BOTTOM_INCLUDE.test(name) && !FITTED_SHORT_BOTTOM_EXCLUDE.test(name) : undefined);
  const shoesPick = pickIndexedClothing(shoes, fittedShortOnly ? name => !LIGHT_SHOES_EXCLUDE.test(name) : undefined);
  const hairPick = pickIndexedClothing(hair);

  return {
    revision: clothingIndex.revision,
    mainType: useFullBody ? 'f' : 't',
    mainIdx: mainPick.index,
    bottomIdx: bottomPick.index,
    shoesIdx: shoesPick.index,
    hairIdx: hairPick.index,
    mainName: mainPick.name,
    bottomName: bottomPick.name,
    shoesName: shoesPick.name,
    hairName: hairPick.name,
  };
}

export const SIMS4_CATEGORY_LABELS: Record<Sims4Category | 'all', string> = {
  all: 'Toutes',
  idle: 'Attente',
  walk: 'Marche',
  run: 'Course',
  dance: 'Danse',
  wave: 'Salut',
  talk: 'Discussion',
  custom: 'Autres',
};

/** Convert a Sims 4 GLB animation name (e.g. 'dance_arm_swing') to the registered room-3d animation ID ('sims4-dance-arm-swing'). */
export function sims4ClipToProjectAnimId(clipName: string): string {
  return `sims4-${clipName.replace(/_/g, '-').toLowerCase()}`;
}

/** Resolve the paired partner clip name for a Sims 4 `a2a_` multi-actor animation (`_x` <-> `_y`, `_a` <-> `_b`, `_0` <-> `_1`, `chat` <-> `listen`, etc.). Returns `null` when no distinct partner clip exists. */
export function resolveSims4PartnerClip(
  clipName: string,
  hasClip: (name: string) => boolean,
  multiActorPairs?: Record<string, string>
): string | null {
  if (!clipName.startsWith('a2a_')) return null;
  const candidates: string[] = [];

  const asmPartner = multiActorPairs?.[clipName];
  if (asmPartner) candidates.push(asmPartner);

  const swaps: ReadonlyArray<[RegExp, string]> = [
    [/_x$/, '_y'],
    [/_y$/, '_x'],
    [/_a$/, '_b'],
    [/_b$/, '_a'],
    [/_0$/, '_1'],
    [/_1$/, '_0'],
    [/_watch_y$/, '_x'],
    [/_x$/, '_watch_y'],
  ];
  for (const [pattern, replacement] of swaps) {
    if (pattern.test(clipName)) candidates.push(clipName.replace(pattern, replacement));
  }

  if (clipName.startsWith('a2a_soc_chat_')) {
    candidates.push(clipName.replace(/^a2a_soc_chat_/, 'a2a_soc_listen_'));
    const match = /^a2a_soc_chat_([a-zA-Z]+)_loop(\d+)(_seated)?_x$/.exec(clipName);
    if (match) {
      const [, mood, num, seated = ''] = match;
      candidates.push(
        `a2a_generic_GS_listen_${mood}_0${num}${seated}_x`,
        `a2a_generic_GS_listen_${mood}_breathe${seated}_x`,
        `a2a_generic_GS_listen_breathe${seated}_x`,
      );
    }
  } else if (clipName.startsWith('a2a_soc_listen_')) {
    candidates.push(clipName.replace(/^a2a_soc_listen_/, 'a2a_soc_chat_'));
  } else if (clipName.startsWith('a2a_generic_GS_listen_')) {
    const match = /^a2a_generic_GS_listen_([a-zA-Z]+)_(?:0(\d+)|breathe)(_seated)?_x$/.exec(clipName);
    if (match) {
      const [, mood, num, seated = ''] = match;
      candidates.push(`a2a_soc_chat_${mood}_loop${num ?? '1'}${seated}_x`);
    }
  }

  for (const candidate of candidates) {
    if (candidate !== clipName && hasClip(candidate)) return candidate;
  }
  return null;
}

const OBJECT_CATEGORY_ALIASES: Record<string, string> = {
  bedsleep: 'bed',
  chair: 'sit',
  couch: 'sofa',
  loveseat: 'sofa',
  diningchair: 'sit',
  computerstand: 'computer',
  laptop: 'computer',
  keyboard: 'piano',
  television: 'tv',
  mixingbowl: 'bowl',
  talkingtoilet: 'toilet',
  fishinghole: 'pond',
  rockclimbing: 'treadmill',
};

const A2A_NON_OBJECT_CATEGORIES = new Set([
  'trait',
  'template',
  'ghost',
  'werewolf',
  'retail',
  'butler',
]);

/** Resolve all indexed Sims 4 3D object categories referenced by a clip (preferring catalog clipObjects metadata over filename heuristics). */
export const LOCATION_TO_OBJECT_CATEGORY: Record<string, string> = {
  DOUBLE_BED: 'bed',
  SINGLE_BED: 'singlebed',
  BUNK_BED: 'bunkbed',
  MURPHY_DOUBLE_BED: 'murphybed',
  SOFA: 'sofa',
  LOVESEAT: 'sofa',
  LOVE_SEAT: 'sofa',
  MURPHY_LOVESEAT: 'sofa',
  BENCH_OUTDOOR: 'sofa',
  CHAIR_LIVING: 'sit',
  CHAIR_DINING: 'sit',
  CHAIR_DESK: 'sit',
  OTTOMAN: 'sit',
  CHAIR_STOOL: 'barstool',
  CHAIR_LOUNGE: 'loungechair',
  CHAIR_LOUNGE_SOFA: 'loungechair',
  CHAIR_LOUNGE_FLOAT: 'loungechair',
  HOTTUB: 'hottub',
  SHOWER: 'shower',
  SHOWER_TUB: 'showertub',
  BATHTUB: 'bathtub',
  CORNER_BATHTUB: 'hottub',
  TOILET: 'toilet',
  TOILET_STALL: 'toilet',
  COUNTER: 'counter',
  COUNTER_ISLAND: 'counter',
  COUNTER_CORNER: 'counter',
  BAR: 'bar',
  MIRROR: 'mirror',
  DOOR: 'door',
  DANCE_FLOOR: 'dancefloor',
  WORKOUT_MACHINE: 'workoutmachine',
  TREADMILL: 'treadmill',
  DESK: 'desk',
  TABLE_DINING_LONG: 'surface',
  TABLE_DINING_SHORT: 'surface',
  TABLE_DINING_2X: 'surface',
  TABLE_DINING_3X: 'surface',
  TABLE_COFFEE: 'surface',
  TABLE_PICNIC: 'surface',
  DINNING_TABLE: 'surface',
};

export function resolveMissingSims4ObjectCategories(
  clipName: string,
  objectsIndex: Sims4ObjectsIndexJson | null,
  clipObjects?: Record<string, string[]>,
  hasFallback?: (category: string) => boolean
): string[] {
  if (!objectsIndex) return [];
  const declared = clipObjects?.[clipName] ?? [];
  return declared.filter(cat => !objectsIndex.categories[cat] && !hasFallback?.(cat));
}

export function resolveSims4ObjectCategories(
  clipName: string,
  catalogClip: Pick<Sims4CatalogClip, 'prefix' | 'category' | 'locations'> | null,
  objectsIndex: Sims4ObjectsIndexJson | null,
  clipObjects?: Record<string, string[]>,
  hasFallback?: (category: string) => boolean
): string[] {
  if (!objectsIndex) return [];
  const declared = clipObjects?.[clipName] ?? [];
  const indexed = declared.filter(cat => Boolean(objectsIndex.categories[cat]) || Boolean(hasFallback?.(cat)));
  const named = resolveSims4ObjectCategory(clipName, catalogClip, objectsIndex, hasFallback);
  if (/(?:^|_)murphyBed(?:_|$)/i.test(clipName) && objectsIndex.categories.murphybed) {
    return ['murphybed', ...indexed.filter(cat => cat !== 'bed' && cat !== 'murphybed')];
  }
  // sitTemplate describes the pose. Use the actual object's slots when the clip names the furniture.
  if (named && ['hottub', 'loungechair', 'sofa', 'toilet'].includes(named) && declared.includes('sit')) {
    return [...new Set([named, ...indexed.filter(cat => cat !== 'sit')])];
  }
  if (named === 'phone' && !indexed.includes('cellphone')) return [...new Set([...indexed, named])];
  if (named === 'drinkcuptea' || named === 'drinkcupteahandle' || named === 'laundrybag'
    || (named === 'bowl' && isSims4BowlPlacementClip(clipName))) {
    return [...new Set([...indexed, named])];
  }
  if (declared.length > 0) return indexed;
  if (named) return [named];
  for (const loc of catalogClip?.locations ?? []) {
    const mapped = LOCATION_TO_OBJECT_CATEGORY[loc.trim().toUpperCase()];
    if (mapped && (objectsIndex.categories[mapped] || hasFallback?.(mapped))) return [mapped];
  }
  return [];
}

/** Resolve an indexed Sims 4 3D object category for `a2o_` and object-based `a2a_` (e.g. `a2a_bed_*`) clips. */
export function resolveSims4ObjectCategory(
  clipName: string,
  catalogClip: Pick<Sims4CatalogClip, 'prefix' | 'category'> | null,
  objectsIndex: Sims4ObjectsIndexJson | null,
  hasFallback?: (category: string) => boolean
): string | null {
  if (!objectsIndex) return null;
  if (clipName.toLowerCase().includes('soccerball') && !objectsIndex.categories['soccerball']) return 'soccerball';
  const isA2o = catalogClip?.prefix === 'a2o' || clipName.startsWith('a2o_');
  const isA2a = catalogClip?.prefix === 'a2a' || clipName.startsWith('a2a_');
  if (!isA2o && !isA2a) return null;

  const rawCat = (catalogClip?.category || clipName.split('_')[1] || '').toLowerCase();
  if (!rawCat) return null;
  if (isA2a && A2A_NON_OBJECT_CATEGORIES.has(rawCat)) return null;

  const mapped = OBJECT_CATEGORY_ALIASES[rawCat] ?? rawCat;
  if (mapped === 'soccerball' && !objectsIndex.categories[mapped]) return 'soccerball';
  return objectsIndex.categories[mapped] || hasFallback?.(mapped) ? mapped : null;
}

/** Suggested matching non-Sims4 project animation id by category */
export const SIMS4_CATEGORY_TO_PROJECT_ANIM: Record<Sims4Category, string> = {
  idle: 'idle',
  walk: 'walking',
  run: 'running',
  dance: 'dance',
  wave: 'waving',
  talk: 'talking',
  custom: 'idle',
};
