import { AIR_PERFORMER_CONTROLS } from '../home-assistant/airPerformer';
import { CECOTEC_HEATER_CONTROLS, formatCecotecActionLabel, type CecotecHeaterAction } from '../home-assistant/cecotecHeater';
import { positionState } from './positionState';
import { DOUBLE_BED_POSITIONS } from './furniturePositions';
import { getObjectDefinition } from './sims4/objects/definitionManager';
import { getObjectActionIds } from './objectActions';
import { WIGS_ITEMS } from '@features/inventory/inventoryData';
import { isBonfireCommand, SIMS_COMMANDS, type SimsCommand, type SimsCommandInput } from './sims4/interactions/commands';

export interface ActionDef {
  id: string;
  label: string | [string, string] | ((value: any) => string);
  icon?: string;
  sceneOnly?: boolean;
  previewOnly?: boolean;
  simsCommand?: SimsCommandInput;
  values?: readonly (string | number)[];
  initialValue?: string | number | boolean;
  type?: 'select';
  options?: { value: string; label: string }[];
}

type ActionConfig = Omit<ActionDef, 'id'>;

const HAIR_COLORS = [
  { value: 'naturel', label: 'Naturel 🟫' },
  { value: 'noir', label: 'Noir ⚫' },
  { value: 'brun', label: 'Brun 🟫' },
  { value: 'chatain', label: 'Châtain 🟤' },
  { value: 'blond', label: 'Blond 🌟' },
  { value: 'roux', label: 'Roux 🦊' },
  { value: 'blanc', label: 'Blanc ❄️' },
  { value: 'bleu', label: 'Bleu 💙' },
  { value: 'vert', label: 'Vert 💚' },
  { value: 'rouge', label: 'Rouge ❤️' },
  { value: 'rose', label: 'Rose 🌸' },
  { value: 'violet', label: 'Violet 💜' },
  { value: 'arc-en-ciel', label: 'Arc-en-ciel 🌈' },
];

function mannequinActions(loc: string): Record<string, ActionConfig> {
  return {
    [`mannequin-${loc}-random`]: { label: 'Aléatoire complet', icon: 'bi-shuffle' },
    [`mannequin-${loc}-wig`]: { label: 'Perruque 💇', type: 'select', options: WIGS_ITEMS.map((wig, i) => ({ value: String(i), label: wig.name })) },
    [`mannequin-${loc}-color`]: { label: 'Couleur cheveux 🎨', type: 'select', options: HAIR_COLORS },
    [`mannequin-${loc}-wind`]: { label: 'Vent 💨' },
  };
}

function positionAction(key: string): Record<string, ActionConfig> {
  return { [key]: { sceneOnly: true, label: () => {
    const p = positionState[key];
    return p ? `Position ${p.idx + 1}/${p.total}` : 'Changer position';
  } } };
}

const ACTIONS: Record<string, ActionConfig> = {
  'microduck-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat' },
  'microduck-autonomous': { label: 'Vie autonome', icon: 'bi-play-circle', sceneOnly: true },
  'microduck-motion': {
    label: 'Animation de Microduck', type: 'select', initialValue: 'idle',
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'walk', label: 'Marche' },
      { value: 'quack', label: 'Coin-coin (visuel)' },
      { value: 'sit-stand', label: 'S’asseoir et se relever' },
      { value: 'grab', label: 'Saisir au sol avec le bec' },
    ],
  },
  'raph-rover-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat' },
  'raph-rover-autonomous': { label: 'Vie autonome', icon: 'bi-play-circle', sceneOnly: true },
  'raph-rover-motion': {
    label: 'Animation du Raph', type: 'select', initialValue: 'idle',
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'roll', label: 'Rouler' },
      { value: 'turn-left', label: 'Virage à gauche' },
      { value: 'turn-right', label: 'Virage à droite' },
      { value: 'scan', label: 'Balayage de direction' },
      { value: 'dance', label: 'Danse des roues' },
    ],
  },
  'unitree-as2w-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat' },
  'unitree-as2w-autonomous': { label: 'Vie autonome', icon: 'bi-play-circle', sceneOnly: true },
  'unitree-as2w-motion': {
    label: 'Animation de l’As2-W', type: 'select', initialValue: 'idle',
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'roll', label: 'Rouler' },
      { value: 'crouch', label: 'S’accroupir' },
      { value: 'bow', label: 'Révérence' },
      { value: 'dance', label: 'Danse' },
    ],
  },
  'unitree-h2-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat', sceneOnly: true },
  'unitree-h2-motion': {
    label: 'Animation du H2', type: 'select', initialValue: 'idle', sceneOnly: true,
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'sims4-walk-default', label: 'Marche neutre' },
      { value: 'sims4-dance-robot', label: 'Danse robot' },
      { value: 'sims4-wave-friendly', label: 'Salut amical' },
      { value: 'sims4-idle-look-around', label: 'Observer autour' },
    ],
  },
  'unitree-g1-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat' },
  'unitree-go2-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat' },
  'unitree-g1-autonomous': { label: 'Vie autonome', icon: 'bi-play-circle', sceneOnly: true },
  'unitree-go2-autonomous': { label: 'Vie autonome', icon: 'bi-play-circle', sceneOnly: true },
  'jumper-robot-autonomous': { label: 'Vie autonome', icon: 'bi-play-circle', sceneOnly: true },
  'unitree-g1-motion': {
    label: 'Animation du G1', type: 'select', initialValue: 'idle',
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'walk', label: 'Marche' },
      { value: 'wave', label: 'Faire coucou' },
      { value: 'bow', label: 'Révérence' },
      { value: 'dance', label: 'Danse' },
    ],
  },
  'unitree-go2-motion': {
    label: 'Animation du Go2', type: 'select', initialValue: 'idle',
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'trot', label: 'Trot' },
      { value: 'paw', label: 'Donner la patte' },
      { value: 'bow', label: 'Étirement' },
      { value: 'dance', label: 'Danse' },
    ],
  },
  'jumper-replay': { label: 'Rejouer', icon: 'bi-arrow-repeat' },
  'jumper-motion': {
    label: 'Animation du robot', type: 'select', initialValue: 'idle',
    options: [
      { value: 'idle', label: 'Repos' },
      { value: 'walk', label: 'Marche (recréée)' },
      { value: 'turn-left', label: 'Virage à gauche (recréé)' },
      { value: 'turn-right', label: 'Virage à droite (recréé)' },
      { value: 'hello', label: 'Faire coucou' },
      { value: 'bow', label: 'Révérence' },
      { value: 'paw', label: 'Donner la patte' },
      { value: 'salute', label: 'Salut militaire' },
      { value: 'maze', label: 'Danse Maze' },
    ],
  },
  ...mannequinActions('kallax-nw'),
  ...mannequinActions('kallax-ne'),
  ...mannequinActions('meubleT'),
  ...mannequinActions('lack'),
  ...mannequinActions('lamp'),
  ...positionAction('desk1-position'),
  ...positionAction('desk2-position'),
  ...positionAction('smorkull-position'),
  ...positionAction('airperformer-position'),
  ...positionAction('airperformer-remote-position'),
  ...positionAction('raskog-large-position'),
  eastGlassDoor: { label: ['Ouvrir battant droit', 'Fermer battant droit'] },
  glassDoorV2LeftOpen: { label: ['Ouvrir battant gauche', 'Fermer battant gauche'] },
  glassDoorV2ShutterPos: { label: value => `Volet : ${value ? `${value}% fermé` : 'ouvert'}`, values: [0, 70, 90, 100], initialValue: 0 },
  entryDoor: { label: ['Ouvrir', 'Fermer'] },
  livingDoor: { label: ['Ouvrir', 'Fermer'] },
  bathroomDoor: { label: ['Ouvrir', 'Fermer'] },
  showerDoor: { label: ['Ouvrir', 'Fermer'] },
  corrDoors: { label: ['Ouvrir', 'Fermer'] },
  sdbClosetL: { label: ['Ouvrir Gauche', 'Fermer Gauche'] },
  sdbClosetR: { label: ['Ouvrir Droite', 'Fermer Droite'] },
  cbnWest: { label: ['Ouvrir', 'Fermer'] },
  cbnEast: { label: ['Ouvrir', 'Fermer'] },
  'drona-model-variant': {
    label: 'Version 3D',
    type: 'select',
    initialValue: 'blender-red',
    options: [
      { value: 'blender-red', label: 'Blender Rouge (946 tris · 47,4 Ko)' },
      { value: 'official-ikea', label: 'Officiel IKEA (45 121 tris · 367,8 Ko)' },
    ],
  },
  'drona-kitchen-diy-slide': { label: ['Sortir Bricolage', 'Ranger Bricolage'] },
  'drona-kitchen-old-it-slide': { label: ['Sortir Old IT', 'Ranger Old IT'] },
  'drona-kitchen-main-slide': { label: ['Sortir Cuisine Principale', 'Ranger Cuisine Principale'] },
  'drona-kitchen-electronics-slide': { label: ['Sortir Électronique, Câbles', 'Ranger Électronique, Câbles'] },
  freezer: { label: ['Ouvrir', 'Fermer'] },
  'drona-ne-catchall-slide': { label: ['Sortir le fourre-tout', 'Ranger le fourre-tout'] },
  'drona-se-pyjama-slide': { label: ['Sortir les pyjamas', 'Ranger les pyjamas'] },
  'drona-se-linen-slide': { label: ['Sortir le linge de maison', 'Ranger le linge de maison'] },
  'drona-se-care-slide': { label: ['Sortir les parfums/crèmes', 'Ranger les parfums/crèmes'] },
  'drona-nw-upper-slide': { label: ['Sortir le Dröna supérieur NW', 'Ranger le Dröna supérieur NW'] },
  'drona-nw-trousers-slide': { label: ['Sortir les pantalons', 'Ranger les pantalons'] },
  'drona-ne-catchall2-slide': { label: ['Sortir le fourre-tout 2', 'Ranger le fourre-tout 2'] },
  fridge: { label: ['Ouvrir', 'Fermer'] },
  'fridge-crisper-toggle': { label: ['Sortir le bac', 'Rentrer le bac'] },
  'syck-rc003a-lid': { label: ['Ouvrir le couvercle', 'Fermer le couvercle'] },
  'syck-rc003a-pot': { label: ['Sortir la cuve', 'Remettre la cuve'] },
  ninja: { label: ['Ouvrir', 'Fermer'] },
  'ninja-rack': { label: ['Sortir la grille', 'Rentrer la grille'] },
  'ninja-light': { label: ['Allumer la lumière', 'Éteindre la lumière'], icon: 'bi-lightbulb' },
  cabinet: { label: ['Ouvrir', 'Fermer'] },
  'chest-bench-open': { label: ['Ouvrir', 'Fermer'] },
  'brush-lift': { label: ['Sortir la brosse', 'Ranger la brosse'] },
  'vacuum-detach-tube': { label: ['Détacher la rallonge', 'Remettre la rallonge'] },
  'vatterso-open': { label: ['Ouvrir', 'Fermer'] },
  'wc-lid-toggle': { label: ['Ouvrir Couvercle', 'Fermer Couvercle'] },
  'wc-seat-toggle': { label: ['Ouvrir Siège', 'Fermer Siège'] },
  'wc-flush': { label: ['Appuyer sur la chasse', 'Relâcher la chasse'] },
  'lamp-toggle': { label: ['Allumer', 'Éteindre'] },
  'bonfire-toggle': { label: ['Allumer le feu', 'Éteindre le feu'], icon: 'bi-fire' },
  lampBath: { label: ['Allumer SDB', 'Éteindre SDB'] },
  lampCorridor: { label: ['Allumer Couloir', 'Éteindre Couloir'] },
  lampKitchen: { label: ['Allumer Cuisine', 'Éteindre Cuisine'] },
  'kolvatten-toggle': { label: ['Allumer Cuisine', 'Éteindre Cuisine'] },
  lampSink: { label: ['Allumer Lavabo', 'Éteindre Lavabo'] },
  'lamp-sink-toggle': { label: ['Allumer Lavabo', 'Éteindre Lavabo'] },
  lampWindow: { label: ['Allumer Fenêtre', 'Éteindre Fenêtre'] },
  'lamp-window-toggle': { label: ['Allumer Fenêtre', 'Éteindre Fenêtre'] },
  lampGardenStrip: { label: ['Allumer Jardin', 'Éteindre Jardin'] },
  'lamp-garden-toggle': { label: ['Allumer Jardin', 'Éteindre Jardin'] },
  socketGarden: { label: ['Allumer Prise Jardin', 'Éteindre Prise Jardin'] },
  'socket-garden-toggle': { label: ['Allumer Prise Jardin', 'Éteindre Prise Jardin'] },
  'bed-double': { label: ['Mettre en lit double', 'Séparer en lits simples'] },
  'bed-position': { sceneOnly: true, label: () => {
    const p = positionState['bed-position'];
    return p ? `Position (${DOUBLE_BED_POSITIONS[p.idx]?.label ?? p.idx + 1}) →` : 'Changer position →';
  } },
  'desk-toggle': { label: ['Debout', 'Assis'] },
  'desk1-toggle': { label: ['Debout', 'Assis'] },
  'desk2-toggle': { label: ['Debout', 'Assis'] },
  'desk2-screen-toggle': { label: ['▶ Vidéo bureau / TV', '⏹ Couper vidéo'], icon: 'bi-display' },
  'smorkull-seat-height': {
    label: (value: unknown) => `Hauteur assise : ${value ?? 51} cm`,
    values: [45, 51, 56],
    initialValue: 51,
  },
  'smorkull-backrest-tilt': {
    label: (value: unknown) => `Dossier : ${value ?? 93}°`,
    values: [93, 99, 105],
    initialValue: 93,
  },
  'smorkull-tilt-lock': {
    label: ['Manivelle : déverrouiller inclinaison', 'Manivelle : verrouiller inclinaison'],
    initialValue: false,
  },
  'smorkull-armrest-height': {
    label: (value: unknown) => `Accoudoirs : +${value ?? 0} cm`,
    values: [0, 3, 6],
    initialValue: 0,
  },
  'shiba-action': {
    label: 'Interaction',
    type: 'select',
    initialValue: 'auto',
    sceneOnly: true,
    options: [
      { value: 'auto', label: 'Vie autonome' },
      { value: 'sim:pet', label: 'Caresser (avec le Sim)' },
      { value: 'sim:treat', label: 'Donner une friandise (avec le Sim)' },
      { value: 'sim:sniffHand', label: 'Renifler la main (avec le Sim)' },
      { value: 'sim:shakePaw', label: 'Donner la patte (avec le Sim)' },
      { value: 'sim:nuzzle', label: 'Câlin / museau (avec le Sim)' },
      { value: 'idle', label: 'Debout' },
      { value: 'rest', label: 'Assis' },
      { value: 'lie', label: 'Couché' },
      { value: 'sleep', label: 'Dormir en boule' },
      { value: 'bark', label: 'Aboyer' },
      { value: 'sniff', label: 'Renifler' },
      { value: 'shake', label: 'Se secouer' },
      { value: 'trickSit', label: 'Tour — Assis' },
      { value: 'trickLieDown', label: 'Tour — Couché' },
      { value: 'trickRollOver', label: 'Tour — Roulade' },
      { value: 'trickPlayDead', label: 'Tour — Faire le mort' },
    ],
  },
  'drone-pilot': { label: 'Piloter le Hornet', icon: 'bi-controller', sceneOnly: true },
  'drone-level': { label: 'Remettre à plat (0°)', icon: 'bi-horizon', sceneOnly: true },
  'animal-drone-fpv': { label: 'Vue Hornet', icon: 'bi-eye', sceneOnly: true },
  'drone-patrol-all': { label: '🛸 Visite guidée du studio et du jardin', sceneOnly: true },
  'drone-goto-garden': { label: '🌿 Aller au Jardin', sceneOnly: true },
  'drone-goto-living': { label: '🛋️ Aller au Salon', sceneOnly: true },
  'drone-goto-kitchen': { label: '🍳 Aller à la Cuisine', sceneOnly: true },
  'drone-goto-bathroom': { label: '🚿 Aller à la Salle de bain', sceneOnly: true },
  'drone-goto-corridor': { label: '🚪 Aller au Couloir', sceneOnly: true },
  'robin-bird-replay': { label: 'Envol', icon: 'bi-arrow-repeat', sceneOnly: true },
  'drone-toggle-land': { label: ['🛬 Atterrir', '🛫 Décoller'], sceneOnly: true },
  'ring-drone-patrol': { label: ['🛫 Décoller & patrouiller', '🛬 Retourner à la base'], sceneOnly: true },
  nestMini: { label: 'Ok Google 🎙️' },
  nestMusic: { label: 'Jouer la musique 🎵', sceneOnly: true },
  nestMusicStop: { label: 'Arrêter la musique ⏹', sceneOnly: true },
  'tv-toggle': { label: ['Allumer', 'Éteindre'] },
  'tv-clip-toggle': { label: ['▶ Clip TV (Hozier)', '⏹ Couper clip'], icon: 'bi-film' },
  'ceiling-camera-fisheye': { label: 'Afficher la vue fisheye', icon: 'bi-webcam', sceneOnly: true },
  'earth-orbital-tour': { label: 'Zoom adresse & dézoom orbital', icon: 'bi-globe-europe-africa', sceneOnly: true },
  'earth-science-tour': { label: 'Jour & Saisons à Paris (24 s)', icon: 'bi-mortarboard', sceneOnly: true },
  'earth-year-tour': { label: 'Une année en 24 s (Saisons & Lunes)', icon: 'bi-calendar3', sceneOnly: true },
  'earth-sync-scene-time': { label: ['Synchroniser à la scène (actif : réel)', 'Revenir au temps réel (actif : scène)'], icon: 'bi-clock-history', sceneOnly: true, initialValue: false },
  'bin-toggle': { label: ['Ouvrir', 'Fermer'] },
  ...Object.fromEntries(Object.entries(AIR_PERFORMER_CONTROLS).map(([id, config]) => [id, {
    label: (value: unknown) => `${config.label} : ${value === undefined ? '—' : typeof value === 'boolean' ? value ? 'Oui' : 'Non' : value}${id === 'airPerformerOscillation' ? '°' : id === 'airPerformerTemperature' ? ' °C' : id === 'airPerformerDisplay' ? ' %' : ''}`,
    initialValue: config.initialValue,
    ...('values' in config ? { values: config.values } : {}),
  }])),
  'cecotec-remote-ui': { label: ['Ouvrir télécommande', 'Fermer télécommande'], icon: 'bi-phone', sceneOnly: true, initialValue: false },
  ...Object.fromEntries(Object.entries(CECOTEC_HEATER_CONTROLS).map(([id, config]) => [id, {
    label: (value: unknown) => formatCecotecActionLabel(id as CecotecHeaterAction, value),
    initialValue: config.initialValue,
    ...('values' in config ? { values: config.values } : {}),
  }])),
  'character-meshes': { label: 'Meshes' },
  'sofa-arm-left': { label: ['Mettre à plat G', 'Relever G'] },
  'sofa-arm-right': { label: ['Mettre à plat D', 'Relever D'] },
  'vihals-toggle': { label: ['Plier', 'Déplier'] },
  'scooter-version': {
    values: ['5pro', '4'],
    initialValue: '5pro',
    previewOnly: true,
    icon: 'bi-arrow-left-right',
    label: (value: unknown) => value === '4' ? 'Version : Xiaomi 4 (origine)' : 'Version : Xiaomi 5 Pro',
  },
  'scooter-power': { label: ['Allumer', 'Éteindre'], icon: 'bi-power', initialValue: false },
  'scooter-mode': {
    values: ['pedestrian', 'standard', 'sport'],
    initialValue: 'standard',
    icon: 'bi-speedometer2',
    label: (value: unknown) => {
      if (value === 'pedestrian') return 'Mode : Piéton (6 km/h)';
      if (value === 'sport') return 'Mode : Sport S (25 km/h)';
      return 'Mode : Standard D (20 km/h)';
    },
  },
  'scooter-lights': { label: ['Phare OFF', 'Phare ON'], icon: 'bi-brightness-high', initialValue: false },
  'scooter-turn-signal': {
    values: ['off', 'left', 'right'],
    initialValue: 'off',
    icon: 'bi-sign-turn-right',
    label: (value: unknown) => {
      if (value === 'left') return 'Clignotant : ← Gauche';
      if (value === 'right') return 'Clignotant : → Droite';
      return 'Clignotant : OFF';
    },
  },
  'scooter-brake': { label: ['Freiner (E-ABS)', 'Relâcher frein'], icon: 'bi-octagon', initialValue: false },
  'scooter-bell': { label: ['Sonnette 🔔', 'Sonnette 🔔'], icon: 'bi-bell', initialValue: false },
  'scooter-fold': { label: ['Plier', 'Déplier'], icon: 'bi-arrows-collapse', initialValue: false },
  'scooter-steering-toggle': { label: ['Guidon 60° à gauche', 'Redresser le guidon'], initialValue: false },
  'scooter-throttle': { label: ['Accélérer (rouler)', 'Couper gaz'], icon: 'bi-fast-forward', previewOnly: true, initialValue: false },
  'scooter-auto-lights': { label: ['Phare auto OFF', 'Phare auto ON'], icon: 'bi-moon-stars', previewOnly: true, initialValue: false },
  'scooter-lock': { label: ['Verrouiller moteur', 'Déverrouiller moteur'], icon: 'bi-lock', previewOnly: true, initialValue: false },
  'scooter-tcs': { label: ['TCS OFF', 'TCS ON'], icon: 'bi-shield-check', previewOnly: true, initialValue: true },
  'scooter-charging': { label: ['Charger batterie', 'Débrancher chargeur'], icon: 'bi-battery-charging', previewOnly: true, initialValue: false },
  'scooter-audio-mute': { label: ['Audio ON', 'Audio MUET'], icon: 'bi-volume-up', previewOnly: true, initialValue: false },
  'lara-haircut': { label: 'Coupe de cheveux 💇‍♀️', type: 'select', options: [
    { value: 'original', label: "Coupe d'origine 👱‍♀️" },
    ...WIGS_ITEMS.map(wig => ({ value: wig.id, label: wig.name })),
  ] },
  utdrag: { label: ['Déplier', 'Rentrer'] },
};

export function getActionDef(id: string): ActionDef | undefined {
  if (ACTIONS[id]) return { id, ...ACTIONS[id] };
  if (id.startsWith('sims:::')) {
    const [, command] = id.split(':::');
    if (command === 'leftover' || command === 'shower' || command === 'westRest' || isBonfireCommand(command as SimsCommand)) {
      return { id, label: SIMS_COMMANDS[command as keyof typeof SIMS_COMMANDS], sceneOnly: true, simsCommand: { command: command as SimsCommand } };
    }
  }
  if (id.startsWith('sims-reservations:::')) return { id, label: 'Réservations des Sims', sceneOnly: true };
  if (/^animal-(shiba|robin|drone)-(fpv|follow)$/.test(id)) {
    const fpv = id.endsWith('-fpv');
    return { id, label: fpv ? 'Vue FPV' : 'Suivre', icon: fpv ? 'bi-eye' : 'bi-camera-video', sceneOnly: true };
  }
  if (id.startsWith('select-character-')) return { id, label: 'Définir comme personnage actif', icon: 'bi-person-check', sceneOnly: true };
  if (id.startsWith('smart-object:::')) {
    const [, objectId, slotId] = id.split(':::');
    const obj = getObjectDefinition(objectId);
    const slot = obj?.slots.find(s => s.slotId === slotId);
    const slotName = slot?.name || slotId || 'Interagir';
    return {
      id,
      label: `${slot?.isMultiActor ? '🛋️ Multi-acteurs' : '⚡ Utiliser'} (${slotName})`,
      sceneOnly: true,
      simsCommand: { command: 'smartObject', smartObject: { objectId, slotId, label: `${obj?.name ?? objectId} · ${slotName}` } },
    };
  }
}

export function getActionLabel(id: string, value?: any): string {
  const action = getActionDef(id);
  if (!action) throw new Error(`Action inconnue : ${id}`);
  const label = action.label;
  return typeof label === 'function' ? label(value) : Array.isArray(label) ? (value === undefined ? label.join(' / ') : label[value ? 1 : 0]) : label;
}

export function getNextActionValue(id: string, value?: any): any {
  const action = getActionDef(id);
  if (!action) throw new Error(`Action inconnue : ${id}`);
  return action.values ? action.values[(action.values.indexOf(value ?? action.initialValue) + 1) % action.values.length] : !(value ?? action.initialValue);
}

export function toggleObjectAction(id: string, state: Record<string, any>, value = getNextActionValue(id, state[id])): Record<string, any> {
  const next = { ...state, [id]: value };
  if (id === 'airPerformerSpeed') next.airPerformerPreset = 'manual';
  if (id === 'fridge' && !value) next['fridge-crisper-toggle'] = false;
  if (id === 'fridge-crisper-toggle' && value) next.fridge = true;
  if (id === 'ninja' && !value) next['ninja-rack'] = false;
  if (id === 'ninja-rack' && value) next.ninja = true;
  if (id === 'scooter-power' && !value) {
    next['scooter-throttle'] = false;
    next['scooter-lights'] = false;
    next['scooter-turn-signal'] = 'off';
  }
  if (id === 'scooter-lights' && value) next['scooter-power'] = true;
  if (id === 'scooter-turn-signal' && value !== 'off') next['scooter-power'] = true;
  if (id === 'scooter-fold' && value) {
    next['scooter-steering-toggle'] = false;
    next['scooter-throttle'] = false;
  }
  if (id === 'scooter-lock' && value) next['scooter-throttle'] = false;
  if (id === 'scooter-charging' && value) next['scooter-throttle'] = false;
  if (id === 'scooter-brake' && value) next['scooter-throttle'] = false;
  if (id === 'scooter-throttle' && value) {
    if (!next['scooter-power']) next['scooter-power'] = true;
    next['scooter-brake'] = false;
  }
  return next;
}

export function getPreviewActionIds(objectId: string): readonly string[] {
  return getObjectActionIds(objectId).filter(id => {
    const action = getActionDef(id);
    if (!action) throw new Error(`Action inconnue pour ${objectId} : ${id}`);
    return !action.sceneOnly;
  });
}
