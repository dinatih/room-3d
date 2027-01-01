import { SIMS4_LUCIA_GLB_PATH, SIMS4_LUCIA_SCALE } from '../sims4-comparison/sims4Lucia';
import { SIMS4_MARISSA_GLB_PATH, SIMS4_MARISSA_SCALE } from '../sims4-comparison/sims4Marissa';
import { SIMS4_EXTRA_PRESETS } from '../sims4-comparison/sims4Characters';
import { SIMS4_REAL_SIM_GLB_PATH } from '../sims4-comparison/sims4Types';
import { SIMS4_PACK_NAMES } from '../sims4-comparison/sims4PackNames';

export const API = '/api/sims4-styles';

export const ACTORS = {
  dinatih: { name: 'dinatih', path: '/models/dinatih_underwear.glb', frame: 'male', scale: 100 },
  standard: { name: 'Sims standard', path: SIMS4_REAL_SIM_GLB_PATH, frame: 'female', scale: 100 },
  marissa: { name: 'Marissa Sims', path: SIMS4_MARISSA_GLB_PATH, frame: 'female', scale: SIMS4_MARISSA_SCALE },
  rosanna: { name: 'Rosanna Sims', path: SIMS4_EXTRA_PRESETS.rosanna.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.rosanna.scale },
  delphina: { name: 'Delphina Sims', path: SIMS4_EXTRA_PRESETS.delphina.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.delphina.scale },
  cha: { name: 'Cha Sims', path: SIMS4_EXTRA_PRESETS.cha.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.cha.scale },
  sabira: { name: 'Sabira Sims', path: SIMS4_EXTRA_PRESETS.sabira.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.sabira.scale },
  sara: { name: 'Sara Sims', path: SIMS4_EXTRA_PRESETS.sara.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.sara.scale },
  helena: { name: 'Helena Sims', path: SIMS4_EXTRA_PRESETS.helena.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.helena.scale },
  lucia: { name: 'Lucia Sims', path: SIMS4_LUCIA_GLB_PATH, frame: 'female', scale: SIMS4_LUCIA_SCALE },
  inyeong: { name: 'Inyeong Sims', path: SIMS4_EXTRA_PRESETS.inyeong.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.inyeong.scale },
  angelina: { name: 'Angelina Sims', path: SIMS4_EXTRA_PRESETS.angelina.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.angelina.scale },
  sandra: { name: 'Sandra Sims', path: SIMS4_EXTRA_PRESETS.sandra.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.sandra.scale },
  safa: { name: 'Safa Sims', path: SIMS4_EXTRA_PRESETS.safa.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.safa.scale },
  rajaa: { name: 'Rajaa Sims', path: SIMS4_EXTRA_PRESETS.rajaa.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.rajaa.scale },
  lgbta: { name: 'LGBTA Sims', path: SIMS4_EXTRA_PRESETS.lgbta.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.lgbta.scale },
  romana: { name: 'Romana Sims', path: SIMS4_EXTRA_PRESETS.romana.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.romana.scale },
  mariea: { name: 'Marie-A Sims', path: SIMS4_EXTRA_PRESETS.mariea.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.mariea.scale },
  jennya: { name: 'Jennya Sims', path: SIMS4_EXTRA_PRESETS.jennya.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.jennya.scale },
  coralia: { name: 'Coralia Sims', path: SIMS4_EXTRA_PRESETS.coralia.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.coralia.scale },
  julia: { name: 'Julia Sims', path: SIMS4_EXTRA_PRESETS.julia.glbPath, frame: 'female', scale: SIMS4_EXTRA_PRESETS.julia.scale },
  curvy: { name: 'Bertha', path: null, frame: 'female', scale: 100 },
} as const;

export type Actor = keyof typeof ACTORS;
export type Frame = typeof ACTORS[Actor]['frame'];

const SLOT_GROUPS = {
  hair: {
    label: 'Coiffures', icon: 'scissors', slots: { hair: 'Coiffure', hairColor: 'Couleur de cheveux' },
  },
  fullBody: {
    label: 'Tenues', icon: 'person-standing-dress', slots: { fullBody: 'Tenue complète' },
  },
  top: { label: 'Hauts', icon: 'layout-text-window', slots: { top: 'Haut' } },
  bottom: { label: 'Bas', icon: 'columns', slots: { bottom: 'Bas' } },
  shoes: { label: 'Chaussures', icon: 'tag', slots: { shoes: 'Chaussures' } },
  accessory: {
    label: 'Accessoires', icon: 'gem', slots: {
      hat: 'Chapeau', accessory: 'Accessoire de taille', earrings: 'Boucles d’oreilles',
      glasses: 'Lunettes', necklace: 'Collier', gloves: 'Gants', braceletLeft: 'Bracelet gauche',
      braceletRight: 'Bracelet droit', lipRingLeft: 'Piercing lèvre gauche', lipRingRight: 'Piercing lèvre droite',
      noseRingLeft: 'Piercing nez gauche', noseRingRight: 'Piercing nez droit', browRingLeft: 'Piercing sourcil gauche',
      browRingRight: 'Piercing sourcil droit', indexRingLeft: 'Bague index gauche', indexRingRight: 'Bague index droit',
      thirdRingLeft: 'Bague annulaire gauche', thirdRingRight: 'Bague annulaire droit', middleRingLeft: 'Bague majeur gauche',
      middleRingRight: 'Bague majeur droit', socks: 'Chaussettes', tights: 'Collants', fingernails: 'Ongles des mains',
      toenails: 'Ongles des pieds', backAttachment: 'Accessoire de dos',
    },
  },
  face: {
    label: 'Visage', icon: 'stars', slots: {
      beard: 'Barbe et moustache', lipstick: 'Rouge à lèvres', eyeshadow: 'Ombre à paupières', eyeliner: 'Eyeliner',
      blush: 'Fard à joues', facePaint: 'Maquillage du visage', eyebrows: 'Sourcils', eyes: 'Couleur des yeux',
      eyesSecondary: 'Couleur secondaire des yeux', eyelashes: 'Cils', forehead: 'Rides du front', freckles: 'Taches de rousseur',
      dimpleLeft: 'Fossette gauche', dimpleRight: 'Fossette droite', lipMoleLeft: 'Grain de beauté lèvre gauche',
      lipMoleRight: 'Grain de beauté lèvre droite', cheekMoleLeft: 'Grain de beauté joue gauche',
      cheekMoleRight: 'Grain de beauté joue droite', mouthCrease: 'Plis de la bouche', noseColor: 'Couleur du nez',
      acne: 'Acné', pubertyAcne: 'Acné adolescente', faceScar: 'Cicatrice du visage',
      faceBirthmark: 'Tache de naissance du visage', faceMole: 'Grain de beauté du visage',
    },
  },
  body: {
    label: 'Corps', icon: 'person-standing', slots: {
      skinDetail: 'Détail de peau', forearmScar: 'Cicatrice d’avant-bras', bite: 'Morsure', bodyFreckles: 'Taches de rousseur du corps',
      bodyHairArm: 'Pilosité des bras', bodyHairLeg: 'Pilosité des jambes', bodyHairChest: 'Pilosité du torse', bodyHairBack: 'Pilosité du dos',
      armScarLeft: 'Cicatrice bras gauche', armScarRight: 'Cicatrice bras droit', chestScar: 'Cicatrice du torse', backScar: 'Cicatrice du dos',
      legScarLeft: 'Cicatrice jambe gauche', legScarRight: 'Cicatrice jambe droite', backBirthmark: 'Tache de naissance du dos',
      chestBirthmark: 'Tache de naissance du torse', armBirthmark: 'Tache de naissance des bras', legBirthmark: 'Tache de naissance des jambes',
      chestMole: 'Grain de beauté du torse', backMole: 'Grain de beauté du dos', chestStretchmarks: 'Vergetures du torse',
      backStretchmarks: 'Vergetures du dos', tattooForearmLeft: 'Tatouage avant-bras gauche', tattooArmLeft: 'Tatouage bras gauche',
      tattooForearmRight: 'Tatouage avant-bras droit', tattooArmRight: 'Tatouage bras droit', tattooLegLeft: 'Tatouage jambe gauche',
      tattooLegRight: 'Tatouage jambe droite', tattooLowerBack: 'Tatouage bas du dos', tattooUpperBack: 'Tatouage haut du dos',
      tattooAbdomen: 'Tatouage abdomen', tattooChest: 'Tatouage poitrine',
    },
  },
} as const;

export const CATEGORIES = { all: { label: 'Tout', icon: 'grid', slots: {} }, ...SLOT_GROUPS };
export type Category = keyof typeof CATEGORIES;
export const SLOT_LABELS: Record<string, string> = Object.assign({}, ...Object.values(SLOT_GROUPS).map(group => group.slots));

export interface StylePart {
  id: string;
  name: string;
  slot: string;
  male: boolean;
  female: boolean;
  package: string;
  pack: string;
  colors: string[];
  thumbnails: Frame[];
  tags: number[];
}

export interface StyleCatalog {
  items: StylePart[];
  presets: Record<Actor, string[]>;
}

export interface PartGroup {
  title: string;
  parts: StylePart[];
}

export function packLabel(pack: string) {
  if (pack === 'BASE') return 'Jeu de base';
  return SIMS4_PACK_NAMES[pack] ? `${pack} · ${SIMS4_PACK_NAMES[pack]}` : `Pack ${pack}`;
}

function humanize(text: string) {
  const label = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function casName(part: StylePart) {
  const segments = part.name.split('_');
  if (segments.length < 3) return { model: segments.length === 2 ? segments[1] : part.name, variant: '' };
  return { model: segments.slice(1, -1).join('_'), variant: segments[segments.length - 1] };
}

export function variantLabel(part: StylePart) {
  return humanize(casName(part).variant) || 'Variante d’origine';
}

export function groupParts(parts: StylePart[]) {
  const groups = new Map<string, PartGroup>();
  for (const part of parts) {
    const { model } = casName(part);
    const key = `${part.pack}/${part.slot}/${part.name.split('_', 1)[0]}/${model}`;
    const group = groups.get(key);
    if (group) group.parts.push(part);
    else groups.set(key, { title: humanize(model), parts: [part] });
  }
  return [...groups.values()];
}

export function searchText(part: StylePart) {
  return `${part.name} ${humanize(part.name)} ${part.id} ${part.package} ${packLabel(part.pack)} ${SLOT_LABELS[part.slot]}`
    .toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

export function partReference(part: StylePart) {
  return `${SLOT_LABELS[part.slot]} · ${part.name}\n${packLabel(part.pack)} · ${part.package}\nCASP ${part.id}`;
}

export async function fetchStyle(path: string, signal: AbortSignal) {
  const response = await fetch(path, { signal });
  if (!response.ok) {
    const reason = response.headers.get('content-type')?.includes('application/json')
      ? (await response.json()).error
      : null;
    throw new Error(reason || `Erreur HTTP ${response.status}`);
  }
  return response;
}
