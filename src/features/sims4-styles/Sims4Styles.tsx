import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FILTER_LABELS, partFilters, type StyleFacet } from './styleFilters';
import { useSims4Favorites } from '../sims4-comparison/sims4Favorites';
import { Sims4FavoriteButton } from '../sims4-comparison/Sims4FavoriteButton';
import { SavedLooks } from './SavedLooks';
import { StylePreview } from './StylePreview';
import { FaceEditor } from './FaceEditor';
import { withFacePreset } from './facePresets';
import { DEFAULT_FACE_SHAPE, describeFaceShape, type FaceFeature, type FaceRegion, type FaceShape } from './faceShape';
import {
  ACTORS, API, CATEGORIES, SLOT_LABELS, fetchStyle, groupParts, packLabel, partReference, searchText, variantLabel,
  type Actor, type Category, type Frame, type PartGroup, type StyleCatalog, type StylePart,
} from './stylesCatalog';

const PAGE_SIZE = 8;
const FACETS = Object.keys(FILTER_LABELS) as StyleFacet[];
const EDITABLE_BODY_SLOTS = new Set(['top', 'bottom', 'fullBody', 'shoes']);
const actorEntries = Object.entries(ACTORS) as [Actor, typeof ACTORS[Actor]][];
const categoryEntries = Object.entries(CATEGORIES) as [Category, typeof CATEGORIES[Category]][];
const numberFormat = new Intl.NumberFormat('fr-FR');

function Icon({ name }: { name: string }) {
  return <i className={`bi bi-${name}`} aria-hidden="true" />;
}

function partSlotGroup(part: StylePart) {
  return categoryEntries.find(([, group]) => Object.keys(group.slots).includes(part.slot))?.[1];
}

function linkedActor(): Actor {
  const actor = new URLSearchParams(location.search).get('actor');
  return actorEntries.find(([id]) => id === actor)?.[0] ?? 'lucia';
}

function equipPart(part: StylePart, equipped: StylePart[], defaults: string[], byId: Map<string, StylePart>) {
  const remaining = equipped.filter(item => {
    if (item.slot === part.slot) return false;
    if (part.slot === 'fullBody') return item.slot !== 'top' && item.slot !== 'bottom';
    if (part.slot === 'top' || part.slot === 'bottom') return item.slot !== 'fullBody';
    return true;
  }).map(item => item.id);
  if ((part.slot === 'top' || part.slot === 'bottom') && equipped.some(item => item.slot === 'fullBody')) {
    const pairedSlot = part.slot === 'top' ? 'bottom' : 'top';
    remaining.push(defaults.find(id => byId.get(id)?.slot === pairedSlot)!);
  }
  return [...remaining, part.id];
}

function SourceDetails({ part, group, equipped, favorite, onFavorite, onSelect, onCopy }: {
  part: StylePart;
  group: PartGroup;
  equipped: boolean;
  favorite: boolean;
  onFavorite: () => void;
  onSelect: (part: StylePart) => void;
  onCopy: () => void;
}) {
  const variantLabels = group.parts.map(variantLabel);
  return (
    <section className="style-source p-3 p-lg-4" aria-labelledby="style-source-title">
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
        <div>
          <div className="style-caption mb-1">Référence Sims 4</div>
          <h3 id="style-source-title" className="h5 mb-0">{group.title}</h3>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Sims4FavoriteButton active={favorite} onToggle={onFavorite}
            label={part.name} className={`btn btn-sm ${favorite ? 'btn-warning' : 'style-outline'}`} />
          <button type="button" className="btn btn-sm style-outline" onClick={onCopy}>
            <Icon name="clipboard" /> Copier la référence
          </button>
        </div>
      </div>
      {group.parts.length > 1 && <label className="d-flex align-items-center gap-2 mb-3">
        <span className="small fw-semibold">Variante</span>
        <select className="form-select form-select-sm w-auto mw-100 style-variant" value={part.id}
          onChange={event => onSelect(group.parts.find(item => item.id === event.target.value)!)}>
          {group.parts.map((item, index) => {
            const label = variantLabels[index];
            const duplicate = variantLabels.indexOf(label) !== variantLabels.lastIndexOf(label);
            return <option key={item.id} value={item.id}>
              {label}{duplicate ? ` · ${item.id.slice(9)}` : ''}
            </option>;
          })}
        </select>
      </label>}
      <dl className="style-source-values mb-0">
        <dt>Nom CAS exact</dt><dd><code>{part.name}</code></dd>
        <dt>Coupe</dt><dd>{part.male && part.female ? 'Mixte' : part.male ? 'Masculine' : part.female ? 'Féminine' : 'Non précisée'}</dd>
        <dt>Pack</dt><dd>{packLabel(part.pack)}</dd>
        <dt>Archive</dt><dd><code>{part.package}</code></dd>
        <dt>Clé CASP</dt><dd><code>{part.id}</code></dd>
      </dl>
      {equipped
        ? <div className="style-equipped small mt-2"><Icon name="check2" /> Porté par le Sim</div>
        : <button className="btn btn-sm style-accent mt-2" onClick={() => onSelect(part)}>Essayer cette variante</button>}
    </section>
  );
}

function CatalogueCard({ group, frame, activeIds, favorites, focused, onFavorite, onSelect }: {
  group: PartGroup;
  frame: Frame;
  activeIds: ReadonlySet<string>;
  favorites: ReadonlySet<string>;
  onFavorite: (id: string) => void;
  focused?: string;
  onSelect: (part: StylePart) => void;
}) {
  const portraitFrame = (item: StylePart): Frame => item[frame] ? frame : frame === 'male' ? 'female' : 'male';
  const hasPortrait = (item: StylePart) => item.thumbnails.includes(portraitFrame(item));
  const part = group.parts.find(item => item.id === focused)
    ?? group.parts.find(item => activeIds.has(item.id))
    ?? group.parts.find(item => variantLabel(item).toLowerCase() === 'solid red')
    ?? group.parts.find(item => variantLabel(item).toLowerCase() === 'red')
    ?? group.parts.find(item => /\bred\b/i.test(variantLabel(item)))
    ?? group.parts.find(hasPortrait)
    ?? group.parts[0];
  const equipped = group.parts.some(item => activeIds.has(item.id));
  return (
    <div className="position-relative">
      <button className="style-catalogue-card text-start w-100 h-100" type="button"
        aria-label={`${group.title} · ${SLOT_LABELS[part.slot]}`}
        aria-pressed={group.parts.some(item => item.id === focused)}
        onClick={() => onSelect(part)}>
        <div className="style-card-art">
          <Icon name={partSlotGroup(part)?.icon ?? 'grid'} />
          {hasPortrait(part) && <img alt="" title="Vignette du jeu" key={part.id} src={`${API}/thumbnail/${portraitFrame(part)}/${part.id}`} loading="lazy" decoding="async"
            onError={event => { event.currentTarget.hidden = true; }} />}
          {equipped && <span className="style-card-check" title="Porté"><Icon name="check-lg" /></span>}
        </div>
        <div className="style-card-text p-2">
          <div className="style-card-title" title={group.title}>{group.title}</div>
          <div className="style-card-meta">
            {!favorites.has(part.id) && group.parts.some(item => favorites.has(item.id)) && <span className="text-warning-emphasis" aria-label="Autre variante en favori">
              <Icon name="star-fill" />
            </span>}
            <span>{part.pack === 'BASE' ? 'Base' : part.pack}</span>
            {group.parts.length > 1 && <span>{group.parts.length} variantes</span>}
            {!!part.colors.length && <span className="style-colors" aria-label="Couleurs">
              {part.colors.map((color, index) => <span key={index} style={{ backgroundColor: color }} />)}
            </span>}
          </div>
        </div>
      </button>
      <Sims4FavoriteButton active={favorites.has(part.id)} onToggle={() => onFavorite(part.id)}
        label={part.name} className={`btn btn-sm position-absolute top-0 start-0 m-2 ${favorites.has(part.id) ? 'btn-warning' : 'btn-light'}`} />
    </div>
  );
}

export function Sims4Styles() {
  const [actor, setActor] = useState(linkedActor);
  const [catalog, setCatalog] = useState<StyleCatalog>();
  const [catalogError, setCatalogError] = useState('');
  const [retry, setRetry] = useState(0);
  const [looks, setLooks] = useState<Partial<Record<Actor, string[]>>>({});
  const [faces, setFaces] = useState<Partial<Record<Actor, FaceShape>>>({});
  const [category, setCategory] = useState<Category>('hair');
  const [facePanel, setFacePanel] = useState<'traits' | 'makeup'>('traits');
  const [faceRegion, setFaceRegion] = useState<FaceRegion>('face');
  const presetSurfaces = useRef(new Map<number, HTMLCanvasElement>());
  const [query, setQuery] = useState('');
  const [pack, setPack] = useState('');
  const [slot, setSlot] = useState('');
  const { favorites, toggleFavorite } = useSims4Favorites();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [allFrames, setAllFrames] = useState(false);
  const [filters, setFilters] = useState<Partial<Record<StyleFacet, string>>>({});
  const [page, setPage] = useState(0);
  const [focused, setFocused] = useState<string>();
  const [copyStatus, setCopyStatus] = useState('');
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    const request = new AbortController();
    setCatalogError('');
    void fetchStyle(`${API}/catalog.json`, request.signal)
      .then(async response => {
        if (!response.headers.get('content-type')?.includes('application/json')) {
          throw new Error('Démarrez Vite avec npm run dev pour accéder aux archives des Sims 4.');
        }
        const data = await response.json() as StyleCatalog;
        if (request.signal.aborted) return;
        const linkedItem = new URLSearchParams(location.search).get('item');
        if (linkedItem) {
          const currentActor = linkedActor();
          const items = new Map(data.items.map(item => [item.id, item]));
          const part = items.get(linkedItem);
          if (part) {
            const preset = data.presets[currentActor];
            if (!preset) throw new Error(`Préréglage absent du catalogue pour ${currentActor}`);
            setFocused(part.id);
            const partCategory = categoryEntries.find(([, group]) => part.slot in group.slots)?.[0] ?? 'all';
            setCategory(partCategory);
            if (partCategory === 'face') setFacePanel('makeup');
            setAllFrames(!part[ACTORS[currentActor].frame]);
            if (!preset.includes(part.id)) {
              setLooks({ [currentActor]: equipPart(part, preset.map(id => items.get(id)!), preset, items) });
            }
          } else {
            setCopyStatus('La référence du lien est introuvable dans le catalogue.');
          }
        }
        setCatalog(data);
      })
      .catch(reason => {
        if (!request.signal.aborted) setCatalogError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => request.abort();
  }, [retry]);

  const byId = useMemo(() => new Map(catalog?.items.map(item => [item.id, item])), [catalog]);
  const defaults = catalog?.presets[actor];
  const selectedIds = looks[actor] ?? defaults;
  const equipped = selectedIds?.map(id => byId.get(id)!) ?? [];
  const activeIds = new Set(selectedIds);
  const profile = ACTORS[actor];
  const faceShape = faces[actor] ?? DEFAULT_FACE_SHAPE;
  const hasFaceEdits = Object.keys(faceShape).length > 0;
  const editingFace = category === 'face';
  const editingTraits = editingFace && facePanel === 'traits';
  const modelPath = profile.path && !looks[actor]
    ? profile.path
    : selectedIds && `${API}/preview/${[actor, ...[...selectedIds].sort()].join('~')}.glb`;

  const frameParts = useMemo(() => (catalog?.items ?? []).filter(part =>
    allFrames || part[profile.frame]
  ), [allFrames, catalog, profile.frame]);
  const facetsByPart = useMemo(() => new Map(catalog?.items.map(part => [part.id, partFilters(part)])), [catalog]);

  const packs = useMemo(() => [...new Set(frameParts.map(item => item.pack))].sort(), [frameParts]);
  const slots = CATEGORIES[category].slots;
  const categoryParts = useMemo(() => {
    const categorySlots = new Set(Object.keys(slots));
    return frameParts.filter(part => (category === 'all' || categorySlots.has(part.slot)) && (!slot || slot === part.slot));
  }, [category, frameParts, slot, slots]);
  const filterOptions = useMemo(() => FACETS.map(id => ({
    id,
    options: [...new Set(categoryParts.flatMap(part => facetsByPart.get(part.id)![id]))]
      .sort((a, b) => a.localeCompare(b, 'fr')),
  })), [categoryParts, facetsByPart]);
  const groups = useMemo(() => {
    const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
    const words = normalize(deferredQuery).trim().split(/\s+/).filter(Boolean);
    return groupParts(categoryParts.filter(part => {
      const facets = facetsByPart.get(part.id)!;
      if (favoritesOnly && !favorites.has(part.id)) return false;
      if ((pack && pack !== part.pack) || FACETS.some(id => filters[id] && !facets[id].includes(filters[id]!))) return false;
      if (!words.length) return true;
      const text = `${searchText(part)} ${normalize(Object.values(facets).flat().join(' '))}`;
      return words.every(word => text.includes(word));
    }));
  }, [categoryParts, deferredQuery, facetsByPart, favorites, favoritesOnly, filters, pack]);
  const totalVariants = groups.reduce((count, group) => count + group.parts.length, 0);
  const pageCount = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const pageIndex = Math.min(page, pageCount - 1);
  const shown = groups.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
  const detail = focused ? byId.get(focused) : equipped.find(item => item.slot === 'hair');
  const detailGroup = detail && groups.find(group => group.parts.includes(detail));
  const detailFallback = detail && groupParts([detail])[0];

  useEffect(() => {
    if (editingTraits) return;
    function paginate(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      const direction = key === '<' || key === 'k' ? -1 : key === '>' || key === 'l' ? 1
        : event.code === 'IntlBackslash' ? (event.shiftKey ? 1 : -1) : 0;
      if (!direction) return;
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable
        || target.matches('textarea, input:not([type="checkbox"]):not([type="number"])'))) return;
      event.preventDefault();
      setPage(current => Math.max(0, Math.min(pageCount - 1, Math.min(current, pageCount - 1) + direction)));
    }

    window.addEventListener('keydown', paginate, true);
    return () => window.removeEventListener('keydown', paginate, true);
  }, [editingTraits, pageCount]);

  function setSelection(ids: string[]) {
    setLooks(current => ({ ...current, [actor]: ids }));
  }

  function focusItem(id?: string, currentActor = actor) {
    setFocused(id);
    const url = new URL(location.href);
    url.searchParams.set('actor', currentActor);
    if (id) url.searchParams.set('item', id);
    else url.searchParams.delete('item');
    history.replaceState(history.state, '', url);
  }

  function select(part: StylePart) {
    focusItem(part.id);
    setCopyStatus('');
    if (!selectedIds || activeIds.has(part.id)) return;
    setSelection(equipPart(part, equipped, defaults!, byId));
  }

  function changeFace(feature: FaceFeature, value: number) {
    setFaces(current => {
      const shape = { ...current[actor] };
      if (value === 0) delete shape[feature];
      else shape[feature] = value;
      return { ...current, [actor]: shape };
    });
  }

  function resetFace() {
    setFaces(current => ({ ...current, [actor]: undefined }));
  }

  function reset() {
    setLooks(current => ({ ...current, [actor]: undefined }));
    resetFace();
    focusItem();
    setCopyStatus('');
  }

  function applySavedLook(ids: string[], shape: FaceShape) {
    const missing = ids.filter(id => !byId.has(id));
    if (missing.length) {
      throw new Error(`Pièces absentes du catalogue pour ce look (${missing.length}).`);
    }
    const usesDefaults = defaults?.length === ids.length && defaults.every(id => ids.includes(id));
    setLooks(current => ({ ...current, [actor]: usesDefaults ? undefined : ids }));
    setFaces(current => ({ ...current, [actor]: shape }));
    focusItem();
    setCopyStatus('');
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus(label);
    } catch {
      setCopyStatus('Copie impossible dans ce navigateur. Les références restent sélectionnables.');
    }
  }

  return (
    <main className="style-page">
      <div className="container-xl px-3 px-lg-4">
        <header className="style-navigation d-flex flex-wrap justify-content-between align-items-center gap-2 py-3">
          <a href="/" className="style-nav-brand"><Icon name="arrow-left" /> Studio 3D</a>
          <div className="d-flex flex-wrap gap-3">
            <a href="/sims4-celebrities.html" className="style-nav-link">Célébrités <Icon name="arrow-up-right" /></a>
            <a href="/sims4-comparison.html" className="style-nav-link">Comparateur Sims 4 <Icon name="arrow-up-right" /></a>
          </div>
        </header>
        <div className="style-page-title py-3 py-md-4">
          <h1 className="mb-2">Create Sims’ <em>Styles</em></h1>
          <p className="mb-0">Essayez les pièces de votre installation Sims 4 et retrouvez la référence exacte de chaque variante.</p>
        </div>

        <div className={`style-layout pb-5${editingFace ? ' style-editing-face' : ''}`}>
          <div className="style-preview-column">
            <div className="style-actors p-3">
              <h2 className="style-caption mb-2">Personnage</h2>
              <div className="style-actor-buttons d-grid gap-2" role="group" aria-label="Personnage">
                {actorEntries.map(([id, character]) => (
                  <button type="button" key={id} className="btn btn-sm style-actor"
                    disabled={!character.path && !catalog}
                    aria-pressed={actor === id} onClick={() => {
                      setActor(id);
                      focusItem(undefined, id);
                      setPack('');
                      setPage(0);
                      setCopyStatus('');
                    }}>
                    {character.name}
                  </button>
                ))}
              </div>
            </div>

            {modelPath && <StylePreview name={profile.name} path={modelPath} scale={profile.scale}
              faceEditing={editingFace} faceShape={faceShape}
              presetRegion={editingTraits ? faceRegion : undefined} presetSurfaces={presetSurfaces} />}

            <section className="style-look p-3" aria-labelledby="style-look-title">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                <h2 id="style-look-title" className="h6 mb-0">Look en cours</h2>
                <div className="d-flex flex-wrap gap-2">
                  <button type="button" className="btn btn-sm style-outline"
                    disabled={!looks[actor] && !hasFaceEdits} onClick={reset}>Réinitialiser</button>
                  <button type="button" className="btn btn-sm style-accent" disabled={!equipped.length}
                    onClick={() => {
                      const traits = describeFaceShape(faceShape);
                      const sections = [`${profile.name} — Les Sims 4`, ...equipped.map(partReference)];
                      if (traits.length) sections.push(['Traits du visage', ...traits].join('\n'));
                      void copy(sections.join('\n\n'), 'Look copié.');
                    }}>
                    <Icon name="clipboard" /> Copier le look
                  </button>
                </div>
              </div>
              {!!equipped.length && <ul className="style-look-list list-unstyled mb-0 mt-3">
                {equipped.map(item => (
                  <li key={item.id} className="d-flex align-items-center gap-2">
                    <button type="button" className="style-look-part text-start p-0" title={item.name} onClick={() => {
                      if (editingTraits || item.slot in CATEGORIES.face.slots) {
                        const itemCategory = categoryEntries.find(([, group]) => item.slot in group.slots)?.[0] ?? 'all';
                        setCategory(itemCategory);
                        if (itemCategory === 'face') setFacePanel('makeup');
                        setSlot(item.slot);
                        setFilters({});
                        setPage(0);
                      }
                      focusItem(item.id);
                    }}>
                      <span className="style-look-slot">{SLOT_LABELS[item.slot]}</span>
                      <span className="font-monospace">{item.name}</span>
                    </button>
                    {(!EDITABLE_BODY_SLOTS.has(item.slot) || item.slot === 'fullBody') && (
                      <button type="button" className="btn btn-sm style-remove ms-auto"
                        aria-label={`Retirer ${SLOT_LABELS[item.slot]}`}
                        onClick={() => {
                          const remaining = selectedIds!.filter(id => id !== item.id);
                          if (item.slot === 'fullBody') {
                            remaining.push(...defaults!.filter(id => ['top', 'bottom'].includes(byId.get(id)!.slot)));
                          }
                          setSelection(remaining);
                          if (focused === item.id) focusItem();
                          setCopyStatus('');
                        }}>
                        <Icon name="x-lg" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>}
              <SavedLooks key={actor} actor={actor} partIds={selectedIds} faceShape={faceShape} onApply={applySavedLook} />
            </section>
          </div>

          <section className="style-catalogue" aria-labelledby="style-catalogue-title">
            <div className="p-3 p-lg-4">
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <h2 id="style-catalogue-title" className="h5 mb-0">Catalogue CAS</h2>
                {!editingTraits && catalog && <span className="style-result-count small" role="status">
                  {numberFormat.format(groups.length)} {groups.length === 1 ? 'modèle' : 'modèles'} ·{' '}
                  {numberFormat.format(totalVariants)} {totalVariants === 1 ? 'variante' : 'variantes'}
                </span>}
              </div>
              <div className="style-category-buttons d-flex flex-wrap gap-2 mb-3" role="group" aria-label="Catégorie">
                {categoryEntries.map(([id, group]) => (
                  <button key={id} type="button" className="btn btn-sm style-category"
                    aria-pressed={category === id}
                    onClick={() => { setCategory(id); setSlot(''); setFilters({}); setPage(0); }}>
                    <Icon name={group.icon} /> {group.label}
                  </button>
                ))}
              </div>

              {editingFace && <div className="d-flex flex-wrap gap-2 border-bottom pb-3 mb-3"
                role="group" aria-label="Édition du visage">
                <button type="button" className="btn btn-sm style-category" aria-pressed={editingTraits}
                  onClick={() => setFacePanel('traits')}>Traits du visage</button>
                <button type="button" className="btn btn-sm style-category" aria-pressed={!editingTraits}
                  onClick={() => setFacePanel('makeup')}>Maquillage et détails</button>
              </div>}
              {editingTraits && <FaceEditor region={faceRegion} onRegionChange={setFaceRegion} shape={faceShape}
                modelPath={modelPath} surfaces={presetSurfaces} onChange={changeFace} onReset={resetFace}
                onPreset={preset => setFaces(current => ({
                  ...current, [actor]: withFacePreset(current[actor] ?? DEFAULT_FACE_SHAPE, faceRegion, preset),
                }))} />}
              {!editingTraits && <>
              <div className="style-filter-row mb-2">
                <label className="input-group input-group-sm">
                  <span className="input-group-text"><Icon name="search" /></span>
                  <input className="form-control" type="search" value={query} aria-label="Rechercher une pièce CAS"
                    placeholder="Nom, variante ou clé CASP"
                    onChange={event => { setQuery(event.target.value); setPage(0); }} />
                </label>
                <select className="form-select form-select-sm" aria-label="Pack" value={pack}
                  onChange={event => { setPack(event.target.value); setPage(0); }}>
                  <option value="">Tous les packs</option>
                  {packs.map(id => <option value={id} key={id}>{packLabel(id)}</option>)}
                </select>
                {Object.keys(slots).length > 1 && <select className="form-select form-select-sm" aria-label="Emplacement"
                  value={slot} onChange={event => { setSlot(event.target.value); setFilters({}); setPage(0); }}>
                  <option value="">Tous les types</option>
                  {Object.entries(slots).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
                </select>}
              </div>
              {filterOptions.some(({ id, options }) => options.length || filters[id]) && (
                <div className="d-flex flex-wrap gap-2 mb-2">
                  {filterOptions.filter(({ id, options }) => options.length || filters[id]).map(({ id, options }) => (
                    <select key={id} className="form-select form-select-sm w-auto mw-100" aria-label={FILTER_LABELS[id].label}
                      value={filters[id] ?? ''} onChange={event => {
                        setFilters({ ...filters, [id]: event.target.value });
                        setPage(0);
                      }}>
                      <option value="">{FILTER_LABELS[id].any}</option>
                      {filters[id] && !options.includes(filters[id]!) && <option>{filters[id]}</option>}
                      {options.map(option => <option key={option}>{option}</option>)}
                    </select>
                  ))}
                </div>
              )}
              <div className="d-flex flex-wrap gap-2 gap-md-3 mb-3">
                <label className="form-check small mb-0">
                  <input className="form-check-input" type="checkbox" checked={allFrames}
                    title="Les pièces d’une autre coupe peuvent se superposer au corps du Sim."
                    onChange={event => { setAllFrames(event.target.checked); setPack(''); setPage(0); }} />
                  <span className="form-check-label">Toutes les coupes</span>
                </label>
                <label className="form-check small mb-0">
                  <input className="form-check-input" type="checkbox" checked={favoritesOnly}
                    onChange={event => { setFavoritesOnly(event.target.checked); setPage(0); }} />
                  <span className="form-check-label">Favoris uniquement</span>
                </label>
              </div>

              {catalogError ? (
                <div className="style-empty" role="alert">
                  <p className="mb-2">Catalogue indisponible · {catalogError}</p>
                  <button type="button" className="btn btn-sm style-outline" onClick={() => setRetry(value => value + 1)}>Réessayer</button>
                </div>
              ) : !catalog ? (
                <div className="style-empty" role="status">
                  <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" /> Lecture des archives Sims 4…
                </div>
              ) : shown.length ? (
                <>
                  <div className="style-card-grid">
                    {shown.map(group => <CatalogueCard key={group.parts[0].id} group={group}
                      frame={profile.frame} activeIds={activeIds} favorites={favorites} focused={focused} onFavorite={toggleFavorite} onSelect={select} />)}
                  </div>
                  {pageCount > 1 && <nav className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3" aria-label="Pages du catalogue">
                    <button type="button" className="btn btn-sm style-outline" title="Page précédente (K ou <)"
                      aria-keyshortcuts="K"
                      disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>
                      <Icon name="chevron-left" /> Précédent
                    </button>
                    <form className="d-flex align-items-center gap-2" onSubmit={event => {
                      event.preventDefault();
                      const targetPage = Number(new FormData(event.currentTarget).get('page'));
                      setPage(targetPage - 1);
                    }}>
                      <label className="small" htmlFor="style-page-number">Page</label>
                      <input key={`${pageIndex}/${pageCount}`} id="style-page-number" name="page"
                        type="number" inputMode="numeric" min={1} max={pageCount} required
                        defaultValue={pageIndex + 1} className="form-control form-control-sm w-auto"
                        aria-describedby="style-page-total" />
                      <span id="style-page-total" className="small text-nowrap">/ {pageCount}</span>
                      <button type="submit" className="btn btn-sm style-outline">Aller</button>
                    </form>
                    <button type="button" className="btn btn-sm style-outline" title="Page suivante (L ou >)"
                      aria-keyshortcuts="L"
                      disabled={pageIndex === pageCount - 1} onClick={() => setPage(pageIndex + 1)}>
                      Suivant <Icon name="chevron-right" />
                    </button>
                  </nav>}
                </>
              ) : <p className="style-empty mb-0" role="status">Aucune pièce avec ces filtres.</p>}
              </>}
            </div>

            {!editingTraits && detail && detailFallback && <SourceDetails part={detail} group={detailGroup ?? detailFallback} equipped={activeIds.has(detail.id)}
              favorite={favorites.has(detail.id)} onFavorite={() => toggleFavorite(detail.id)}
              onSelect={select} onCopy={() => void copy(partReference(detail), 'Référence copiée.')} />}
            <div className={copyStatus ? 'style-copy-status px-3 py-2' : 'visually-hidden'} role="status">
              {copyStatus}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
