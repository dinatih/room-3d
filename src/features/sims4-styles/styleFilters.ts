import type { StylePart } from './stylesCatalog';

// CAS tags documented at https://sims-4-files.fandom.com/wiki/Flags:CAS
const clothingTypes: Record<number, string> = {
  0x009b: 'Blouses', 0x009c: 'Gilets', 0x0127: 'Vestes', 0x0128: 'T-shirts',
  0x0129: 'Pulls', 0x0168: 'Débardeurs', 0x018b: 'Chemises', 0x03ad: 'Sweats',
  0x03ae: 'Vestes de costume', 0x03af: 'Polos', 0x03b0: 'Soutiens-gorge',
  0x0098: 'Pantalons', 0x0099: 'Jupes', 0x009a: 'Shorts', 0x017d: 'Leggings',
  0x017e: 'Jeans', 0x03b1: 'Pantacourts', 0x03b2: 'Sous-vêtements', 0x0410: 'Sous-vêtements',
  0x0176: 'Combinaisons', 0x0177: 'Robes longues', 0x0178: 'Robes courtes',
  0x0179: 'Costumes', 0x03b3: 'Manteaux', 0x03b4: 'Déguisements', 0x03b5: 'Peignoirs',
  0x03b6: 'Lingerie', 0x03b7: 'Tabliers', 0x03b8: 'Salopettes', 0x03b9: 'Ensembles',
  0x017f: 'Bottines', 0x0180: 'Bottes', 0x0181: 'Chaussures plates', 0x0182: 'Talons',
  0x0183: 'Chaussures à lacets', 0x0185: 'Mocassins', 0x0186: 'Sandales',
  0x0187: 'Chaussons', 0x0188: 'Baskets', 0x0189: 'Compensées',
};
const lengths: Record<number, string> = { 0x0296: 'Courts', 0x0334: 'Mi-longs', 0x0298: 'Longs' };
const textures: Record<number, string> = { 0x0336: 'Raides', 0x0294: 'Ondulés', 0x0335: 'Bouclés' };
const materials: Record<number, string> = {
  0x0213: 'Cuir', 0x0214: 'Coton', 0x0248: 'Synthétique', 0x0249: 'Soie',
  0x024a: 'Laine', 0x024b: 'Denim', 0x03a4: 'Métal', 0x03a5: 'Argent',
};

const hairstyles = {
  Tresses: /braid|plait|cornrow|fishtail/,
  Couettes: /pigtail|twintail|doublepony|twopony/,
  'Queues de cheval': /pony/,
  Chignons: /bun|chignon/,
  Carrés: /bob/,
  Afro: /afro/,
  Dreadlocks: /dread|locs/,
  Rasés: /bald|shav|buzzcut/,
};

export const FILTER_LABELS = {
  style: { label: 'Style', any: 'Tous les styles' },
  length: { label: 'Longueur', any: 'Toutes les longueurs' },
  texture: { label: 'Texture des cheveux', any: 'Toutes les textures' },
  material: { label: 'Matière', any: 'Toutes les matières' },
} as const;

export type StyleFacet = keyof typeof FILTER_LABELS;

export function partFilters(part: StylePart): Record<StyleFacet, string[]> {
  const values = (labels: Record<number, string>) => [...new Set(part.tags.flatMap(tag => labels[tag] ?? []))];
  const hair = part.slot === 'hair';
  // Attachments like braids and pigtails are described in the CAS model name.
  const model = part.name.toLowerCase().replace(/[_-]/g, '');
  const hairStyles = hair ? Object.entries(hairstyles).filter(([, pattern]) => pattern.test(model)).map(([label]) => label) : [];
  if (hairStyles.includes('Couettes')) {
    const pony = hairStyles.indexOf('Queues de cheval');
    if (pony !== -1) hairStyles.splice(pony, 1);
  }
  return {
    style: hair ? hairStyles : values(clothingTypes),
    length: hair ? values(lengths) : [],
    texture: hair ? values(textures) : [],
    material: values(materials),
  };
}
