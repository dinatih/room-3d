export type PackType = 'EXPANSION_PACK' | 'GAME_PACK' | 'STUFF_PACK' | 'KIT' | 'MAKER_PACK';

export type ItemKind = 'CAS' | 'BB';

export type CasCategory =
  | 'hair'
  | 'fullBody'
  | 'top'
  | 'bottom'
  | 'shoes'
  | 'hat'
  | 'glasses'
  | 'necklace'
  | 'earrings'
  | 'jewelry'
  | 'makeup'
  | 'detail'
  | 'pet'
  | 'other';

export type ItemGender = 'F' | 'M' | 'U';

export interface StorePack {
  id: string;
  slug: string;
  title: string;
  packType: PackType;
  packCode: string | null;
  currency: 'EUR' | 'MOOLA';
  creator: string | null;
  releaseDate: string | null;
  price: string;
  priceAmount: number | null;
  originalPrice: string | null;
  discountPercent: number;
  cover: string | null;
  description: string;
  themes: string[];
  modes: string[];
  casCount: number;
  bbCount: number;
  url: string;
}

export interface CompactItem {
  /** Unique item id */
  id: string;
  /** Index into catalog.packs */
  p: number;
  /** 'CAS' | 'BB' */
  k: ItemKind;
  /** Full thumbnail URL (reconstructed from imgBases if prefixed) */
  img: string;
  /** Sims 4 resource key (e.g. 3c1af1f2-00000002-00011fc1) */
  rkey: string;
  /** CAS category (only for kind === 'CAS') */
  cat?: CasCategory;
  /** Gender inferred from resource key group or pack */
  g?: ItemGender;
}

export interface RawCatalogData {
  source: string;
  fetchedAt: string;
  imgBases: string[];
  packs: StorePack[];
  /** [id, packIdx, kindCode (0=CAS,1=BB), baseIdx, relPath, rkey, catCode, genderCode] */
  items: [string, number, number, number, string, string, string, string][];
}

export interface StoreItem extends CompactItem {
  pack: StorePack;
}

export const PACK_TYPE_META: Record<PackType, { label: string; short: string; badge: string }> = {
  EXPANSION_PACK: { label: "Pack d'extension", short: 'Extension', badge: 'text-bg-primary' },
  GAME_PACK: { label: 'Pack de jeu', short: 'Pack de jeu', badge: 'text-bg-info' },
  STUFF_PACK: { label: "Kit d'objets", short: "Kit d'objets", badge: 'text-bg-success' },
  KIT: { label: 'Kit', short: 'Kit', badge: 'text-bg-warning' },
  MAKER_PACK: { label: 'Kit créateur', short: 'Créateur', badge: 'text-bg-secondary' },
};

export const THEME_LABELS: Record<string, string> = {
  ARCHITECTURE_AND_DECOR: 'Architecture & déco',
  CAREERS_AND_LIFESTYLE: 'Carrières & style de vie',
  EVERYDAY_ACTIVITIES: 'Activités du quotidien',
  FAMILY_AND_FRIENDS: 'Famille & amis',
  FASHION_AND_STYLES: 'Mode & styles',
  OUTDOOR_ADVENTURES: 'Aventures en plein air',
  PETS: 'Animaux',
  SUPERNATURAL_AND_FANTASY: 'Surnaturel & fantastique',
};

export const CAS_CATEGORY_META: Record<CasCategory, { label: string; icon: string }> = {
  hair: { label: 'Coiffures', icon: 'scissors' },
  fullBody: { label: 'Tenues complètes', icon: 'person-standing-dress' },
  top: { label: 'Hauts', icon: 'person-badge' },
  bottom: { label: 'Bas', icon: 'columns-gap' },
  shoes: { label: 'Chaussures', icon: 'tag' },
  hat: { label: 'Chapeaux', icon: 'capslock' },
  glasses: { label: 'Lunettes & masques', icon: 'eyeglasses' },
  necklace: { label: 'Colliers', icon: 'gem' },
  earrings: { label: "Boucles d'oreilles", icon: 'circle' },
  jewelry: { label: 'Bagues & bracelets', icon: 'watch' },
  makeup: { label: 'Maquillage', icon: 'stars' },
  detail: { label: 'Peau & tatouages', icon: 'bandaid' },
  pet: { label: 'Animaux', icon: 'heart' },
  other: { label: 'Autres CAS', icon: 'question-circle' },
};

export const CAS_CATEGORY_ORDER: CasCategory[] = [
  'hair',
  'fullBody',
  'top',
  'bottom',
  'shoes',
  'hat',
  'glasses',
  'necklace',
  'earrings',
  'jewelry',
  'makeup',
  'detail',
  'pet',
  'other',
];
