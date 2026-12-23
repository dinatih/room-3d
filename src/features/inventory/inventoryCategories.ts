export interface Category {
  id: string;
  label: string;
  icon?: string;
}

export const CATEGORIES: Category[] = [
  { id: 'all',          label: 'Tout' },
  { id: 'future-purchases', label: '🛍️ Achats futurs' },
  { id: 'characters',   label: '👥 Personnages' },
  { id: 'animals',      label: '🐾 Animaux' },
  { id: 'robots',       label: '🤖 Robots' },
  { id: 'animations',   label: '🎬 Animations' },
  { id: 'routines',     label: '🔄 Routines & SmartObjects' },
  { id: 'spaces',       label: '🏠 Espaces & Pièces' },
  { id: 'actionnable',  label: '⚡ Actionnable' },
  { id: 'doors',        label: '🚪 Portes' },
  { id: 'storage',      label: 'Rangement' },
  { id: 'furniture',    label: 'Mobilier' },
  { id: 'tech',         label: 'Tech' },
  { id: 'kitchen',      label: 'Cuisine' },
  { id: 'bathroom',     label: 'Salle d\'eau' },
  { id: 'clothing',     label: 'Vêtements' },
  { id: 'decor',        label: 'Déco' },
  { id: 'consumable',   label: '🛒 Consomables' },
  { id: 'wigs',         label: '💇 Perruques' },
  { id: 'glbs',         label: 'GLBs', icon: 'bi-shuffle' },
];
