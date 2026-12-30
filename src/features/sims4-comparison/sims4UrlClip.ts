import {
  sims4CatalogClipKey,
  type Sims4CatalogClip,
  type Sims4ClipMeta,
} from './sims4Types';
import { isSims4TagId, type Sims4TagId } from './sims4Tags';

export type ResolvedClipParam =
  | { kind: 'catalog'; clip: Sims4CatalogClip }
  | { kind: 'preset'; clip: Sims4ClipMeta };

/** Extract the requested animation key or clip name from URL search params. */
export function parseClipParam(search: string): string | null {
  const raw = new URLSearchParams(search).get('clip')?.trim();
  return raw ? raw : null;
}

export type ObjectsDisplayMode = 'sims4' | 'studio';

export const DEFAULT_PARTNER_CHOICE = 'cha';

/** Extract catalog filter params (`source`, `category`, `tags`, `search`, `objects`, and `partner`) from URL search params. */
export function parseCatalogFilterParams(search: string): {
  source: string;
  category: string;
  tags: Sims4TagId[];
  search: string;
  objectsMode: ObjectsDisplayMode;
  partner: string | null;
} {
  const params = new URLSearchParams(search);
  const rawTags = params.get('tags')?.split(',') ?? [];
  const tags: Sims4TagId[] = [];
  for (const raw of rawTags) {
    const id = raw.trim();
    if (isSims4TagId(id) && !tags.includes(id)) tags.push(id);
  }
  return {
    source: params.get('source')?.trim() || 'all',
    category: params.get('category')?.trim() || 'all',
    tags,
    search: params.get('search')?.trim() || '',
    objectsMode: params.get('objects')?.trim().toLowerCase() === 'studio' ? 'studio' : 'sims4',
    partner: params.get('partner')?.trim() || null,
  };
}

/** Build a relative URL with `clip`, `source`, `category`, `tags`, `search`, `objects`, and `partner` query params updated while keeping all other params. */
export function buildClipUrl(
  href: string,
  clipKey: string | null,
  filters?: { source?: string; category?: string; tags?: readonly Sims4TagId[]; search?: string; objectsMode?: ObjectsDisplayMode; partner?: string }
): string {
  const url = new URL(href);
  if (clipKey && clipKey.trim()) {
    url.searchParams.set('clip', clipKey.trim());
  } else {
    url.searchParams.delete('clip');
  }
  if (filters) {
    if (filters.source && filters.source !== 'all') {
      url.searchParams.set('source', filters.source);
    } else {
      url.searchParams.delete('source');
    }
    if (filters.category && filters.category !== 'all') {
      url.searchParams.set('category', filters.category);
    } else {
      url.searchParams.delete('category');
    }
    if (filters.tags) {
      if (filters.tags.length > 0) {
        url.searchParams.set('tags', filters.tags.join(','));
      } else {
        url.searchParams.delete('tags');
      }
    }
    if (filters.search !== undefined) {
      const trimmedSearch = filters.search.trim();
      if (trimmedSearch) {
        url.searchParams.set('search', trimmedSearch);
      } else {
        url.searchParams.delete('search');
      }
    }
    if (filters.objectsMode === 'studio') {
      url.searchParams.set('objects', 'studio');
    } else if (filters.objectsMode === 'sims4') {
      url.searchParams.delete('objects');
    }
    if (filters.partner !== undefined) {
      if (filters.partner && filters.partner !== DEFAULT_PARTNER_CHOICE) {
        url.searchParams.set('partner', filters.partner);
      } else {
        url.searchParams.delete('partner');
      }
    }
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function findCatalogClip(clips: readonly Sims4CatalogClip[], query: string): Sims4CatalogClip | undefined {
  const exactKey = clips.find((clip) => sims4CatalogClipKey(clip) === query);
  if (exactKey) return exactKey;
  const exactName = clips.find((clip) => clip.name === query);
  if (exactName) return exactName;

  const lower = query.toLowerCase();
  return clips.find(
    (clip) => sims4CatalogClipKey(clip).toLowerCase() === lower || clip.name.toLowerCase() === lower
  );
}

/** Resolve a URL `clip` parameter against loaded EA catalog, imported WW loops, and preset clips. */
export function resolveClipParam(
  query: string,
  sources: {
    catalogClips: readonly Sims4CatalogClip[];
    importedClips: readonly Sims4CatalogClip[];
    presetClips: readonly Sims4ClipMeta[];
  }
): ResolvedClipParam | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();

  const catalogMatch = findCatalogClip(sources.catalogClips, trimmed)
    ?? findCatalogClip(sources.importedClips, trimmed)
    ?? sources.importedClips.find(
      clip => clip.actorClipNames?.some(name => name.toLowerCase() === lower)
    );
  if (catalogMatch) return { kind: 'catalog', clip: catalogMatch };

  const presetMatch =
    sources.presetClips.find(
      (clip) => clip.name === trimmed || clip.sourceClip === trimmed || clip.id === trimmed
    ) ??
    sources.presetClips.find(
      (clip) =>
        clip.name.toLowerCase() === lower ||
        clip.sourceClip.toLowerCase() === lower ||
        clip.id.toLowerCase() === lower
    );
  if (presetMatch) return { kind: 'preset', clip: presetMatch };

  return null;
}
