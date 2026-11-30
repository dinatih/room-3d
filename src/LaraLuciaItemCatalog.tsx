import { useMemo, useRef, useState } from 'react';
import index from '../public/lara-lucia-styles/items.json';
import {
  LaraLuciaOutfitSpecification, parameterKeys, parameterLabels, parameterValues, type Parameter,
} from './LaraLuciaOutfitSpecification';

type Source = { id: string; title: string; image: string | null; section: string };
type Item = (typeof index)[number];
type Filter = 'type' | 'material' | 'option' | 'section' | Parameter;

const labels: Record<Filter, string> = {
  type: 'Type',
  material: 'Matière',
  option: 'Option',
  section: 'Origine',
  ...parameterLabels,
};

const origins: Record<string, string> = {
  original: 'Créations originales',
  lucia: 'Catalogue Lucia',
  draft: 'Variantes à valider',
};

const emptyFilters: Record<Filter, string> = {
  type: '', material: '', option: '', section: '',
  neckline: '', sleeveLength: '', length: '', fit: '',
};
const generalFilters: Filter[] = ['type', 'material', 'option', 'section'];
const filterKeys = [...generalFilters, ...parameterKeys];
const unspecified = 'Matière non précisée';

export function normalizeStyleSearch(value: string) {
  return value.toLocaleLowerCase('fr').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim();
}

export function StyleItemImage({ crop, sourceWidth, src, alt = '', enlarged = false }: {
  crop: number[];
  sourceWidth: number;
  src: string;
  alt?: string;
  enlarged?: boolean;
}) {
  const [x, y, width, height] = crop;
  return (
    <div className={`style-item-image${enlarged ? ' style-item-image-enlarged' : ''}`}>
      <div className="position-relative overflow-hidden" style={{ aspectRatio: width / height, width: `min(100%, calc(var(--item-image-height) * ${width / height}))` }}>
        <img
          src={src}
          alt={alt}
          loading={enlarged ? 'eager' : 'lazy'}
          decoding="async"
          className="position-absolute"
          style={{ width: `${sourceWidth / width * 100}%`, left: `${-x / width * 100}%`, top: `${-y / height * 100}%` }}
        />
      </div>
    </div>
  );
}

function ItemImage({ item, source, enlarged = false }: { item: Item; source: Source; enlarged?: boolean }) {
  return <StyleItemImage crop={item.crop} sourceWidth={item.size[0]}
    src={`${import.meta.env.BASE_URL}lara-lucia-styles/${source.image}`}
    alt={enlarged ? item.title : ''} enlarged={enlarged} />;
}

export function LaraLuciaItemCatalog({ sources }: { sources: Map<string, Source> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<{ item: Item; source: Source } | null>(null);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const records = useMemo(() => index.map(item => {
    const source = sources.get(item.board);
    if (!source?.image) throw new Error(`Planche introuvable pour ${item.id}`);
    const jeanAliases = item.title === 'Jean patte d’éléphant' ? 'flared jeans bell bottoms' : '';
    const characteristics = parameterKeys.map(key => {
      const value = item.parameters?.[key];
      if (value === undefined) return [];
      const label = parameterValues[key][value];
      if (!label) throw new Error(`Paramètre ${key} inconnu pour ${item.id} : ${value}`);
      return [label];
    });
    const tags: Record<Filter, string[]> = {
      type: [item.type],
      material: [item.material || unspecified],
      option: item.options,
      section: [origins[source.section]],
      ...Object.fromEntries(parameterKeys.map((key, i) => [key, characteristics[i]])) as Record<Parameter, string[]>,
    };
    return {
      item,
      source,
      tags,
      characteristics: characteristics.flat(),
      searchable: normalizeStyleSearch([item.title, source.title, ...Object.values(tags).flat(), jeanAliases].join(' ')),
    };
  }), [sources]);

  const choices = useMemo(() => Object.fromEntries(filterKeys.map(key => [
    key,
    [...new Set(records.flatMap(record => record.tags[key]))].sort((a, b) => a.localeCompare(b, 'fr')),
  ])) as Record<Filter, string[]>, [records]);

  const terms = normalizeStyleSearch(query).split(/\s+/).filter(Boolean);
  const results = records.filter(record =>
    terms.every(term => record.searchable.includes(term)) &&
    filterKeys.every(key => !filters[key] || record.tags[key].includes(filters[key])),
  );

  function setFilter(key: Filter, value: string) {
    setFilters(previous => ({ ...previous, [key]: value }));
  }

  return (
    <section id="articles" className="py-4 border-bottom" aria-labelledby="articles-title">
      <h2 id="articles-title" className="h3">Articles</h2>
      <details className="border rounded p-3 my-3" id="preparation-3d">
        <summary className="fw-semibold">Préparer un vêtement pour la garde-robe 3D</summary>
        <ol className="small mt-3 mb-2 ps-3">
          <li>Ouvrir une fiche, ajuster la coupe et copier la configuration JSON pour la modélisation.</li>
          <li>Adapter le patron à Lara, transférer les poids au squelette partagé et vérifier les poses.</li>
          <li>Vérifier les couches, le masque corporel par triangle et les corrections de forme aux articulations.</li>
          <li>Tester les collisions sur les animations et les tenues superposées avant de valider le modèle.</li>
        </ol>
        <a href="https://chatgpt.com/c/6b0884e4-7c8c-83ed-b8a4-b222209e0985" className="small">Garde-robe dynamique Three.js</a>
      </details>
      <form className="row g-2 align-items-end my-3" role="search" onSubmit={event => event.preventDefault()}>
        <div className="col-12 col-lg-4">
          <label htmlFor="style-query" className="form-label small mb-1">Rechercher un article</label>
          <input id="style-query" type="search" className="form-control" value={query}
            placeholder="Ex. denim sans manches, col V ample" onChange={event => setQuery(event.target.value)} />
        </div>
        {filterKeys.map(key => (
          <div className={generalFilters.includes(key) ? 'col-6 col-sm-3 col-lg-2' : 'col-6 col-md-3'} key={key}>
            <label htmlFor={`style-${key}`} className="form-label small mb-1">{labels[key]}</label>
            <select id={`style-${key}`} className="form-select" value={filters[key]}
              onChange={event => setFilter(key, event.target.value)}>
              <option value="">Tout</option>
              {choices[key].map(choice => <option key={choice}>{choice}</option>)}
            </select>
          </div>
        ))}
      </form>
      <div className="d-flex gap-2 align-items-center mb-3">
        <p className="small mb-0" role="status">{results.length} / {records.length} articles</p>
        {(query || filterKeys.some(key => filters[key])) && (
          <button type="button" className="btn btn-sm btn-outline-secondary"
            onClick={() => { setQuery(''); setFilters(emptyFilters); }}>
            Réinitialiser
          </button>
        )}
      </div>
      {results.length === 0 && <p>Aucun article ne correspond à la recherche.</p>}
      <div className="row row-cols-2 row-cols-sm-3 row-cols-lg-4 row-cols-xl-5 g-3">
        {results.map(({ item, source, tags, characteristics }) => (
          <div className="col" key={item.id} id={item.id}>
            <article className="card h-100 overflow-hidden" aria-labelledby={`${item.id}-title`}>
              <button type="button" className="btn p-0 border-0 rounded-0" aria-label={`Agrandir · ${item.title}`}
                onClick={event => {
                  opener.current = event.currentTarget;
                  setSelected({ item, source });
                  dialog.current?.showModal();
                }}>
                <ItemImage item={item} source={source} />
              </button>
              <div className="card-body p-2 d-flex flex-column gap-2">
                <h3 className="h6 mb-0" id={`${item.id}-title`}>{item.title}</h3>
                <div className="d-flex flex-wrap gap-1">
                  {generalFilters.filter(key => key !== 'section').flatMap(key => tags[key].map(tag => (
                    <button key={`${key}:${tag}`} type="button" className="btn btn-sm btn-outline-secondary py-0"
                      aria-label={`${labels[key]} : ${tag}`} aria-pressed={filters[key] === tag}
                      onClick={() => setFilter(key, filters[key] === tag ? '' : tag)}>{tag}</button>
                  )))}
                </div>
                {characteristics.length > 0 && (
                  <p className="small text-body-secondary mb-0">{characteristics.join(' · ')}</p>
                )}
                <a className="small mt-auto" href={`#${source.id}`}>{source.title}</a>
                {source.section === 'draft' && <span className="small text-muted">À valider</span>}
              </div>
            </article>
          </div>
        ))}
      </div>
      <dialog ref={dialog} className="border rounded shadow p-0 w-100" aria-labelledby="style-item-dialog-title"
        onClose={() => { setSelected(null); opener.current?.focus(); }}>
        {selected && <>
          <div className="d-flex align-items-center justify-content-between gap-3 border-bottom p-3">
            <h3 id="style-item-dialog-title" className="h5 mb-0">{selected.item.title}</h3>
            <button type="button" className="btn btn-sm btn-outline-dark" onClick={() => dialog.current?.close()}>Fermer</button>
          </div>
          <ItemImage item={selected.item} source={selected.source} enlarged />
          <LaraLuciaOutfitSpecification key={selected.item.id} item={selected.item} />
        </>}
      </dialog>
    </section>
  );
}
