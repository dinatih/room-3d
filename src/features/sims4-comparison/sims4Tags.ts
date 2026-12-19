import type { Sims4CatalogClip } from './sims4Types';

export type Sims4TagId =
  | 'seated'
  | 'discussion'
  | 'hug'
  | 'kiss'
  | 'woohoo'
  | 'lying'
  | 'meal'
  | 'cleaning'
  | 'object'
  | 'dance';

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
  'cleaning',
  'object',
  'dance',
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
    description: 'Manger, boire, assiettes, bols, boissons, cuisine, service',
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
  'drinktumbler',
  'drinktumblershort',
  'drinkstemmed',
  'drinkstemmedlarge',
  'drinkbottle',
  'drinknectarbottle',
  'drinkcuptea',
  'drinkcupteahandle',
  'espressocup',
  'foodhandwhole',
  'juicekeg',
  'givedrink',
  'pizzabox',
  'weddingcake',
  'birthdaycake',
  'eat',
  'cupcakefactory',
  'drinksippycup',
  'dining',
  'eating',
  'buffet',
]);

const MEAL_NAME_RE = /(?:^|[_\s-])(?:eat|eating|meal|drink|drinking|sip|sipping|chew|bite|swallow|feast|snack|breakfast|lunch|dinner|supper|banquet|toast|dine|dining|tasting|taste|pourbottle|givedrink|repas|manger|boire)(?:[_\s-\d]|$)/i;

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

  return tags;
}

export function buildSims4ClipTagMap(clips: readonly Sims4CatalogClip[]): Map<Sims4CatalogClip, Sims4TagId[]> {
  const map = new Map<Sims4CatalogClip, Sims4TagId[]>();
  for (const clip of clips) {
    map.set(clip, getSims4ClipTags(clip));
  }
  return map;
}

export function countSims4Tags(
  clips: readonly Sims4CatalogClip[],
  tagMap: Map<Sims4CatalogClip, Sims4TagId[]>,
  selectedTags: readonly Sims4TagId[],
): Record<Sims4TagId, number> {
  const counts: Record<Sims4TagId, number> = {
    seated: 0,
    discussion: 0,
    hug: 0,
    kiss: 0,
    woohoo: 0,
    lying: 0,
    meal: 0,
    cleaning: 0,
    object: 0,
    dance: 0,
  };
  for (const clip of clips) {
    const tags = tagMap.get(clip) ?? [];
    if (selectedTags.length > 0 && !selectedTags.every((t) => tags.includes(t))) continue;
    for (const tag of tags) counts[tag]++;
  }
  return counts;
}
