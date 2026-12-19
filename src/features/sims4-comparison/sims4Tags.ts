import type { Sims4CatalogClip } from './sims4Types';

export type Sims4TagId =
  | 'seated'
  | 'discussion'
  | 'hug'
  | 'kiss'
  | 'woohoo'
  | 'lying'
  | 'meal'
  | 'drink'
  | 'cleaning'
  | 'object'
  | 'dance'
  | 'sport'
  | 'fitness'
  | 'football'
  | 'massage'
  | 'hair'
  | 'dressing'
  | 'beauty'
  | 'reaction_positive'
  | 'reaction_negative'
  | 'smile'
  | 'daily_life'
  | 'succeed'
  | 'fail'
  | 'pet'
  | 'bird'
  | 'shower'
  | 'bathtub'
  | 'toilet'
  | 'bathroom_sink'
  | 'kitchen_sink'
  | 'cooking'
  | 'diy'
  | 'laptop'
  | 'phone'
  | 'sim1_obj1'
  | 'sim1_obj2'
  | 'sim2'
  | 'sim2_obj1';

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

export const SIMS4_TAG_ORDER: readonly Sims4TagId[] = [
  'seated',
  'discussion',
  'hug',
  'kiss',
  'woohoo',
  'lying',
  'meal',
  'drink',
  'cleaning',
  'object',
  'dance',
  'sport',
  'fitness',
  'football',
  'massage',
  'hair',
  'dressing',
  'beauty',
  'reaction_positive',
  'reaction_negative',
  'smile',
  'daily_life',
  'succeed',
  'fail',
  'pet',
  'bird',
  'shower',
  'bathtub',
  'toilet',
  'bathroom_sink',
  'kitchen_sink',
  'cooking',
  'diy',
  'laptop',
  'phone',
  'sim1_obj1',
  'sim1_obj2',
  'sim2',
  'sim2_obj1',
];

export const SIMS4_TAG_META: Record<Sims4TagId, Sims4TagMeta> = {
  seated: {
    id: 'seated',
    label: 'Assise',
    shortLabel: 'Assise',
    icon: 'bi-person-workspace',
    badgeClass: 'text-bg-primary',
    activeButtonClass: 'btn-primary',
    inactiveButtonClass: 'btn-outline-primary',
    description: 'Postures et actions assises (chaise, canapé, tabouret, banc, table…)',
  },
  discussion: {
    id: 'discussion',
    label: 'Discussion',
    shortLabel: 'Disc.',
    icon: 'bi-chat-dots',
    badgeClass: 'text-bg-info text-dark',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Conversations, écoute, interactions sociales, discours, téléphone',
  },
  hug: {
    id: 'hug',
    label: 'Câlin',
    shortLabel: 'Câlin',
    icon: 'bi-person-heart',
    badgeClass: 'bg-danger-subtle text-danger-emphasis border border-danger-subtle',
    activeButtonClass: 'btn-danger',
    inactiveButtonClass: 'btn-outline-danger',
    description: 'Câlins, étreintes, embraces, cuddles',
  },
  kiss: {
    id: 'kiss',
    label: 'Bisou',
    shortLabel: 'Bisou',
    icon: 'bi-emoji-kiss',
    badgeClass: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle',
    activeButtonClass: 'btn-warning text-dark',
    inactiveButtonClass: 'btn-outline-warning',
    description: 'Bisous, baisers, smooch, make out',
  },
  woohoo: {
    id: 'woohoo',
    label: 'Woohoo',
    shortLabel: 'Woohoo',
    icon: 'bi-heart-fill',
    badgeClass: 'text-bg-danger',
    activeButtonClass: 'btn-danger',
    inactiveButtonClass: 'btn-outline-danger',
    description: 'Scènes WickedWhims, wooHoo, tryForBaby, messAround, makeOut',
  },
  lying: {
    id: 'lying',
    label: 'Allongé / Couché',
    shortLabel: 'Couché',
    icon: 'bi-moon-stars',
    badgeClass: 'text-bg-dark',
    activeButtonClass: 'btn-dark',
    inactiveButtonClass: 'btn-outline-dark',
    description: 'Sommeil, sieste, détente sur lit / transat / serviette / table de massage',
  },
  meal: {
    id: 'meal',
    label: 'Repas',
    shortLabel: 'Repas',
    icon: 'bi-fork-knife',
    badgeClass: 'bg-success-subtle text-success-emphasis border border-success-subtle',
    activeButtonClass: 'btn-success',
    inactiveButtonClass: 'btn-outline-success',
    description: 'Manger, assiettes, bols, cuisine, service',
  },
  drink: {
    id: 'drink',
    label: 'Boisson',
    shortLabel: 'Boisson',
    icon: 'bi-cup-straw',
    badgeClass: 'bg-info-subtle text-info-emphasis border border-info-subtle',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Boire, verres, café, thé, bar, nectar, cocktails, jus',
  },
  cleaning: {
    id: 'cleaning',
    label: 'Ménage',
    shortLabel: 'Ménage',
    icon: 'bi-bucket',
    badgeClass: 'text-bg-success',
    activeButtonClass: 'btn-success',
    inactiveButtonClass: 'btn-outline-success',
    description: 'Nettoyage, vaisselle, lessive, aspirateur, balai, poubelles, flaques',
  },
  object: {
    id: 'object',
    label: 'Prise / Objet',
    shortLabel: 'Objet',
    icon: 'bi-box-seam',
    badgeClass: 'text-bg-warning text-dark',
    activeButtonClass: 'btn-warning text-dark',
    inactiveButtonClass: 'btn-outline-warning',
    description: 'Prendre, poser, porter, attraper, ranger, déplacer un objet',
  },
  dance: {
    id: 'dance',
    label: 'Danse',
    shortLabel: 'Danse',
    icon: 'bi-music-note-beamed',
    badgeClass: 'text-bg-secondary',
    activeButtonClass: 'btn-secondary',
    inactiveButtonClass: 'btn-outline-secondary',
    description: 'Danses solo, duo, salon, hip-hop, salsa, ballet, club…',
  },
  sport: {
    id: 'sport',
    label: 'Sport',
    shortLabel: 'Sport',
    icon: 'bi-trophy',
    badgeClass: 'bg-primary-subtle text-primary-emphasis border border-primary-subtle',
    activeButtonClass: 'btn-primary',
    inactiveButtonClass: 'btn-outline-primary',
    description: 'Sports collectifs, glisse, escalade, natation, ping-pong, bowling, tir à l’arc…',
  },
  fitness: {
    id: 'fitness',
    label: 'Fitness',
    shortLabel: 'Fitness',
    icon: 'bi-heart-pulse',
    badgeClass: 'bg-success-subtle text-success-emphasis border border-success-subtle',
    activeButtonClass: 'btn-success',
    inactiveButtonClass: 'btn-outline-success',
    description: 'Musculation, tapis de course, yoga, boxe, pompes, abdos, étirements',
  },
  football: {
    id: 'football',
    label: 'Football',
    shortLabel: 'Foot',
    icon: 'bi-dribbble',
    badgeClass: 'text-bg-primary',
    activeButtonClass: 'btn-primary',
    inactiveButtonClass: 'btn-outline-primary',
    description: 'Ballon de football et soccer (passes, jongles, tirs)',
  },
  massage: {
    id: 'massage',
    label: 'Massage',
    shortLabel: 'Massage',
    icon: 'bi-hand-index-thumb',
    badgeClass: 'bg-info-subtle text-info-emphasis border border-info-subtle',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Massages sur table, fauteuil massant, lit, bien-être',
  },
  hair: {
    id: 'hair',
    label: 'Coiffure',
    shortLabel: 'Coiff.',
    icon: 'bi-scissors',
    badgeClass: 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle',
    activeButtonClass: 'btn-secondary',
    inactiveButtonClass: 'btn-outline-secondary',
    description: 'Coiffure, sèche-cheveux, coupe, brosse, retouche cheveux',
  },
  dressing: {
    id: 'dressing',
    label: 'Habillage',
    shortLabel: 'Habit',
    icon: 'bi-bag',
    badgeClass: 'bg-dark-subtle text-dark-emphasis border border-dark-subtle',
    activeButtonClass: 'btn-dark',
    inactiveButtonClass: 'btn-outline-dark',
    description: 'Changer de tenue, essayage, placard, mode, défilé',
  },
  beauty: {
    id: 'beauty',
    label: 'Beauté',
    shortLabel: 'Beauté',
    icon: 'bi-magic',
    badgeClass: 'bg-danger-subtle text-danger-emphasis border border-danger-subtle',
    activeButtonClass: 'btn-danger',
    inactiveButtonClass: 'btn-outline-danger',
    description: 'Maquillage, coiffeuse, manucure, masque visage, miroir beauté',
  },
  reaction_positive: {
    id: 'reaction_positive',
    label: 'Émotion / Réaction positive',
    shortLabel: 'Réact. +',
    icon: 'bi-hand-thumbs-up',
    badgeClass: 'text-bg-success',
    activeButtonClass: 'btn-success',
    inactiveButtonClass: 'btn-outline-success',
    description: 'Réactions positives (joie, rire, applaudissements, succès, admiration…)',
  },
  reaction_negative: {
    id: 'reaction_negative',
    label: 'Émotion / Réaction négative',
    shortLabel: 'Réact. −',
    icon: 'bi-hand-thumbs-down',
    badgeClass: 'text-bg-danger',
    activeButtonClass: 'btn-danger',
    inactiveButtonClass: 'btn-outline-danger',
    description: 'Réactions négatives (colère, tristesse, peur, choc, dégoût, échec…)',
  },
  smile: {
    id: 'smile',
    label: 'Sourire',
    shortLabel: 'Sourire',
    icon: 'bi-emoji-smile',
    badgeClass: 'text-bg-warning text-dark',
    activeButtonClass: 'btn-warning text-dark',
    inactiveButtonClass: 'btn-outline-warning',
    description: 'Sourires, rires, gloussements, bonne humeur',
  },
  daily_life: {
    id: 'daily_life',
    label: 'Vie quotidienne',
    shortLabel: 'Quot.',
    icon: 'bi-house',
    badgeClass: 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle',
    activeButtonClass: 'btn-secondary',
    inactiveButtonClass: 'btn-outline-secondary',
    description: 'Vie de tous les jours (hygiène, cuisine, repas, ménage, sommeil, lecture, TV, PC, téléphone, jardinage)',
  },
  succeed: {
    id: 'succeed',
    label: 'Succès',
    shortLabel: 'Succès',
    icon: 'bi-check-circle',
    badgeClass: 'text-bg-success',
    activeButtonClass: 'btn-success',
    inactiveButtonClass: 'btn-outline-success',
    description: 'Variantes réussies (succeed, success, win, riskySuccess, safeSuccess…)',
  },
  fail: {
    id: 'fail',
    label: 'Échec',
    shortLabel: 'Échec',
    icon: 'bi-x-circle',
    badgeClass: 'text-bg-danger',
    activeButtonClass: 'btn-danger',
    inactiveButtonClass: 'btn-outline-danger',
    description: 'Variantes échouées (fail, failed, failure, criticalFail, epicFail, hairFail…)',
  },
  pet: {
    id: 'pet',
    label: 'Chien / Chat',
    shortLabel: 'Animaux',
    icon: 'bi-hearts',
    badgeClass: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle',
    activeButtonClass: 'btn-warning text-dark',
    inactiveButtonClass: 'btn-outline-warning',
    description: 'Interactions avec chiens, chats et petits animaux (laisse, jouet, friandise, examen…)',
  },
  bird: {
    id: 'bird',
    label: 'Oiseaux',
    shortLabel: 'Oiseau',
    icon: 'bi-feather',
    badgeClass: 'bg-info-subtle text-info-emphasis border border-info-subtle',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Oiseaux, corbeaux, poules, poussins, mangeoires',
  },
  shower: {
    id: 'shower',
    label: 'Douche',
    shortLabel: 'Douche',
    icon: 'bi-droplet',
    badgeClass: 'text-bg-info text-dark',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Douche, douche-baignoire, pommeau, scènes sous la douche',
  },
  bathtub: {
    id: 'bathtub',
    label: 'Baignoire',
    shortLabel: 'Bain',
    icon: 'bi-water',
    badgeClass: 'bg-primary-subtle text-primary-emphasis border border-primary-subtle',
    activeButtonClass: 'btn-primary',
    inactiveButtonClass: 'btn-outline-primary',
    description: 'Baignoire, bain moussant, jacuzzi / spa, douche-baignoire',
  },
  toilet: {
    id: 'toilet',
    label: 'Toilettes / WC',
    shortLabel: 'WC',
    icon: 'bi-droplet-half',
    badgeClass: 'bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle',
    activeButtonClass: 'btn-secondary',
    inactiveButtonClass: 'btn-outline-secondary',
    description: 'Toilettes, cabine WC, toilettes parlantes, réparation WC',
  },
  bathroom_sink: {
    id: 'bathroom_sink',
    label: 'Lavabo',
    shortLabel: 'Lavabo',
    icon: 'bi-droplet-fill',
    badgeClass: 'bg-info-subtle text-info-emphasis border border-info-subtle',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Lavage de mains, brossage de dents, nettoyage ou réparation du lavabo',
  },
  kitchen_sink: {
    id: 'kitchen_sink',
    label: 'Évier',
    shortLabel: 'Évier',
    icon: 'bi-moisture',
    badgeClass: 'bg-primary-subtle text-primary-emphasis border border-primary-subtle',
    activeButtonClass: 'btn-primary',
    inactiveButtonClass: 'btn-outline-primary',
    description: 'Vaisselle à l’évier, nettoyage ou réparation de l’évier',
  },
  cooking: {
    id: 'cooking',
    label: 'Cuisine',
    shortLabel: 'Cuisine',
    icon: 'bi-egg-fried',
    badgeClass: 'bg-warning-subtle text-warning-emphasis border border-warning-subtle',
    activeButtonClass: 'btn-warning text-dark',
    inactiveButtonClass: 'btn-outline-warning',
    description: 'Préparation, planche à découper, four, micro-ondes, barbecue, pâtisserie, frigo',
  },
  diy: {
    id: 'diy',
    label: 'Bricolage',
    shortLabel: 'Brico',
    icon: 'bi-tools',
    badgeClass: 'text-bg-secondary',
    activeButtonClass: 'btn-secondary',
    inactiveButtonClass: 'btn-outline-secondary',
    description: 'Réparations, améliorations, menuiserie, établi, robotique, récupération',
  },
  laptop: {
    id: 'laptop',
    label: 'Ordinateur portable',
    shortLabel: 'PC',
    icon: 'bi-laptop',
    badgeClass: 'text-bg-dark',
    activeButtonClass: 'btn-dark',
    inactiveButtonClass: 'btn-outline-dark',
    description: 'Ordinateurs et PC portables (clavier, travail, navigation, jeu)',
  },
  phone: {
    id: 'phone',
    label: 'Téléphone portable',
    shortLabel: 'Tél.',
    icon: 'bi-phone',
    badgeClass: 'bg-success-subtle text-success-emphasis border border-success-subtle',
    activeButtonClass: 'btn-success',
    inactiveButtonClass: 'btn-outline-success',
    description: 'Appels, SMS, selfies, navigation sur téléphone portable',
  },
  sim1_obj1: {
    id: 'sim1_obj1',
    label: '1 Sim + 1 objet',
    shortLabel: '1S+1O',
    icon: 'bi-person-bounding-box',
    badgeClass: 'text-bg-primary',
    activeButtonClass: 'btn-primary',
    inactiveButtonClass: 'btn-outline-primary',
    description: 'Clips solo référençant exactement 1 objet 3D natif',
  },
  sim1_obj2: {
    id: 'sim1_obj2',
    label: '1 Sim + 2 objets',
    shortLabel: '1S+2O',
    icon: 'bi-boxes',
    badgeClass: 'text-bg-warning text-dark',
    activeButtonClass: 'btn-warning text-dark',
    inactiveButtonClass: 'btn-outline-warning',
    description: 'Clips solo référençant 2 objets 3D natifs ou plus (ex. siège + ordinateur)',
  },
  sim2: {
    id: 'sim2',
    label: '2 Sims (duo)',
    shortLabel: '2S',
    icon: 'bi-people',
    badgeClass: 'text-bg-info text-dark',
    activeButtonClass: 'btn-info text-dark',
    inactiveButtonClass: 'btn-outline-info',
    description: 'Clips multi-acteurs (2 Sims) sans objet 3D natif',
  },
  sim2_obj1: {
    id: 'sim2_obj1',
    label: '2 Sims + 1 objet',
    shortLabel: '2S+1O',
    icon: 'bi-people-fill',
    badgeClass: 'text-bg-danger',
    activeButtonClass: 'btn-danger',
    inactiveButtonClass: 'btn-outline-danger',
    description: 'Clips multi-acteurs (2 Sims) référençant 1 objet 3D natif ou plus',
  },
};

const SIMS4_TAG_SET = new Set<string>(SIMS4_TAG_ORDER);

export function isSims4TagId(value: string): value is Sims4TagId {
  return SIMS4_TAG_SET.has(value);
}

const SEATED_CATEGORIES = new Set([
  'seated',
  'sit',
  'chair',
  'chairdining',
  'diningchair',
  'sofa',
  'couch',
  'loveseat',
  'sectionalsofas',
  'barstool',
  'stool',
  'bench',
  'picnictable',
  'ottoman',
  'massagechair',
  'hairandmakeupchair',
  'meditationstool',
  'rockingchair',
  'sitintimatewatch',
  'sitcrosslegged',
  'pedicurechair',
  'dentistchair',
  'wheelchair',
  'highchair',
  'bleacher',
  'booth',
  'restaurantbooth',
]);

const SEATED_LOCATIONS = new Set([
  'sofa',
  'loveseat',
  'love_seat',
  'chair_living',
  'chair_desk',
  'chair_dining',
  'chair_stool',
  'chair_lounge_sofa',
  'bench_outdoor',
  'ottoman',
  'table_dining_long',
  'table_dining_short',
  'table_dining_2x',
  'table_dining_3x',
  'dinning_table',
  'table_picnic',
  'murphy_loveseat',
  'toilet',
  'toilet_stall',
  'hottub',
  'sauna',
  'desk',
]);

const SEATED_NAME_RE = /(?:^|[_\s-])(?:seated|sit|sitting|sitdown|stool|sofa|couch|loveseat|chair|bench|assis|assise|assises)(?:[_\s-\d]|$)/i;
const SEATED_EXCLUDE_RE = /(?:^|[_\s-])(?:situps|sit_up|situp)(?:[_\s-\d]|$)/i;

const DISCUSSION_CATEGORIES = new Set([
  'soc',
  'friendly',
  'mischief',
  'funny',
  'mean',
  'romantic',
  'asymcelebsocial',
  'podium',
  'microphone',
  'phone',
  'interview',
  'debate',
  'argument',
  'chat',
  'talk',
  'gossip',
  'social',
  'speech',
  'lecture',
  'call',
  'weddingceremony',
]);

const DISCUSSION_NAME_RE = /(?:^|[_\s-])(?:chat|talk|talking|listen|listening|speak|speaking|gossip|discuss|discussion|converse|conversation|debate|argue|arguing|argument|ask|tell|joke|compliment|flirt|rant|confess|yell|shout|whisper|lecture|speech|interview|social|greet|greeting|goodbye|farewell|apologize|brag|boast|congratulate|encourage|explain|inquire|invite|mock|insult|scold|soothe|sympathize|thank|warn|introduce|callover|talkto)(?:[_\s-\d]|$)/i;

const HUG_NAME_RE = /(?:^|[_\s-:])(?:hug|hugs|hugging|hugged|embrace|embracing|cuddle|cuddles|cuddling|snuggle|snuggling|calin|câlin|câlins)(?:[_\s-\d:]|$)/i;
const HUG_CAMEL_RE = /(?:^|[_\s-:])(?:hug|embrace|cuddle|snuggle)[A-Z]/;

const KISS_NAME_RE = /(?:^|[_\s-:])(?:kiss|kisses|kissing|kissed|smooch|peck|makeout|make_out|frenchkiss|baiser|baisers|bisou|bisous)(?:[_\s-\d:]|$)/i;
const KISS_CAMEL_RE = /(?:^|[_\s-:])(?:kiss|smooch|makeOut|frenchKiss)[A-Z]/;

const WOOHOO_NAME_RE = /(?:woohoo|tryforbaby|messaround|makeout|make_out|skinnydip|bed_intimate|foreplay|climax|blowjob|handjob|cowgirl|doggy|missionary)/i;

const MEAL_CATEGORIES = new Set([
  'plate',
  'bowl',
  'foodball',
  'mixingbowl',
  'foodconeeat',
  'cook',
  'cottoncandy',
  'swirllollies',
  'foodhandwhole',
  'pizzabox',
  'weddingcake',
  'birthdaycake',
  'eat',
  'cupcakefactory',
  'dining',
  'eating',
  'buffet',
]);

const MEAL_NAME_RE = /(?:^|[_\s-])(?:eat|eating|meal|chew|bite|feast|snack|breakfast|lunch|dinner|supper|banquet|dine|dining|tasting|taste|repas|manger)(?:[_\s-\d]|$)/i;

const LYING_CATEGORIES = new Set([
  'bedsleep',
  'sleepingbag',
  'loungechair',
  'floatlounger',
  'hospitalbed',
  'massagetable',
  'massage',
  'coffin',
  'bunkbed',
  'tent',
  'sleepingpod',
  'stargaze',
  'beachtowel',
  'hammock',
  'airmattress',
  'futon',
]);

const LYING_LOCATIONS = new Set([
  'double_bed',
  'single_bed',
  'bunk_bed',
  'murphy_double_bed',
  'beach_towel',
  'massage_table',
  'massagetable',
  'chair_lounge',
  'chair_lounge_float',
]);

const LYING_NAME_RE = /(?:^|[_\s-])(?:lay|laying|lie|lying|liedown|sleep|sleeping|asleep|nap|napping|slumber|snooze|snore|doze|passout|pass_out|faint|fainting|collapse|sunbathe|tanning|lounging|lounge|relax_bed|bed_relax|rest_bed|stargaze|cloudgaze|snowangel|backfloat|float_back|cuddle_asleep|inbed|allonge|allongé|couche|couché)(?:[_\s-\d]|$)/i;
const LYING_CATEGORY_EXCLUDE_RE = /(?:^|_)(?:clean|repair|upgrade|salvage|sabotage|sit_idle|seated|discuss|talk|inspect|break)(?:_|$)/i;

const CLEANING_CATEGORIES = new Set([
  'cleanup',
  'cleaning',
  'vacuumcleaner',
  'dustbunny',
  'broom',
  'mop',
  'vacuum',
  'laundry',
  'laundrybag',
  'washingmachine',
  'dryer',
  'washline',
  'washtub',
  'hamper',
  'ironingboard',
  'dishwasher',
  'dirtydish',
  'dirtydishes',
  'trash',
  'trashupdate',
  'trashcan',
  'trashcanindoor',
  'trashcanoutdoor',
  'trashchute',
  'clean',
  'puddle',
  'litter',
  'litterbox',
]);

const CLEANING_NAME_RE = /(?:^|[_\s-])(?:clean|cleanup|cleaning|mop|mopping|sweep|sweeping|broom|vacuum|vacuuming|dust|dusting|wipe|wiping|scrub|scrubbing|polish|tidy|tidying|washdishes|wash_dishes|rinse_dish|load_dishwasher|unload_dishwasher|laundry|wash_clothes|fold_clothes|trash|garbage|litter|empty_trash|takeout_trash|scoop|rake|raking|leafblower|pressurewash|bleach|disinfect|sanitize|stain|unclog|plunge|plunger|makebed|make_bed|change_sheets|spruce|emptyoutdoortrash)(?:[_\s-\d]|$)/i;

const OBJECT_CATEGORIES = new Set(['genericswipe']);

const OBJECT_NAME_RE = /(?:^|[_\s-])place(?:[A-Z_\s-\d]|$)/;
const OBJECT_NAME_CI_RE = /(?:^|[_\s-])(?:pickup|pick_up|putdown|put_down|putaway|put_away|carry|carrying|grab|grabbing|drop|dropping|retrieve|fetch|deliver|handover|hand_over|unpack|unbox|stash|stow|settable|set_table|clear_table|cleartable|collect|gather|harvest|pluck)(?:[_\s-\d]|$)/i;
const OBJECT_NAME_CAMEL_RE = /(?:^|[_\s-])(?:pickUp|putDown|putAway|handOver|clearTable|setTable|grab[A-Z])/;
const OBJECT_EXCLUDE_RE = /(?:pickUpLine|placeOrder)/i;

const DANCE_CATEGORIES = new Set([
  'dance',
  'dancefloor',
  'synchdance',
  'paireddancing',
  'groupdancing',
  'dancing',
]);

const DANCE_NAME_RE = /(?:dance|dancing|dancer|boogie|groove|salsa|tango|waltz|ballet|breakdance|hiphop|hip_hop|zumba|capoeira|rumba|chacha|cha_cha|slowdance|slow_dance|macarena|moonwalk|robot_dance|twerk|voguing|disco|linedance|line_dance|hula|flamenco|bboy|ballroom|twostep|two_step|danse)/i;
const DANCE_EXCLUDE_RE = /chordanddance/i;

const DRINK_CATEGORIES = new Set([
  'bar',
  'drinktumbler',
  'drinktumblershort',
  'drinkstemmed',
  'drinkstemmedlarge',
  'drinkbottle',
  'drinknectarbottle',
  'espressomachine',
  'drinkcuptea',
  'drinkcupteahandle',
  'espressocup',
  'juicekeg',
  'givedrink',
  'bottle',
  'drinksippycup',
  'espressoportafilter',
  'juicepong',
  'juicefizzer',
  'coffeemaker',
  'thriftstorebubbletea',
  'shaker',
]);
const DRINK_NAME_RE = /(?:^|[_\s-])(?:drink|drinking|sip|sipping|pourbottle|givedrink|espresso|coffee|tea|juice|cocktail|nectar|soda|boisson|boire|toast)(?:[_\s-\d]|$)/i;

const SPORT_CATEGORIES = new Set([
  'football',
  'soccerball',
  'basketball',
  'pingpong',
  'bowlinglane',
  'archery',
  'iceskate',
  'rollerskate',
  'dartboard',
  'climbingroute',
  'cheerleading',
  'swim',
  'juicepong',
]);
const SPORT_NAME_RE = /(?:^|[_\s-])(?:sport|sports|soccer|football|soccerball|basketball|volleyball|tennis|golf|bowling|pingpong|archery|iceskate|rollerskate|skateboard|snowboard|surfing|surf|swim|swimming|cheerleading|boxing|martial|arts martiaux|darts|foot)(?:[_\s-\d]|$)/i;

const FITNESS_CATEGORIES = new Set([
  'workoutmachine',
  'workoutvideos',
  'treadmill',
  'treadmillrockclimbingwall',
  'hospitaltreadmill',
  'freeweights',
  'punchingbag',
  'yoga',
  'situps',
  'meditationstool',
]);
const FITNESS_NAME_RE = /(?:^|[_\s-])(?:fitness|workout|exercise|jog|jogging|pushup|pushups|situp|situps|stretch|stretching|squat|squats|yoga|pilates|gym|aerobics|treadmill|weights|freeweights|punchingbag|meditate|meditation)(?:[_\s-\d]|$)/i;

const FOOTBALL_CATEGORIES = new Set(['football', 'soccerball']);
const FOOTBALL_NAME_RE = /(?:^|[_\s-])(?:soccer|football|soccerball|kickball|goalie|dribble|foot)(?:[_\s-\d]|$)/i;

const MASSAGE_CATEGORIES = new Set(['massage', 'massagechair', 'massagetable', 'steamroom']);
const MASSAGE_NAME_RE = /(?:^|[_\s-])(?:massage|backrub|footrub|givemassage|askmassage)(?:[_\s-\d]|$)/i;

const HAIR_NAME_RE = /(?:^|[_\s-])(?:hair|haircut|blowdryer|scissors|comb|brushhair|fusshair|changehair|coiffure|coiffer)(?:[_\s-\d]|$)/i;
const HAIR_CAMEL_RE = /(?:^|[_\s-])(?:changeHair|fussHair|brushHair|blowDryer|hairFail)/;

const DRESSING_CATEGORIES = new Set([
  'clotheschange',
  'wardrobefittingpedestal',
  'styleinfluencer',
  'clothingpile',
  'suitcaseadult',
  'closet',
]);
const DRESSING_NAME_RE = /(?:^|[_\s-])(?:clotheschange|getdressed|undress|outfit|wardrobe|smoothclothes|tryon|fashion|catwalk|runway|fitting|défilé|defile|habillage|habiller)(?:[_\s-\d]|$)/i;

const BEAUTY_CATEGORIES = new Set(['vanitytable', 'facemaskspa', 'facialoverlay', 'styleboard']);
const BEAUTY_NAME_RE = /(?:^|[_\s-])(?:makeup|applymakeup|checkmakeup|lipstick|lipbalm|eyeliner|mascara|blush|filenails|manicure|pedicure|skincare|perfume|cologne|lotion|sunscreen|checkouttwist|maquillage|beauté|beaute)(?:[_\s-\d]|$)/i;

const REACTION_SCOPE_RE = /(?:^|[_\s-])(?:react|reaction|reactionlet)(?:[_\s-\d]|$)/i;
const REACTION_POS_RE = /(?:^|[_\s-])(?:happy|joy|cheer|excited|love|smile|smiling|laugh|laughing|laughpoint|clap|applaud|yay|succeed|success|win|admire|awe|amazed|delight|impressed|flirt|proud|confident|inspired|playful|elated|giggle|kneeslap|leapintoarms|positive|good|great|woo|meaningfullook)(?:[_\s-\d]|$)/i;
const REACTION_NEG_RE = /(?:^|[_\s-])(?:angry|mad|sad|cry|crying|fear|scare|scared|shock|disgust|gross|yuck|ew|boo|fail|failure|lose|loss|bad|horrif|terrif|panic|cringe|embarrass|ashamed|hurt|pain|annoy|frustrat|upset|disappoint|reject|negative|tense|uncomfort|bored|tired|exhaust|sick|nausea|vomit|faint|startle|suspicious|jealous|envious|rage|furious|gasp|groan|sigh|facepalm|tantrum|chewout|yellat|noway|dud|confused|wipetear)(?:[_\s-\d]|$)/i;

const SMILE_NAME_RE = /(?:^|[_\s-])(?:smile|smiling|grin|smirk|chuckle|giggle|laugh|laughing|laughpoint|laughwaveoff|happy|joy|cheerup|beam|sourire|sourires)(?:[_\s-\d]|$)/i;

const SUCCEED_NAME_RE = /(?:^|[_\s-])(?:succeed|succeeds|succeeded|success|successful|win|wins)(?:[_\s-\d]|$)/i;
const SUCCEED_CAMEL_RE = /(?:Success|Succeed)(?:[A-Z_\d]|$)/;

const FAIL_NAME_RE = /(?:^|[_\s-])(?:fail|fails|failed|failure|epicfail|criticalfail|riskyfail|safefail|lose|loss)(?:[_\s-\d]|$)/i;
const FAIL_CAMEL_RE = /Fail(?:ed|ure)?(?:[A-Z_\d]|$)/;

const PET_CATEGORIES = new Set([
  'catwand',
  'catwandfuzz',
  'pettreat',
  'petfoodbowl',
  'petleash',
  'petexam',
  'petscan',
  'minorpet',
  'minorpetcage',
  'encouragepet',
  'litterbox',
]);
const PET_NAME_RE = /(?:^|[_\s-])(?:dog|dogs|cat|cats|pet|pets|puppy|kitten|smalldog|largedog|catwand|petbowl|petbed|petleash|petfoodbowl|litterbox|scratchpost|chien)(?:[_\s-\d]|$)/i;

const BIRD_CATEGORIES = new Set(['bird', 'birdfeeder', 'chicken', 'chick', 'chickencoop', 'crow']);
const BIRD_NAME_RE = /(?:^|[_\s-])(?:bird|birds|crow|parrot|chicken|rooster|chick|owl|duck|swan|pigeon|raven|eagle|flamingo|birdhouse|birdfeeder|singtobirds|oiseau|oiseaux)(?:[_\s-\d]|$)/i;

const SHOWER_CATEGORIES = new Set(['shower', 'showertub', 'showerhead']);
const SHOWER_LOCATIONS = new Set(['shower', 'shower_tub', 'open_shower']);
const SHOWER_NAME_RE = /(?:^|[_\s-])(?:shower|showering|showerhead|showertub|openshower|showerstall|douche)(?:[_\s-\d]|$)/i;

const BATHTUB_CATEGORIES = new Set(['bathtub', 'showertub', 'hottub', 'hottubinground', 'whirlpool']);
const BATHTUB_LOCATIONS = new Set(['bathtub', 'corner_bathtub', 'shower_tub', 'hottub']);
const BATHTUB_NAME_RE = /(?:^|[_\s-])(?:bathtub|takebath|bubblebath|hottub|showertub|baignoire|bain)(?:[_\s-\d]|$)/i;

const TOILET_CATEGORIES = new Set(['toilet', 'talkingtoilet', 'toiletstall']);
const TOILET_LOCATIONS = new Set(['toilet', 'toilet_stall']);
const TOILET_NAME_RE = /(?:^|[_\s-])(?:toilet|talkingtoilet|toiletstall|urinal|wc)(?:[_\s-\d]|$)/i;

const SINK_SHARED_RE = /(?:^|[_\s-])sink_(?:clean|repair)|repair_plumbing_sink/i;
const BATHROOM_SINK_RE = /(?:^|[_\s-])(?:washhands|brushteeth|lavabo)(?:[_\s-\d]|$)/i;
const KITCHEN_SINK_RE = /(?:^|[_\s-])(?:washdishes|washdish|breakdish|evier|évier)(?:[_\s-\d]|$)/i;

const COOKING_CATEGORIES = new Set([
  'cook',
  'bake',
  'cuttingboard',
  'mixingbowl',
  'grill',
  'oven',
  'ovencountertop',
  'microwave',
  'fryingpan',
  'pot',
  'fridge',
  'minifridge',
  'counter',
  'cupcakefactory',
  'icecreammaker',
]);
const COOKING_NAME_RE = /(?:^|[_\s-])(?:cook|cooking|bake|baking|stove|oven|microwave|grill|fridge|cuttingboard|mixingbowl|fryingpan|recipe|kitchen|cuisine|cuisiner)(?:[_\s-\d]|$)/i;

const DIY_CATEGORIES = new Set([
  'repair',
  'upgrade',
  'woodworking',
  'crafttable',
  'roboticstable',
  'inventionconstructor',
  'fabricator',
  'salvageelectronic',
  'salvagejunk',
  'salvagekitchen',
  'salvageplumbing',
  'buildladder',
  'papercraft',
]);
const DIY_NAME_RE = /(?:^|[_\s-])(?:repair|upgrade|salvage|woodwork|woodworking|workbench|handiness|wrench|drill|screwdriver|tinker|fabricator|bricolage)(?:[_\s-\d]|$)/i;

const LAPTOP_CATEGORIES = new Set(['laptop', 'portablecomputer', 'computer', 'computerstand']);
const LAPTOP_NAME_RE = /(?:^|[_\s-])(?:laptop|portablecomputer|computer|computerstand|ordinateur)(?:[_\s-\d]|$)/i;

const PHONE_CATEGORIES = new Set(['phone', 'frontdeskphone', 'matchmakingapp']);
const PHONE_NAME_RE = /(?:^|[_\s-])(?:phone|cellphone|selfie|texting|takeselfiewith|telephone|téléphone)(?:[_\s-\d]|$)/i;

const DAILY_LIFE_CATEGORIES = new Set([
  'bed',
  'bedsleep',
  'bunkbed',
  'bathtub',
  'shower',
  'showertub',
  'sink',
  'toilet',
  'talkingtoilet',
  'book',
  'bookthin',
  'phone',
  'computer',
  'computerstand',
  'tv',
  'television',
  'gardening',
  'pottedplants',
  'verticalgarden',
  'cook',
  'cleanup',
  'cleaning',
  'vacuumcleaner',
  'dustbunny',
  'trash',
  'trashupdate',
  'laundry',
  'laundrybag',
  'washingmachine',
  'dryer',
  'washtub',
  'hamper',
  'plate',
  'bowl',
  'mixingbowl',
  'coffeemaker',
  'espressomachine',
  'espressocup',
  'drinkcuptea',
  'drinkcupteahandle',
  'repair',
  'mirror',
  'vanitytable',
  'clotheschange',
]);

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

  if (
    SEATED_CATEGORIES.has(category) ||
    locations.some(loc => SEATED_LOCATIONS.has(loc)) ||
    (!SEATED_EXCLUDE_RE.test(labelText) && SEATED_NAME_RE.test(labelText))
  ) {
    tags.push('seated');
  }

  if (
    !isWickedWhims &&
    (DISCUSSION_CATEGORIES.has(category) || DISCUSSION_NAME_RE.test(rawNames))
  ) {
    tags.push('discussion');
  }

  if (HUG_NAME_RE.test(fullText) || HUG_CAMEL_RE.test(fullText)) {
    tags.push('hug');
  }

  if (KISS_NAME_RE.test(fullText) || KISS_CAMEL_RE.test(fullText)) {
    tags.push('kiss');
  }

  if (isWickedWhims || WOOHOO_NAME_RE.test(rawNames)) {
    tags.push('woohoo');
  }

  if (
    (LYING_CATEGORIES.has(category) && !LYING_CATEGORY_EXCLUDE_RE.test(rawNames)) ||
    locations.some(loc => LYING_LOCATIONS.has(loc)) ||
    LYING_NAME_RE.test(isWickedWhims ? rawNames : labelText)
  ) {
    tags.push('lying');
  }

  if (
    !isWickedWhims &&
    (MEAL_CATEGORIES.has(category) || MEAL_NAME_RE.test(rawNames))
  ) {
    tags.push('meal');
  }

  if (
    !isWickedWhims &&
    (DRINK_CATEGORIES.has(category) || DRINK_NAME_RE.test(rawNames))
  ) {
    tags.push('drink');
  }

  if (
    CLEANING_CATEGORIES.has(category) ||
    CLEANING_NAME_RE.test(rawNames)
  ) {
    tags.push('cleaning');
  }

  if (
    OBJECT_CATEGORIES.has(category) ||
    (!OBJECT_EXCLUDE_RE.test(rawNames) && (
      OBJECT_NAME_RE.test(rawNames) ||
      OBJECT_NAME_CI_RE.test(rawNames) ||
      OBJECT_NAME_CAMEL_RE.test(rawNames)
    ))
  ) {
    tags.push('object');
  }

  if (
    DANCE_CATEGORIES.has(category) ||
    (!DANCE_EXCLUDE_RE.test(rawNames) && DANCE_NAME_RE.test(isWickedWhims ? rawNames : labelText))
  ) {
    tags.push('dance');
  }

  if (
    !isWickedWhims &&
    (SPORT_CATEGORIES.has(category) || SPORT_NAME_RE.test(labelText))
  ) {
    tags.push('sport');
  }

  if (
    !isWickedWhims &&
    (FITNESS_CATEGORIES.has(category) || FITNESS_NAME_RE.test(labelText))
  ) {
    tags.push('fitness');
  }

  if (
    !isWickedWhims &&
    (FOOTBALL_CATEGORIES.has(category) || FOOTBALL_NAME_RE.test(labelText))
  ) {
    tags.push('football');
  }

  if (
    !isWickedWhims &&
    ((MASSAGE_CATEGORIES.has(category) && !LYING_CATEGORY_EXCLUDE_RE.test(rawNames)) || MASSAGE_NAME_RE.test(labelText))
  ) {
    tags.push('massage');
  }

  if (
    !isWickedWhims &&
    (HAIR_NAME_RE.test(labelText) || HAIR_CAMEL_RE.test(labelText))
  ) {
    tags.push('hair');
  }

  if (
    !isWickedWhims &&
    ((DRESSING_CATEGORIES.has(category) && !WOOHOO_NAME_RE.test(rawNames)) || DRESSING_NAME_RE.test(labelText))
  ) {
    tags.push('dressing');
  }

  if (
    !isWickedWhims &&
    (BEAUTY_CATEGORIES.has(category) || BEAUTY_NAME_RE.test(labelText))
  ) {
    tags.push('beauty');
  }

  const isReaction =
    !isWickedWhims &&
    (category === 'react' || category === 'reaction' || category === 'reactionlet' || REACTION_SCOPE_RE.test(rawNames));
  if (isReaction && REACTION_POS_RE.test(rawNames)) {
    tags.push('reaction_positive');
  }
  if (isReaction && REACTION_NEG_RE.test(rawNames)) {
    tags.push('reaction_negative');
  }

  if (!isWickedWhims && SMILE_NAME_RE.test(rawNames)) {
    tags.push('smile');
  }

  if (
    !isWickedWhims &&
    !WOOHOO_NAME_RE.test(rawNames) &&
    DAILY_LIFE_CATEGORIES.has(category)
  ) {
    tags.push('daily_life');
  }

  if (!isWickedWhims && (SUCCEED_NAME_RE.test(rawNames) || SUCCEED_CAMEL_RE.test(rawNames))) {
    tags.push('succeed');
  }

  if (!isWickedWhims && (FAIL_NAME_RE.test(rawNames) || FAIL_CAMEL_RE.test(rawNames))) {
    tags.push('fail');
  }

  if (PET_CATEGORIES.has(category) || PET_NAME_RE.test(rawNames)) {
    tags.push('pet');
  }

  if (BIRD_CATEGORIES.has(category) || BIRD_NAME_RE.test(rawNames)) {
    tags.push('bird');
  }

  if (
    SHOWER_CATEGORIES.has(category) ||
    locations.some(loc => SHOWER_LOCATIONS.has(loc)) ||
    SHOWER_NAME_RE.test(rawNames)
  ) {
    tags.push('shower');
  }

  if (
    BATHTUB_CATEGORIES.has(category) ||
    locations.some(loc => BATHTUB_LOCATIONS.has(loc)) ||
    BATHTUB_NAME_RE.test(rawNames)
  ) {
    tags.push('bathtub');
  }

  if (
    TOILET_CATEGORIES.has(category) ||
    locations.some(loc => TOILET_LOCATIONS.has(loc)) ||
    TOILET_NAME_RE.test(rawNames)
  ) {
    tags.push('toilet');
  }

  if (
    !isWickedWhims &&
    (BATHROOM_SINK_RE.test(rawNames) || SINK_SHARED_RE.test(rawNames))
  ) {
    tags.push('bathroom_sink');
  }

  if (
    !isWickedWhims &&
    (KITCHEN_SINK_RE.test(rawNames) || SINK_SHARED_RE.test(rawNames))
  ) {
    tags.push('kitchen_sink');
  }

  if (
    !isWickedWhims &&
    (COOKING_CATEGORIES.has(category) || COOKING_NAME_RE.test(rawNames))
  ) {
    tags.push('cooking');
  }

  if (
    !isWickedWhims &&
    (DIY_CATEGORIES.has(category) || DIY_NAME_RE.test(rawNames))
  ) {
    tags.push('diy');
  }

  if (
    !isWickedWhims &&
    (LAPTOP_CATEGORIES.has(category) || LAPTOP_NAME_RE.test(rawNames))
  ) {
    tags.push('laptop');
  }

  if (
    !isWickedWhims &&
    (PHONE_CATEGORIES.has(category) || PHONE_NAME_RE.test(rawNames))
  ) {
    tags.push('phone');
  }

  return tags;
}

export interface Sims4ClipSceneInfo {
  hasPartner: boolean;
  objectCount: number;
}

export function buildSims4ClipTagMap(
  clips: readonly Sims4CatalogClip[],
  getSceneInfo?: (clip: Sims4CatalogClip) => Sims4ClipSceneInfo,
): Map<Sims4CatalogClip, Sims4TagId[]> {
  const map = new Map<Sims4CatalogClip, Sims4TagId[]>();
  for (const clip of clips) {
    const tags = getSims4ClipTags(clip);
    if (getSceneInfo) {
      const { hasPartner, objectCount } = getSceneInfo(clip);
      if (!hasPartner && objectCount === 1) tags.push('sim1_obj1');
      else if (!hasPartner && objectCount >= 2) tags.push('sim1_obj2');
      else if (hasPartner && objectCount === 0) tags.push('sim2');
      else if (hasPartner && objectCount >= 1) tags.push('sim2_obj1');
    }
    map.set(clip, tags);
  }
  return map;
}

export function countSims4Tags(
  clips: readonly Sims4CatalogClip[],
  tagMap: Map<Sims4CatalogClip, Sims4TagId[]>,
  selectedTags: readonly Sims4TagId[],
): Record<Sims4TagId, number> {
  const counts = Object.fromEntries(SIMS4_TAG_ORDER.map((tag) => [tag, 0])) as Record<Sims4TagId, number>;
  for (const clip of clips) {
    const tags = tagMap.get(clip) ?? [];
    if (selectedTags.length > 0 && !selectedTags.every((t) => tags.includes(t))) continue;
    for (const tag of tags) counts[tag]++;
  }
  return counts;
}
