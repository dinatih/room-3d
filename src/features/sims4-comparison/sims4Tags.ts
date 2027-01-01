import { LOCATION_TO_OBJECT_CATEGORY, type Sims4CatalogClip } from './sims4Types';

export type Sims4ObjectTagId =
  | 'obj_plate' | 'obj_bowl' | 'obj_cup' | 'obj_bottle' | 'obj_shaker' | 'obj_pizzabox' | 'obj_cake' | 'obj_egg'
  | 'obj_potion' | 'obj_knife' | 'obj_counter' | 'obj_bar' | 'obj_microwave' | 'obj_fridge' | 'obj_coffeemaker'
  | 'obj_cuttingboard' | 'obj_toothbrush' | 'obj_sink' | 'obj_mirror' | 'obj_shower' | 'obj_bathtub' | 'obj_hottub' | 'obj_toilet'
  | 'obj_chair' | 'obj_sofa' | 'obj_loungechair' | 'obj_bed' | 'obj_singlebed' | 'obj_crib' | 'obj_table'
  | 'obj_pillow' | 'obj_door' | 'obj_fireplace' | 'obj_coffin' | 'obj_tent' | 'obj_broom' | 'obj_mop'
  | 'obj_trash' | 'obj_hamper' | 'obj_puddle' | 'obj_computer' | 'obj_tablet' | 'obj_phone' | 'obj_camera'
  | 'obj_tv' | 'obj_stereo' | 'obj_microphone' | 'obj_guitar' | 'obj_violin' | 'obj_piano' | 'obj_book'
  | 'obj_magazine' | 'obj_toy' | 'obj_chess' | 'obj_dartboard' | 'obj_dancefloor' | 'obj_bicycle' | 'obj_treadmill'
  | 'obj_workoutmachine' | 'obj_punchingbag' | 'obj_fishing' | 'obj_bonfire' | 'obj_grill' | 'obj_umbrella'
  | 'obj_mailbox' | 'obj_vendingmachine' | 'obj_microscope' | 'obj_observatory' | 'obj_rocketship' | 'obj_bonsai'
  | 'obj_bush' | 'obj_snow' | 'obj_slide' | 'obj_cave' | 'obj_llama' | 'obj_scene_prop';

export type Sims4TagId =
  | 'seated' | 'standing' | 'walk' | 'locomotion' | 'discussion' | 'flirt' | 'hug' | 'kiss' | 'woohoo' | 'lying' | 'meal' | 'drink'
  | 'cleaning' | 'object' | 'dance' | 'sport' | 'fitness' | 'yoga' | 'football' | 'combat' | 'massage'
  | 'hair' | 'dressing' | 'beauty' | 'reaction_positive' | 'reaction_negative' | 'smile'
  | 'daily_life' | 'succeed' | 'fail' | 'pet' | 'bird' | 'shower' | 'bathtub' | 'hottub' | 'toilet'
  | 'bathroom_sink' | 'kitchen_sink' | 'cooking' | 'diy' | 'laptop' | 'phone' | 'audio'
  | 'sim1' | 'sim1_obj1' | 'sim1_obj2' | 'sim2' | 'sim2_obj1'
  | Sims4ObjectTagId;

export interface Sims4TagMeta {
  id: Sims4TagId;
  label: string;
  shortLabel: string;
  icon: string;
  badgeClass: string;
  activeButtonClass: string;
  inactiveButtonClass: string;
  description: string;
}

type TagTone = 'primary' | 'secondary' | 'success' | 'danger' | 'warning' | 'info' | 'dark';
type TagSpec = readonly [Sims4TagId, string, string, string, TagTone, boolean, string];

const DARK_TEXT_TONES = new Set<TagTone>(['info', 'warning']);

function buildTagMeta([id, label, shortLabel, icon, tone, subtle, description]: TagSpec): Sims4TagMeta {
  const darkText = DARK_TEXT_TONES.has(tone) ? ' text-dark' : '';
  return {
    id,
    label,
    shortLabel,
    icon,
    badgeClass: subtle
      ? `bg-${tone}-subtle text-${tone}-emphasis border border-${tone}-subtle`
      : `text-bg-${tone}${darkText}`,
    activeButtonClass: `btn-${tone}${darkText}`,
    inactiveButtonClass: `btn-outline-${tone}`,
    description,
  };
}

const TAG_SPECS: readonly TagSpec[] = [
  ['seated', 'Assise', 'Assise', 'bi-person-workspace', 'primary', false, 'Postures et actions assises (chaise, canapé, tabouret, banc, table…)'],
  ['standing', 'Debout', 'Debout', 'bi-person-standing', 'primary', true, 'Postures et actions debout (hors assis, couché, nage, bain, WC, à genoux…)'],
  ['walk', 'Marche', 'Marche', 'bi-person-walking', 'info', false, 'Marches, démarches, cycles de pas, flânerie, défilé'],
  ['locomotion', 'Déplacement', 'Dépl.', 'bi-arrows-move', 'secondary', false, 'Tous les déplacements (marche, course, jogging, nage, ramper, escalade, saut, patinage…)'],
  ['discussion', 'Discussion', 'Disc.', 'bi-chat-dots', 'info', false, 'Conversations, écoute, interactions sociales, discours, téléphone'],
  ['flirt', 'Flirt', 'Flirt', 'bi-chat-heart', 'danger', true, 'Clips de flirt et variantes flirty'],
  ['hug', 'Câlin', 'Câlin', 'bi-person-heart', 'danger', true, 'Câlins, étreintes, embraces, cuddles'],
  ['kiss', 'Bisou', 'Bisou', 'bi-emoji-kiss', 'warning', true, 'Bisous, baisers, smooch, make out'],
  ['woohoo', 'Woohoo', 'Woohoo', 'bi-heart-fill', 'danger', false, 'Scènes WickedWhims, wooHoo, tryForBaby, messAround, makeOut'],
  ['lying', 'Allongé / Couché', 'Couché', 'bi-moon-stars', 'dark', false, 'Sommeil, sieste, détente sur lit / transat / serviette / table de massage'],
  ['meal', 'Repas', 'Repas', 'bi-fork-knife', 'success', true, 'Manger, assiettes, bols, cuisine, service'],
  ['drink', 'Boisson', 'Boisson', 'bi-cup-straw', 'info', true, 'Boire, verres, café, thé, bar, nectar, cocktails, jus'],
  ['cleaning', 'Ménage', 'Ménage', 'bi-bucket', 'success', false, 'Nettoyage, vaisselle, lessive, aspirateur, balai, poubelles, flaques'],
  ['object', 'Prise / Objet', 'Objet', 'bi-box-seam', 'warning', false, 'Prendre, poser, porter, attraper, ranger, déplacer un objet'],
  ['dance', 'Danse', 'Danse', 'bi-music-note-beamed', 'secondary', false, 'Danses solo, multiActor, salon, hip-hop, salsa, ballet, club…'],
  ['sport', 'Sport', 'Sport', 'bi-trophy', 'primary', true, 'Sports collectifs, glisse, escalade, natation, ping-pong, bowling, tir à l’arc…'],
  ['fitness', 'Fitness', 'Fitness', 'bi-heart-pulse', 'success', true, 'Musculation, tapis de course, yoga, boxe, pompes, abdos, étirements'],
  ['yoga', 'Yoga', 'Yoga', 'bi-person-arms-up', 'success', true, 'Postures et séances de yoga'],
  ['football', 'Football', 'Foot', 'bi-dribbble', 'primary', false, 'Ballon de football et soccer (passes, jongles, tirs)'],
  ['combat', 'Combat / Agression', 'Combat', 'bi-shield-exclamation', 'danger', true, 'Combats, bagarres, coups, agressions, duels, multiActors Miley & Mixamo'],
  ['massage', 'Massage', 'Massage', 'bi-hand-index-thumb', 'info', true, 'Massages sur table, fauteuil massant, lit, bien-être'],
  ['hair', 'Coiffure', 'Coiff.', 'bi-scissors', 'secondary', true, 'Coiffure, sèche-cheveux, coupe, brosse, retouche cheveux'],
  ['dressing', 'Habillage', 'Habit', 'bi-bag', 'dark', true, 'Changer de tenue, essayage, placard, mode, défilé'],
  ['beauty', 'Beauté', 'Beauté', 'bi-magic', 'danger', true, 'Maquillage, coiffeuse, manucure, masque visage, miroir beauté, rasage'],
  ['reaction_positive', 'Émotion / Réaction positive', 'Réact. +', 'bi-hand-thumbs-up', 'success', false, 'Réactions positives (joie, rire, applaudissements, succès, admiration…)'],
  ['reaction_negative', 'Émotion / Réaction négative', 'Réact. −', 'bi-hand-thumbs-down', 'danger', false, 'Réactions négatives (colère, tristesse, peur, choc, dégoût, échec…)'],
  ['smile', 'Sourire', 'Sourire', 'bi-emoji-smile', 'warning', false, 'Sourires, rires, gloussements, bonne humeur'],
  ['daily_life', 'Vie quotidienne', 'Quot.', 'bi-house', 'secondary', true, 'Vie de tous les jours (hygiène, cuisine, repas, ménage, sommeil, lecture, TV, PC, téléphone, jardinage)'],
  ['succeed', 'Succès', 'Succès', 'bi-check-circle', 'success', false, 'Variantes réussies (succeed, success, win, riskySuccess, safeSuccess…)'],
  ['fail', 'Échec', 'Échec', 'bi-x-circle', 'danger', false, 'Variantes échouées (fail, failed, failure, criticalFail, epicFail, hairFail…)'],
  ['pet', 'Chien / Chat', 'Animaux', 'bi-hearts', 'warning', true, 'Interactions avec chiens et chats (laisse, jouet, friandise, examen…)'],
  ['bird', 'Oiseaux', 'Oiseau', 'bi-feather', 'info', true, 'Oiseaux, corbeaux, mangeoires'],
  ['shower', 'Douche', 'Douche', 'bi-droplet', 'info', false, 'Douche, douche-baignoire, pommeau, scènes sous la douche'],
  ['bathtub', 'Baignoire', 'Bain', 'bi-water', 'primary', true, 'Baignoire, bain moussant, douche-baignoire'],
  ['hottub', 'Jacuzzi / Spa', 'Jacuzzi', 'bi-droplet-half', 'info', true, 'Jacuzzi, spa extérieur, bain à remous'],
  ['toilet', 'Toilettes / WC', 'WC', 'bi-droplet-half', 'secondary', true, 'Toilettes, cabine WC, toilettes parlantes, réparation WC'],
  ['bathroom_sink', 'Lavabo', 'Lavabo', 'bi-droplet-fill', 'info', true, 'Lavage de mains, brossage de dents, nettoyage ou réparation du lavabo'],
  ['kitchen_sink', 'Évier', 'Évier', 'bi-moisture', 'primary', true, 'Vaisselle à l’évier, nettoyage ou réparation de l’évier'],
  ['cooking', 'Cuisine', 'Cuisine', 'bi-egg-fried', 'warning', true, 'Préparation, planche à découper, four, micro-ondes, barbecue, pâtisserie, frigo'],
  ['diy', 'Bricolage', 'Brico', 'bi-tools', 'secondary', false, 'Réparations, améliorations, menuiserie, établi, robotique, récupération'],
  ['laptop', 'Ordinateur portable', 'PC', 'bi-laptop', 'dark', false, 'Ordinateurs et PC portables (clavier, travail, navigation, jeu)'],
  ['phone', 'Téléphone portable', 'Tél.', 'bi-phone', 'success', true, 'Appels, SMS, selfies, navigation sur téléphone portable'],
  ['audio', 'Audio', 'Audio', 'bi-volume-up', 'info', true, 'Clips avec piste audio / événements sonores (_audio / _sing)'],
  ['sim1', '1 Sim (solo)', '1S', 'bi-person', 'primary', false, 'Clips avec un seul personnage, avec ou sans objet 3D'],
  ['sim1_obj1', '1 Sim + 1 objet', '1S+1O', 'bi-person-bounding-box', 'primary', false, 'Clips solo référençant exactement 1 objet 3D natif'],
  ['sim1_obj2', '1 Sim + 2 objets', '1S+2O', 'bi-boxes', 'warning', false, 'Clips solo référençant 2 objets 3D natifs ou plus (ex. siège + ordinateur)'],
  ['sim2', '2 Sims (multiActor)', '2S', 'bi-people', 'info', false, 'Clips multi-acteurs (2 Sims) sans objet 3D natif'],
  ['sim2_obj1', '2 Sims + 1 objet', '2S+1O', 'bi-people-fill', 'danger', false, 'Clips multi-acteurs (2 Sims) référençant 1 objet 3D natif ou plus'],
];

type ObjectTagSpec = {
  id: Sims4ObjectTagId;
  label: string;
  shortLabel: string;
  icon: string;
  tone: TagTone;
  objects: readonly string[];
  pattern?: RegExp;
};

const OBJECT_TAG_SPECS: readonly ObjectTagSpec[] = [
  // Vaisselle / Cuisine / Boisson
  { id: 'obj_plate', label: 'Assiette', shortLabel: 'Assiette', icon: 'bi-circle', tone: 'success', objects: ['plate', 'dirtydishes'], pattern: /(?:^|[_\s-])(?:plate|plates|dish|dishes|dirtydish|dirtydishes|assiette)(?:[_\s-\d]|$)/i },
  { id: 'obj_bowl', label: 'Bol', shortLabel: 'Bol', icon: 'bi-cup', tone: 'success', objects: ['bowl', 'mixingbowl'], pattern: /(?:^|[_\s-])(?:bowl|bowls|mixingbowl|petfoodbowl|bol)(?:[_\s-\d]|$)/i },
  { id: 'obj_cup', label: 'Verre / Tasse', shortLabel: 'Verre', icon: 'bi-cup-straw', tone: 'info', objects: ['drinktumbler', 'drinktumblershort', 'drinkstemmed', 'drinkstemmedlarge', 'drinkcuptea', 'drinkcupteahandle', 'espressocup', 'drinksippycup'], pattern: /(?:^|[_\s-])(?:glass|mug|cup|teacup|drinktumbler|drinkstemmed|espressocup|verre|tasse|gobelet)(?:[_\s-\d]|$)/i },
  { id: 'obj_bottle', label: 'Bouteille', shortLabel: 'Bouteille', icon: 'bi-droplet', tone: 'info', objects: ['bottle', 'drinkbottle', 'drinknectarbottle'], pattern: /(?:^|[_\s-])(?:bottle|drinkbottle|nectarbottle|pourbottle|bouteille)(?:[_\s-\d]|$)/i },
  { id: 'obj_shaker', label: 'Shaker', shortLabel: 'Shaker', icon: 'bi-cup-hot', tone: 'info', objects: ['shaker'], pattern: /(?:^|[_\s-])shaker(?:[_\s-\d]|$)/i },
  { id: 'obj_pizzabox', label: 'Boîte à pizza', shortLabel: 'Pizza', icon: 'bi-box', tone: 'warning', objects: ['pizzabox'], pattern: /(?:^|[_\s-])pizzabox(?:[_\s-\d]|$)/i },
  { id: 'obj_cake', label: 'Gâteau / Cupcake', shortLabel: 'Gâteau', icon: 'bi-cake2', tone: 'warning', objects: ['weddingcake', 'surprisecake', 'cupcakefactory'], pattern: /(?:^|[_\s-])(?:weddingcake|surprisecake|birthdaycake|cupcake|cupcakefactory)(?:[_\s-\d]|$)/i },
  { id: 'obj_egg', label: 'Œuf', shortLabel: 'Œuf', icon: 'bi-egg', tone: 'warning', objects: ['egg'], pattern: /(?:^|[_\s-])egg(?:[_\s-\d]|$)/i },
  { id: 'obj_potion', label: 'Potion', shortLabel: 'Potion', icon: 'bi-flask', tone: 'danger', objects: ['potion'], pattern: /(?:^|[_\s-])potion(?:[_\s-\d]|$)/i },
  { id: 'obj_knife', label: 'Couteau', shortLabel: 'Couteau', icon: 'bi-slash-lg', tone: 'secondary', objects: ['knife'], pattern: /(?:^|[_\s-])(?:knife|couteau)(?:[_\s-\d]|$)/i },
  { id: 'obj_counter', label: 'Comptoir', shortLabel: 'Comptoir', icon: 'bi-border-top', tone: 'warning', objects: ['counter'] },
  { id: 'obj_bar', label: 'Bar', shortLabel: 'Bar', icon: 'bi-shop', tone: 'info', objects: ['bar'] },
  { id: 'obj_microwave', label: 'Micro-ondes', shortLabel: 'Micro-ondes', icon: 'bi-square', tone: 'warning', objects: ['microwave'] },
  { id: 'obj_fridge', label: 'Réfrigérateur', shortLabel: 'Frigo', icon: 'bi-snow', tone: 'info', objects: ['fridge'], pattern: /(?:^|[_\s-])(?:fridge|minifridge|refrigerator|frigo)(?:[_\s-\d]|$)/i },
  { id: 'obj_coffeemaker', label: 'Cafetière', shortLabel: 'Cafetière', icon: 'bi-cup-hot-fill', tone: 'dark', objects: ['coffeemaker', 'espressomachine'] },
  { id: 'obj_cuttingboard', label: 'Planche à découper', shortLabel: 'Planche', icon: 'bi-layout-sidebar', tone: 'warning', objects: ['cuttingboard'] },
  // Hygiène / Salle de bain
  { id: 'obj_toothbrush', label: 'Brosse à dents', shortLabel: 'Brosse dents', icon: 'bi-brush', tone: 'info', objects: ['toothbrush'], pattern: /(?:brushteeth|brush_teeth|toothbrush|brosse.*dent)/i },
  { id: 'obj_sink', label: 'Lavabo / Évier', shortLabel: 'Lavabo', icon: 'bi-droplet-fill', tone: 'info', objects: ['sink'] },
  { id: 'obj_mirror', label: 'Miroir', shortLabel: 'Miroir', icon: 'bi-window', tone: 'info', objects: ['mirror'], pattern: /(?:^|[_\s-])(?:mirror|miroir)(?:[_\s-\d]|$)/i },
  { id: 'obj_shower', label: 'Douche', shortLabel: 'Douche', icon: 'bi-cloud-rain', tone: 'info', objects: ['shower', 'showertub'] },
  { id: 'obj_bathtub', label: 'Baignoire', shortLabel: 'Baignoire', icon: 'bi-water', tone: 'primary', objects: ['bathtub'] },
  { id: 'obj_hottub', label: 'Jacuzzi / Spa', shortLabel: 'Jacuzzi', icon: 'bi-droplet-half', tone: 'info', objects: ['hottub'] },
  { id: 'obj_toilet', label: 'Toilettes', shortLabel: 'WC', icon: 'bi-droplet-half', tone: 'secondary', objects: ['toilet', 'bathroomouthouse'] },
  // Mobilier
  { id: 'obj_chair', label: 'Chaise / Tabouret', shortLabel: 'Chaise', icon: 'bi-person-workspace', tone: 'primary', objects: ['sit', 'barstool'] },
  { id: 'obj_sofa', label: 'Canapé', shortLabel: 'Canapé', icon: 'bi-columns-gap', tone: 'primary', objects: ['sofa'] },
  { id: 'obj_loungechair', label: 'Transat', shortLabel: 'Transat', icon: 'bi-sun', tone: 'warning', objects: ['loungechair'] },
  { id: 'obj_bed', label: 'Lit 2 places', shortLabel: 'Lit 2P', icon: 'bi-moon-stars', tone: 'dark', objects: ['bed', 'bunkbed', 'murphybed'] },
  { id: 'obj_singlebed', label: 'Lit 1 place', shortLabel: 'Lit 1P', icon: 'bi-moon', tone: 'dark', objects: ['singlebed'] },
  { id: 'obj_crib', label: 'Berceau', shortLabel: 'Berceau', icon: 'bi-basket', tone: 'secondary', objects: ['crib'] },
  { id: 'obj_table', label: 'Table / Bureau', shortLabel: 'Table', icon: 'bi-table', tone: 'secondary', objects: ['surface', 'desk'] },
  { id: 'obj_pillow', label: 'Oreiller', shortLabel: 'Oreiller', icon: 'bi-cloud', tone: 'secondary', objects: ['pillow'], pattern: /(?:^|[_\s-])(?:pillow|pillowfight|oreiller)(?:[_\s-\d]|$)/i },
  { id: 'obj_door', label: 'Porte', shortLabel: 'Porte', icon: 'bi-door-open', tone: 'secondary', objects: ['door', 'vipropedoor'] },
  { id: 'obj_fireplace', label: 'Cheminée', shortLabel: 'Cheminée', icon: 'bi-fire', tone: 'danger', objects: ['fireplace'] },
  { id: 'obj_coffin', label: 'Cercueil', shortLabel: 'Cercueil', icon: 'bi-box-fill', tone: 'dark', objects: ['coffin'] },
  { id: 'obj_tent', label: 'Tente', shortLabel: 'Tente', icon: 'bi-triangle', tone: 'success', objects: ['tent'] },
  // Ménage / Bricolage
  { id: 'obj_broom', label: 'Balai', shortLabel: 'Balai', icon: 'bi-bucket', tone: 'success', objects: ['broom'], pattern: /(?:^|[_\s-])(?:broom|balai)(?:[_\s-\d]|$)/i },
  { id: 'obj_mop', label: 'Serpillière', shortLabel: 'Serpillière', icon: 'bi-moisture', tone: 'success', objects: ['mop'], pattern: /(?:^|[_\s-])(?:mop|mopping|serpilliere|serpillière)(?:[_\s-\d]|$)/i },
  { id: 'obj_trash', label: 'Poubelle / Déchets', shortLabel: 'Poubelle', icon: 'bi-trash', tone: 'secondary', objects: ['trash', 'trashchute', 'dumpster'] },
  { id: 'obj_hamper', label: 'Panier / Sèche-linge', shortLabel: 'Linge', icon: 'bi-basket2', tone: 'secondary', objects: ['hamper', 'dryer'] },
  { id: 'obj_puddle', label: 'Flaque', shortLabel: 'Flaque', icon: 'bi-water', tone: 'info', objects: ['puddle'] },
  // Tech / Loisirs / Musique
  { id: 'obj_computer', label: 'Ordinateur', shortLabel: 'Ordi', icon: 'bi-laptop', tone: 'dark', objects: ['computer'] },
  { id: 'obj_tablet', label: 'Tablette', shortLabel: 'Tablette', icon: 'bi-tablet', tone: 'dark', objects: ['tablet'] },
  { id: 'obj_phone', label: 'Téléphone', shortLabel: 'Tél.', icon: 'bi-phone', tone: 'success', objects: ['phone'] },
  { id: 'obj_camera', label: 'Caméra / Appareil photo', shortLabel: 'Caméra', icon: 'bi-camera', tone: 'dark', objects: ['camera'], pattern: /(?:^|[_\s-])(?:camera|camcorder|photo|camera_)(?:[_\s-\d]|$)/i },
  { id: 'obj_tv', label: 'Télévision', shortLabel: 'TV', icon: 'bi-tv', tone: 'dark', objects: ['tv'] },
  { id: 'obj_stereo', label: 'Enceinte / Hi-Fi', shortLabel: 'Enceinte', icon: 'bi-speaker', tone: 'secondary', objects: ['stereo', 'smartspeaker'] },
  { id: 'obj_microphone', label: 'Micro', shortLabel: 'Micro', icon: 'bi-mic', tone: 'info', objects: ['microphone'] },
  { id: 'obj_guitar', label: 'Guitare', shortLabel: 'Guitare', icon: 'bi-music-note', tone: 'warning', objects: ['guitar'], pattern: /(?:^|[_\s-])(?:guitar|guitare)(?:[_\s-\d]|$)/i },
  { id: 'obj_violin', label: 'Violon', shortLabel: 'Violon', icon: 'bi-music-note-beamed', tone: 'warning', objects: ['violin'], pattern: /(?:^|[_\s-])(?:violin|violon)(?:[_\s-\d]|$)/i },
  { id: 'obj_piano', label: 'Piano', shortLabel: 'Piano', icon: 'bi-music-player', tone: 'dark', objects: ['piano'], pattern: /(?:^|[_\s-])(?:piano|musicpiano)(?:[_\s-\d]|$)/i },
  { id: 'obj_book', label: 'Livre / Devoirs', shortLabel: 'Livre', icon: 'bi-book', tone: 'primary', objects: ['book', 'bookthin', 'homework'], pattern: /(?:^|[_\s-])(?:book|books|bookthin|homework|livre)(?:[_\s-\d]|$)/i },
  { id: 'obj_magazine', label: 'Magazine', shortLabel: 'Magazine', icon: 'bi-journal-richtext', tone: 'secondary', objects: ['magazine'] },
  { id: 'obj_toy', label: 'Jouet / Peluche / Pâte', shortLabel: 'Jouet', icon: 'bi-dice-5', tone: 'warning', objects: ['toy', 'toybox', 'dollhouse', 'stuffedanimal', 'nestingblocks', 'voodoodoll', 'clayblob'] },
  { id: 'obj_chess', label: 'Échecs', shortLabel: 'Échecs', icon: 'bi-grid-3x3', tone: 'dark', objects: ['chess'] },
  { id: 'obj_dartboard', label: 'Fléchettes', shortLabel: 'Fléchettes', icon: 'bi-bullseye', tone: 'danger', objects: ['dartboard'] },
  { id: 'obj_dancefloor', label: 'Piste de danse', shortLabel: 'Piste', icon: 'bi-stars', tone: 'info', objects: ['dancefloor'] },
  // Sport / Extérieur / Science / Divers
  { id: 'obj_bicycle', label: 'Vélo', shortLabel: 'Vélo', icon: 'bi-bicycle', tone: 'primary', objects: ['bicycle'] },
  { id: 'obj_treadmill', label: 'Tapis de course', shortLabel: 'Tapis', icon: 'bi-speedometer2', tone: 'success', objects: ['treadmill'] },
  { id: 'obj_workoutmachine', label: 'Appareil de muscu', shortLabel: 'Muscu', icon: 'bi-heart-pulse', tone: 'success', objects: ['workoutmachine'] },
  { id: 'obj_punchingbag', label: 'Sac de frappe', shortLabel: 'Sac frappe', icon: 'bi-shield', tone: 'danger', objects: ['punchingbag'] },
  { id: 'obj_fishing', label: 'Pêche', shortLabel: 'Pêche', icon: 'bi-tsunami', tone: 'info', objects: ['fishingspot', 'fishinghole'] },
  { id: 'obj_bonfire', label: 'Feu de camp', shortLabel: 'Feu', icon: 'bi-fire', tone: 'danger', objects: ['bonfire', 'campfire'] },
  { id: 'obj_grill', label: 'Barbecue', shortLabel: 'BBQ', icon: 'bi-egg-fried', tone: 'warning', objects: ['grill'] },
  { id: 'obj_umbrella', label: 'Parapluie', shortLabel: 'Parapluie', icon: 'bi-umbrella', tone: 'info', objects: ['umbrella'] },
  { id: 'obj_mailbox', label: 'Boîte aux lettres', shortLabel: 'Courrier', icon: 'bi-mailbox', tone: 'secondary', objects: ['mailbox', 'mailboxwall'] },
  { id: 'obj_vendingmachine', label: 'Distributeur', shortLabel: 'Distributeur', icon: 'bi-box-seam', tone: 'warning', objects: ['vendingmachine'] },
  { id: 'obj_microscope', label: 'Microscope', shortLabel: 'Microscope', icon: 'bi-search', tone: 'info', objects: ['microscope', 'microscopestation'] },
  { id: 'obj_observatory', label: 'Observatoire', shortLabel: 'Observatoire', icon: 'bi-binoculars', tone: 'dark', objects: ['observatory'] },
  { id: 'obj_rocketship', label: 'Fusée', shortLabel: 'Fusée', icon: 'bi-rocket', tone: 'danger', objects: ['rocketship'] },
  { id: 'obj_bonsai', label: 'Bonsaï', shortLabel: 'Bonsaï', icon: 'bi-tree', tone: 'success', objects: ['bonsai'] },
  { id: 'obj_bush', label: 'Buisson', shortLabel: 'Buisson', icon: 'bi-flower1', tone: 'success', objects: ['bush'] },
  { id: 'obj_snow', label: 'Neige / Bonhomme', shortLabel: 'Neige', icon: 'bi-snow2', tone: 'info', objects: ['snowpal', 'snowangel', 'snowdrift'] },
  { id: 'obj_slide', label: 'Toboggan', shortLabel: 'Toboggan', icon: 'bi-water', tone: 'info', objects: ['slide'] },
  { id: 'obj_cave', label: 'Grotte', shortLabel: 'Grotte', icon: 'bi-triangle-fill', tone: 'dark', objects: ['cave'] },
  { id: 'obj_llama', label: 'Lama', shortLabel: 'Lama', icon: 'bi-emoji-sunglasses', tone: 'warning', objects: ['llama'] },
  { id: 'obj_scene_prop', label: 'Prop scène', shortLabel: 'Prop', icon: 'bi-box2', tone: 'warning', objects: [] },
];

const ALL_TAG_SPECS: readonly TagSpec[] = [
  ...TAG_SPECS,
  ...OBJECT_TAG_SPECS.map((spec): TagSpec => [
    spec.id,
    spec.label,
    spec.shortLabel,
    spec.icon,
    spec.tone,
    true,
    spec.objects.length > 0
      ? `Clips utilisant l’objet : ${spec.label} (${spec.objects.join(', ')})`
      : `Clips utilisant un prop de scène (ex. verre, bouteille, jouet…)`,
  ]),
];

export const SIMS4_TAG_ORDER: readonly Sims4TagId[] = TAG_SPECS.map(([id]) => id);
export const SIMS4_OBJECT_TAG_ORDER: readonly Sims4ObjectTagId[] = OBJECT_TAG_SPECS.map((spec) => spec.id);
export const SIMS4_ALL_TAG_ORDER: readonly Sims4TagId[] = [...SIMS4_TAG_ORDER, ...SIMS4_OBJECT_TAG_ORDER];
export const SIMS4_TAG_META = Object.fromEntries(
  ALL_TAG_SPECS.map((spec) => [spec[0], buildTagMeta(spec)]),
) as Record<Sims4TagId, Sims4TagMeta>;

const SIMS4_TAG_SET = new Set<string>(SIMS4_ALL_TAG_ORDER);
export function isSims4TagId(value: string): value is Sims4TagId {
  return SIMS4_TAG_SET.has(value);
}

const OBJECT_TAG_BY_KEY = new Map<string, Sims4ObjectTagId[]>();
for (const spec of OBJECT_TAG_SPECS) {
  for (const key of spec.objects) {
    const low = key.toLowerCase();
    const list = OBJECT_TAG_BY_KEY.get(low);
    if (list) list.push(spec.id);
    else OBJECT_TAG_BY_KEY.set(low, [spec.id]);
  }
}

const wordSet = (words: string) => new Set(words.split(' '));

const SEATED_CATEGORIES = wordSet('seated sit chair chairdining diningchair sofa couch loveseat sectionalsofas barstool stool bench picnictable ottoman massagechair hairandmakeupchair meditationstool rockingchair sitintimatewatch sitcrosslegged pedicurechair dentistchair wheelchair highchair bleacher booth restaurantbooth');
const SEATED_LOCATIONS = wordSet('sofa loveseat love_seat chair_living chair_desk chair_dining chair_stool chair_lounge_sofa bench_outdoor ottoman table_dining_long table_dining_short table_dining_2x table_dining_3x dinning_table table_picnic murphy_loveseat toilet toilet_stall hottub sauna desk');
const SEATED_NAME_RE = /(?:^|[_\s-])(?:seated|sit|sitting|sitdown|stool|sofa|couch|loveseat|chair|bench|assis|assise|assises)(?:[_\s-\d]|$)/i;
const SEATED_EXCLUDE_RE = /(?:^|[_\s-])(?:situps|sit_up|situp)(?:[_\s-\d]|$)/i;

const STANDING_NAME_RE = /(?:^|[_\s-])(?:stand|standing|debout)(?:[_\s-\d]|$)/i;
const STANDING_EXCLUDE_CATEGORIES = wordSet('swim oceanswimming freediving scubafreedivingsnorkeling kneel jointummytime');
const STANDING_EXCLUDE_NAME_RE = /(?:^|[_\s-])(?:swim|swimming|freediving|scuba|oceanswimming|kneel|kneeling|crouch|crouching|crawl|crawling|squat|squats|tummytime|jointummytime|passout|faint)(?:[_\s-\d]|$)/i;

const WALK_NAME_RE = /(?:^|[_\s-])(?:walk|walking|walkstyle|stroll|stride|strut|march|tiptoe|sneak|waddle|swagger|catwalk|runway|pace|marche)(?:[_\s-\d]|$)/i;
const WALK_CAMEL_RE = /(?:^|[_\s-])(?:powerWalk|catWalk|moonWalk|sleepWalk|sideStep|walk[A-Z])/;
const LOCOMOTION_CATEGORIES = wordSet('loco locomotion swim oceanswimming freediving scubafreedivingsnorkeling iceskate rollerskate');
const LOCOMOTION_NAME_RE = /(?:^|[_\s-])(?:loco|locomotion|walk|walking|walkstyle|run|running|jog|jogging|sprint|dash|rush|scurry|sneak|tiptoe|creep|crawl|crawling|climb|climbing|swim|swimming|jump|jumping|hop|hopping|skip|skipping|leap|leaping|skate|skating|glide|stroll|stride|strut|march|waddle|swagger|catwalk|pace|déplacement|deplacement|course|marche|nage)(?:[_\s-\d]|$)/i;
const LOCOMOTION_CAMEL_RE = /(?:^|[_\s-])(?:powerWalk|catWalk|moonWalk|sleepWalk|sideStep|walk[A-Z]|run[A-Z]|jog[A-Z])/;

const DISCUSSION_CATEGORIES = wordSet('soc friendly mischief funny mean romantic asymcelebsocial podium microphone phone interview debate argument chat talk gossip social speech lecture call weddingceremony');
const DISCUSSION_NAME_RE = /(?:^|[_\s-])(?:chat|talk|talking|listen|listening|speak|speaking|gossip|discuss|discussion|converse|conversation|debate|argue|arguing|argument|ask|tell|joke|compliment|flirt|rant|confess|yell|shout|whisper|lecture|speech|interview|social|greet|greeting|goodbye|farewell|apologize|brag|boast|congratulate|encourage|explain|inquire|invite|mock|insult|scold|soothe|sympathize|thank|warn|introduce|callover|talkto)(?:[_\s-\d]|$)/i;

const FLIRT_NAME_RE = /(?<!un)flirt/i;

const HUG_NAME_RE = /(?:^|[_\s-:])(?:hug|hugs|hugging|hugged|embrace|embracing|cuddle|cuddles|cuddling|snuggle|snuggling|calin|câlin|câlins)(?:[_\s-\d:]|$)/i;
const HUG_CAMEL_RE = /(?:^|[_\s-:])(?:hug|embrace|cuddle|snuggle)[A-Z]/;

const KISS_NAME_RE = /(?:^|[_\s-:])(?:kiss|kisses|kissing|kissed|smooch|peck|makeout|make_out|frenchkiss|baiser|baisers|bisou|bisous)(?:[_\s-\d:]|$)/i;
const KISS_CAMEL_RE = /(?:^|[_\s-:])(?:kiss|smooch|makeOut|frenchKiss)[A-Z]/;

const WOOHOO_NAME_RE = /(?:woohoo|tryforbaby|messaround|makeout|make_out|skinnydip|bed_intimate|foreplay|climax|blowjob|handjob|cowgirl|doggy|missionary)/i;

const MEAL_CATEGORIES = wordSet('plate bowl foodball mixingbowl foodconeeat cook cottoncandy swirllollies foodhandwhole pizzabox weddingcake birthdaycake eat cupcakefactory dining eating buffet');
const MEAL_NAME_RE = /(?:^|[_\s-])(?:eat|eating|meal|chew|bite|feast|snack|breakfast|lunch|dinner|supper|banquet|dine|dining|tasting|taste|repas|manger)(?:[_\s-\d]|$)/i;

const LYING_CATEGORIES = wordSet('bedsleep sleepingbag loungechair floatlounger hospitalbed massagetable massage coffin bunkbed tent sleepingpod stargaze beachtowel hammock airmattress futon');
const LYING_LOCATIONS = wordSet('double_bed single_bed bunk_bed murphy_double_bed beach_towel massage_table massagetable chair_lounge chair_lounge_float');
const LYING_NAME_RE = /(?:^|[_\s-])(?:lay|laying|lie|lying|liedown|sleep|sleeping|asleep|nap|napping|slumber|snooze|snore|doze|passout|pass_out|faint|fainting|collapse|sunbathe|tanning|lounging|lounge|relax_bed|bed_relax|rest_bed|stargaze|cloudgaze|snowangel|backfloat|float_back|cuddle_asleep|inbed|allonge|allongé|couche|couché)(?:[_\s-\d]|$)/i;
const LYING_CATEGORY_EXCLUDE_RE = /(?:^|_)(?:clean|repair|upgrade|salvage|sabotage|sit_idle|seated|discuss|talk|inspect|break)(?:_|$)/i;

const CLEANING_CATEGORIES = wordSet('cleanup cleaning vacuumcleaner broom mop vacuum laundry laundrybag washingmachine dryer washline washtub hamper ironingboard dishwasher dirtydish dirtydishes trash trashupdate trashcan trashcanindoor trashcanoutdoor trashchute clean puddle litter litterbox');
const CLEANING_NAME_RE = /(?:^|[_\s-])(?:clean|cleanup|cleaning|mop|mopping|sweep|sweeping|broom|vacuum|vacuuming|dust|dusting|wipe|wiping|scrub|scrubbing|polish|tidy|tidying|washdishes|wash_dishes|rinse_dish|load_dishwasher|unload_dishwasher|laundry|wash_clothes|fold_clothes|trash|garbage|litter|empty_trash|takeout_trash|scoop|rake|raking|leafblower|pressurewash|bleach|disinfect|sanitize|stain|unclog|plunge|plunger|makebed|make_bed|change_sheets|spruce|emptyoutdoortrash)(?:[_\s-\d]|$)/i;

const OBJECT_CATEGORIES = wordSet('genericswipe');
const OBJECT_NAME_RE = /(?:^|[_\s-])place(?:[A-Z_\s-\d]|$)/;
const OBJECT_NAME_CI_RE = /(?:^|[_\s-])(?:pickup|pick_up|putdown|put_down|putaway|put_away|carry|carrying|grab|grabbing|drop|dropping|retrieve|fetch|deliver|handover|hand_over|unpack|unbox|stash|stow|settable|set_table|clear_table|cleartable|collect|gather|harvest|pluck)(?:[_\s-\d]|$)/i;
const OBJECT_NAME_CAMEL_RE = /(?:^|[_\s-])(?:pickUp|putDown|putAway|handOver|clearTable|setTable|grab[A-Z])/;
const OBJECT_EXCLUDE_RE = /(?:pickUpLine|placeOrder)/i;

const DANCE_CATEGORIES = wordSet('dance dancefloor synchdance paireddancing groupdancing dancing');
const DANCE_NAME_RE = /(?:dance|dancing|dancer|boogie|groove|salsa|tango|waltz|ballet|breakdance|hiphop|hip_hop|zumba|capoeira|rumba|chacha|cha_cha|slowdance|slow_dance|macarena|moonwalk|robot_dance|twerk|voguing|disco|linedance|line_dance|hula|flamenco|bboy|ballroom|twostep|two_step|danse)/i;
const DANCE_EXCLUDE_RE = /chordanddance/i;

const DRINK_CATEGORIES = wordSet('bar energydrink drinktumbler drinktumblershort drinkstemmed drinkstemmedlarge drinkbottle drinknectarbottle espressomachine drinkcuptea drinkcupteahandle espressocup juicekeg givedrink bottle drinksippycup espressoportafilter juicepong juicefizzer coffeemaker thriftstorebubbletea shaker');
const DRINK_NAME_RE = /(?:^|[_\s-])(?:drink|drinking|sip|sipping|pourbottle|givedrink|espresso|coffee|tea|juice|cocktail|nectar|soda|boisson|boire|toast)(?:[_\s-\d]|$)/i;

const SPORT_CATEGORIES = wordSet('football soccerball basketball pingpong bowlinglane archery iceskate rollerskate dartboard climbingroute cheerleading swim juicepong');
const SPORT_NAME_RE = /(?:^|[_\s-])(?:sport|sports|soccer|football|soccerball|basketball|volleyball|tennis|golf|bowling|pingpong|archery|iceskate|rollerskate|skateboard|snowboard|surfing|surf|swim|swimming|cheerleading|boxing|martial|arts martiaux|darts|foot)(?:[_\s-\d]|$)/i;

const YOGA_NAME_RE = /(?:^|[_\s-])yoga(?:mat)?(?:[_\s-\d]|$)/i;
const FITNESS_CATEGORIES = wordSet('workoutmachine workoutvideos treadmill treadmillrockclimbingwall hospitaltreadmill freeweights punchingbag yoga situps meditationstool');
const FITNESS_NAME_RE = /(?:^|[_\s-])(?:fitness|workout|exercise|jog|jogging|pushup|pushups|situp|situps|stretch|stretching|squat|squats|yoga|pilates|gym|aerobics|treadmill|weights|freeweights|punchingbag|meditate|meditation)(?:[_\s-\d]|$)/i;

const FOOTBALL_CATEGORIES = wordSet('football soccerball');
const FOOTBALL_NAME_RE = /(?:^|[_\s-])(?:soccer|football|soccerball|kickball|goalie|dribble|foot)(?:[_\s-\d]|$)/i;

const COMBAT_CATEGORIES = wordSet('combat punchingbag');
const COMBAT_NAME_RE = /(?:^|[_\s-:])(?:combat|fight|fighting|fisticuffs|brawl|duel|sparring|spar|punch|punches|punching|uppercut|slap|slapfight|spinslap|slapping|kick|kicks|kicking|headlock|suplex|takedown|slam|attack|attacks|attacking|assault|assassination|hostage|knockout|wrestle|wrestling|agression|aggression|agress|tackle|bagarre)(?:[_\s-\d:]|$)/i;
const COMBAT_EXCLUDE_RE = /(?:fruitpunch|kneeslap|scarystory|monsterattacks|pillowfight)/i;

const MASSAGE_CATEGORIES = wordSet('massage massagechair massagetable steamroom');
const MASSAGE_NAME_RE = /(?:^|[_\s-])(?:massage|backrub|footrub|givemassage|askmassage)(?:[_\s-\d]|$)/i;
const MANUAL_MASSAGE_SHOWER_RE = /\bazmodan22:posepack_202108302121464288_set_1\b/i;

const HAIR_NAME_RE = /(?:^|[_\s-])(?:hair|haircut|blowdryer|scissors|comb|brushhair|fusshair|changehair|coiffure|coiffer)(?:[_\s-\d]|$)/i;
const HAIR_CAMEL_RE = /(?:^|[_\s-])(?:changeHair|fussHair|brushHair|blowDryer|hairFail)/;

const DRESSING_CATEGORIES = wordSet('clotheschange wardrobefittingpedestal styleinfluencer clothingpile suitcaseadult closet');
const DRESSING_NAME_RE = /(?:^|[_\s-])(?:clotheschange|getdressed|undress|outfit|wardrobe|smoothclothes|tryon|fashion|catwalk|runway|fitting|défilé|defile|habillage|habiller)(?:[_\s-\d]|$)/i;

const BEAUTY_CATEGORIES = wordSet('vanitytable facemaskspa facialoverlay styleboard');
const BEAUTY_NAME_RE = /(?:^|[_\s-])(?:makeup|applymakeup|checkmakeup|lipstick|lipbalm|eyeliner|mascara|blush|filenails|manicure|pedicure|skincare|perfume|cologne|lotion|sunscreen|checkouttwist|shave[a-z]*|shaving|razor|rasage|raser|maquillage|beauté|beaute)(?:[_\s-\d]|$)/i;

const REACTION_SCOPE_RE = /(?:^|[_\s-])(?:react|reaction|reactionlet)(?:[_\s-\d]|$)/i;
const REACTION_POS_RE = /(?:^|[_\s-])(?:happy|joy|cheer|excited|love|smile|smiling|laugh|laughing|laughpoint|clap|applaud|yay|succeed|success|win|admire|awe|amazed|delight|impressed|flirt|proud|confident|inspired|playful|elated|giggle|kneeslap|leapintoarms|positive|good|great|woo|meaningfullook)(?:[_\s-\d]|$)/i;
const REACTION_NEG_RE = /(?:^|[_\s-])(?:angry|mad|sad|cry|crying|fear|scare|scared|shock|disgust|gross|yuck|ew|boo|fail|failure|lose|loss|bad|horrif|terrif|panic|cringe|embarrass|ashamed|hurt|pain|annoy|frustrat|upset|disappoint|reject|negative|tense|uncomfort|bored|tired|exhaust|sick|nausea|vomit|faint|startle|suspicious|jealous|envious|rage|furious|gasp|groan|sigh|facepalm|tantrum|chewout|yellat|noway|dud|confused|wipetear)(?:[_\s-\d]|$)/i;

const SMILE_NAME_RE = /(?:^|[_\s-])(?:smile|smiling|grin|smirk|chuckle|giggle|laugh|laughing|laughpoint|laughwaveoff|happy|joy|cheerup|beam|sourire|sourires)(?:[_\s-\d]|$)/i;
const SUCCEED_NAME_RE = /(?:^|[_\s-])(?:succeed|succeeds|succeeded|success|successful|win|wins)(?:[_\s-\d]|$)/i;
const SUCCEED_CAMEL_RE = /(?:Success|Succeed)(?:[A-Z_\d]|$)/;
const FAIL_NAME_RE = /(?:^|[_\s-])(?:fail|fails|failed|failure|epicfail|criticalfail|riskyfail|safefail|lose|loss)(?:[_\s-\d]|$)/i;
const FAIL_CAMEL_RE = /Fail(?:ed|ure)?(?:[A-Z_\d]|$)/;

const PET_CATEGORIES = wordSet('catwand catwandfuzz pettreat petfoodbowl petleash petexam petscan encouragepet litterbox');
const PET_NAME_RE = /(?:^|[_\s-])(?:dog|dogs|cat|cats|pet|pets|puppy|kitten|smalldog|largedog|catwand|petbowl|petbed|petleash|petfoodbowl|litterbox|scratchpost|chien)(?:[_\s-\d]|$)/i;

const BIRD_CATEGORIES = wordSet('bird birdfeeder crow');
const BIRD_NAME_RE = /(?:^|[_\s-])(?:bird|birds|crow|parrot|owl|duck|swan|pigeon|raven|eagle|flamingo|birdhouse|birdfeeder|singtobirds|oiseau|oiseaux)(?:[_\s-\d]|$)/i;

const SHOWER_CATEGORIES = wordSet('shower showertub showerhead');
const SHOWER_LOCATIONS = wordSet('shower shower_tub open_shower');
const SHOWER_NAME_RE = /(?:^|[_\s-])(?:shower|showering|showerhead|showertub|openshower|showerstall|douche)(?:[_\s-\d]|$)/i;

const BATHTUB_CATEGORIES = wordSet('bathtub showertub whirlpool');
const BATHTUB_LOCATIONS = wordSet('bathtub shower_tub');
const BATHTUB_NAME_RE = /(?:^|[_\s-])(?:bathtub|takebath|bubblebath|showertub|baignoire|bain)(?:[_\s-\d]|$)/i;

const HOTTUB_CATEGORIES = wordSet('hottub hottubinground');
const HOTTUB_LOCATIONS = wordSet('hottub corner_bathtub');
const HOTTUB_NAME_RE = /(?:^|[_\s-])(?:hottub|hottubinground|jacuzzi)(?:[_\s-\d]|$)/i;

const TOILET_CATEGORIES = wordSet('toilet talkingtoilet toiletstall');
const TOILET_LOCATIONS = wordSet('toilet toilet_stall');
const TOILET_NAME_RE = /(?:^|[_\s-])(?:toilet|talkingtoilet|toiletstall|urinal|wc)(?:[_\s-\d]|$)/i;

const SINK_SHARED_RE = /(?:^|[_\s-])sink_(?:clean|repair)|repair_plumbing_sink/i;
const BATHROOM_SINK_RE = /(?:^|[_\s-])(?:washhands|brushteeth|lavabo)(?:[_\s-\d]|$)/i;
const KITCHEN_SINK_RE = /(?:^|[_\s-])(?:washdishes|washdish|breakdish|evier|évier)(?:[_\s-\d]|$)/i;

const COOKING_CATEGORIES = wordSet('cook bake cuttingboard mixingbowl grill oven ovencountertop microwave fryingpan pot fridge minifridge counter cupcakefactory icecreammaker');
const COOKING_NAME_RE = /(?:^|[_\s-])(?:cook|cooking|bake|baking|stove|oven|microwave|grill|fridge|cuttingboard|mixingbowl|fryingpan|recipe|kitchen|cuisine|cuisiner)(?:[_\s-\d]|$)/i;

const DIY_CATEGORIES = wordSet('repair upgrade woodworking crafttable roboticstable inventionconstructor fabricator salvageelectronic salvagejunk salvagekitchen salvageplumbing buildladder papercraft');
const DIY_NAME_RE = /(?:^|[_\s-])(?:repair|upgrade|salvage|woodwork|woodworking|workbench|handiness|wrench|drill|screwdriver|tinker|fabricator|bricolage)(?:[_\s-\d]|$)/i;

const LAPTOP_CATEGORIES = wordSet('laptop portablecomputer computer computerstand');
const LAPTOP_NAME_RE = /(?:^|[_\s-])(?:laptop|portablecomputer|computer|computerstand|ordinateur)(?:[_\s-\d]|$)/i;

const PHONE_CATEGORIES = wordSet('phone frontdeskphone matchmakingapp');
const PHONE_NAME_RE = /(?:^|[_\s-])(?:phone|cellphone|selfie|texting|takeselfiewith|telephone|téléphone)(?:[_\s-\d]|$)/i;
export const AUDIO_NAME_RE = /_(?:audio|sing)(?:[_\s-\d]|$)/i;

const DAILY_LIFE_CATEGORIES = wordSet('bed bedsleep bunkbed bathtub shower showertub sink toilet talkingtoilet book bookthin phone computer computerstand tv television gardening pottedplants verticalgarden cook cleanup cleaning vacuumcleaner trash trashupdate laundry laundrybag washingmachine dryer washtub hamper plate bowl mixingbowl coffeemaker espressomachine espressocup drinkcuptea drinkcupteahandle repair mirror vanitytable clotheschange');

export type Sims4TaggableClip = Pick<
  Sims4CatalogClip,
  'name' | 'displayName' | 'prefix' | 'category' | 'locations' | 'actorClipNames'
>;

export function getSims4ClipTags(clip: Sims4TaggableClip): Sims4TagId[] {
  const category = clip.category.toLowerCase();
  const isWickedWhims = category === 'wickedwhims';
  const rawNames = [clip.name, ...(clip.actorClipNames ?? [])].join(' ');
  const fullText = `${rawNames} ${clip.displayName ?? ''}`;
  const labelText = isWickedWhims ? rawNames : fullText;
  const locations = clip.locations?.map(loc => loc.toLowerCase()) ?? [];
  const tags: Sims4TagId[] = [];
  const hasLoc = (set: Set<string>) => locations.some(loc => set.has(loc));

  if (SEATED_CATEGORIES.has(category) || hasLoc(SEATED_LOCATIONS) || (!SEATED_EXCLUDE_RE.test(labelText) && SEATED_NAME_RE.test(labelText))) tags.push('seated');
  const isWalk = !isWickedWhims && (WALK_NAME_RE.test(labelText) || WALK_CAMEL_RE.test(rawNames));
  if (isWalk) tags.push('walk');
  if (!isWickedWhims && (isWalk || LOCOMOTION_CATEGORIES.has(category) || LOCOMOTION_NAME_RE.test(labelText) || LOCOMOTION_CAMEL_RE.test(rawNames))) tags.push('locomotion');
  if (!isWickedWhims && (DISCUSSION_CATEGORIES.has(category) || DISCUSSION_NAME_RE.test(rawNames))) tags.push('discussion');
  if (category === 'flirt' || FLIRT_NAME_RE.test(fullText)) tags.push('flirt');
  if (HUG_NAME_RE.test(fullText) || HUG_CAMEL_RE.test(fullText)) tags.push('hug');
  if (KISS_NAME_RE.test(fullText) || KISS_CAMEL_RE.test(fullText)) tags.push('kiss');
  if (isWickedWhims || WOOHOO_NAME_RE.test(rawNames)) tags.push('woohoo');
  if ((LYING_CATEGORIES.has(category) && !LYING_CATEGORY_EXCLUDE_RE.test(rawNames)) || hasLoc(LYING_LOCATIONS) || LYING_NAME_RE.test(labelText)) tags.push('lying');
  if (!isWickedWhims && (MEAL_CATEGORIES.has(category) || MEAL_NAME_RE.test(rawNames))) tags.push('meal');
  if (!isWickedWhims && (DRINK_CATEGORIES.has(category) || DRINK_NAME_RE.test(rawNames))) tags.push('drink');
  if (CLEANING_CATEGORIES.has(category) || CLEANING_NAME_RE.test(rawNames)) tags.push('cleaning');
  if (OBJECT_CATEGORIES.has(category) || (!OBJECT_EXCLUDE_RE.test(rawNames) && (OBJECT_NAME_RE.test(rawNames) || OBJECT_NAME_CI_RE.test(rawNames) || OBJECT_NAME_CAMEL_RE.test(rawNames)))) tags.push('object');
  if (DANCE_CATEGORIES.has(category) || (!DANCE_EXCLUDE_RE.test(rawNames) && DANCE_NAME_RE.test(labelText))) tags.push('dance');
  if (!isWickedWhims && (SPORT_CATEGORIES.has(category) || SPORT_NAME_RE.test(labelText))) tags.push('sport');
  if (!isWickedWhims && (FITNESS_CATEGORIES.has(category) || FITNESS_NAME_RE.test(labelText))) tags.push('fitness');
  if (!isWickedWhims && (category === 'yoga' || YOGA_NAME_RE.test(labelText))) tags.push('yoga');
  if (!isWickedWhims && (FOOTBALL_CATEGORIES.has(category) || FOOTBALL_NAME_RE.test(labelText))) tags.push('football');
  if (!isWickedWhims && (COMBAT_CATEGORIES.has(category) || (!COMBAT_EXCLUDE_RE.test(rawNames) && COMBAT_NAME_RE.test(labelText)))) tags.push('combat');
  const isManualMassage = MANUAL_MASSAGE_SHOWER_RE.test(rawNames) && locations.some(loc => loc === 'shower' || loc === 'shower_tub');
  if (isManualMassage || (!isWickedWhims && ((MASSAGE_CATEGORIES.has(category) && !LYING_CATEGORY_EXCLUDE_RE.test(rawNames)) || MASSAGE_NAME_RE.test(labelText)))) tags.push('massage');
  if (!isWickedWhims && (HAIR_NAME_RE.test(labelText) || HAIR_CAMEL_RE.test(labelText))) tags.push('hair');
  if (!isWickedWhims && ((DRESSING_CATEGORIES.has(category) && !WOOHOO_NAME_RE.test(rawNames)) || DRESSING_NAME_RE.test(labelText))) tags.push('dressing');
  if (!isWickedWhims && (BEAUTY_CATEGORIES.has(category) || BEAUTY_NAME_RE.test(labelText))) tags.push('beauty');

  const isReaction = !isWickedWhims && (category === 'react' || category === 'reaction' || category === 'reactionlet' || REACTION_SCOPE_RE.test(rawNames));
  if (isReaction && REACTION_POS_RE.test(rawNames)) tags.push('reaction_positive');
  if (isReaction && REACTION_NEG_RE.test(rawNames)) tags.push('reaction_negative');

  if (!isWickedWhims && SMILE_NAME_RE.test(rawNames)) tags.push('smile');
  if (!isWickedWhims && !WOOHOO_NAME_RE.test(rawNames) && DAILY_LIFE_CATEGORIES.has(category)) tags.push('daily_life');
  if (!isWickedWhims && (SUCCEED_NAME_RE.test(rawNames) || SUCCEED_CAMEL_RE.test(rawNames))) tags.push('succeed');
  if (!isWickedWhims && (FAIL_NAME_RE.test(rawNames) || FAIL_CAMEL_RE.test(rawNames))) tags.push('fail');
  if (PET_CATEGORIES.has(category) || PET_NAME_RE.test(rawNames)) tags.push('pet');
  if (BIRD_CATEGORIES.has(category) || BIRD_NAME_RE.test(rawNames)) tags.push('bird');
  if (SHOWER_CATEGORIES.has(category) || hasLoc(SHOWER_LOCATIONS) || SHOWER_NAME_RE.test(rawNames)) tags.push('shower');
  if (BATHTUB_CATEGORIES.has(category) || hasLoc(BATHTUB_LOCATIONS) || BATHTUB_NAME_RE.test(rawNames)) tags.push('bathtub');
  if (HOTTUB_CATEGORIES.has(category) || hasLoc(HOTTUB_LOCATIONS) || HOTTUB_NAME_RE.test(rawNames)) tags.push('hottub');
  if (TOILET_CATEGORIES.has(category) || hasLoc(TOILET_LOCATIONS) || TOILET_NAME_RE.test(rawNames)) tags.push('toilet');
  if (!isWickedWhims && (BATHROOM_SINK_RE.test(rawNames) || SINK_SHARED_RE.test(rawNames))) tags.push('bathroom_sink');
  if (!isWickedWhims && (KITCHEN_SINK_RE.test(rawNames) || SINK_SHARED_RE.test(rawNames))) tags.push('kitchen_sink');
  if (!isWickedWhims && (COOKING_CATEGORIES.has(category) || COOKING_NAME_RE.test(rawNames))) tags.push('cooking');
  if (!isWickedWhims && (DIY_CATEGORIES.has(category) || DIY_NAME_RE.test(rawNames))) tags.push('diy');
  if (!isWickedWhims && (LAPTOP_CATEGORIES.has(category) || LAPTOP_NAME_RE.test(rawNames))) tags.push('laptop');
  if (!isWickedWhims && (PHONE_CATEGORIES.has(category) || PHONE_NAME_RE.test(rawNames))) tags.push('phone');
  if (AUDIO_NAME_RE.test(rawNames)) tags.push('audio');

  const isSeated = tags.includes('seated');
  const isLying = tags.includes('lying');
  const isBathOrToilet = tags.includes('bathtub') || tags.includes('hottub') || tags.includes('toilet');
  const isStanding =
    (!isSeated &&
      !isLying &&
      !(isBathOrToilet && !LYING_CATEGORY_EXCLUDE_RE.test(rawNames)) &&
      !STANDING_EXCLUDE_CATEGORIES.has(category) &&
      !STANDING_EXCLUDE_NAME_RE.test(rawNames)) ||
    (!isSeated && !isLying && STANDING_NAME_RE.test(labelText));
  if (isStanding) tags.unshift('standing');

  return tags;
}

export interface Sims4ClipSceneInfo {
  hasPartner: boolean;
  objectCount: number;
  objectKeys?: readonly string[];
  hasSceneProps?: boolean;
  hasAudio?: boolean;
}

function appendObjectTags(
  tags: Sims4TagId[],
  clip: Sims4TaggableClip,
  sceneInfo?: Sims4ClipSceneInfo,
) {
  const matched = new Set<Sims4ObjectTagId>();
  const addKey = (key: string) => {
    const ids = OBJECT_TAG_BY_KEY.get(key.toLowerCase());
    if (ids) for (const id of ids) matched.add(id);
  };
  for (const key of sceneInfo?.objectKeys ?? []) addKey(key);
  addKey(clip.category);
  for (const loc of clip.locations ?? []) {
    const mapped = LOCATION_TO_OBJECT_CATEGORY[loc.trim().toUpperCase()];
    if (mapped) addKey(mapped);
  }
  const rawNames = [clip.name, ...(clip.actorClipNames ?? [])].join(' ');
  for (const spec of OBJECT_TAG_SPECS) {
    if (spec.pattern?.test(rawNames)) matched.add(spec.id);
  }
  if (sceneInfo?.hasSceneProps) matched.add('obj_scene_prop');
  for (const id of matched) {
    if (!tags.includes(id)) tags.push(id);
  }
}

export function buildSims4ClipTagMap(
  clips: readonly Sims4CatalogClip[],
  getSceneInfo?: (clip: Sims4CatalogClip) => Sims4ClipSceneInfo,
): Map<Sims4CatalogClip, Sims4TagId[]> {
  const map = new Map<Sims4CatalogClip, Sims4TagId[]>();
  for (const clip of clips) {
    const tags = getSims4ClipTags(clip);
    const sceneInfo = getSceneInfo?.(clip);
    if (sceneInfo) {
      const { hasPartner, objectCount } = sceneInfo;
      if (!hasPartner && clip.prefix !== 'a2a') tags.push('sim1');
      if (!hasPartner && objectCount === 1) tags.push('sim1_obj1');
      else if (!hasPartner && objectCount >= 2) tags.push('sim1_obj2');
      else if (hasPartner && objectCount === 0) tags.push('sim2');
      else if (hasPartner && objectCount >= 1) tags.push('sim2_obj1');
      if (sceneInfo.hasAudio && !tags.includes('audio')) tags.push('audio');
    }
    appendObjectTags(tags, clip, sceneInfo);
    map.set(clip, tags);
  }
  return map;
}

export function countSims4Tags(
  clips: readonly Sims4CatalogClip[],
  tagMap: Map<Sims4CatalogClip, Sims4TagId[]>,
  selectedTags: readonly Sims4TagId[],
): Record<Sims4TagId, number> {
  const counts = Object.fromEntries(SIMS4_ALL_TAG_ORDER.map((tag) => [tag, 0])) as Record<Sims4TagId, number>;
  for (const clip of clips) {
    const tags = tagMap.get(clip) ?? [];
    if (selectedTags.length > 0 && !selectedTags.every((t) => tags.includes(t))) continue;
    for (const tag of tags) counts[tag]++;
  }
  return counts;
}
