import { useRef, useState } from 'react';
import { normalizeStyleSearch, StyleItemImage } from './LaraLuciaItemCatalog';
import index from './lara-lucia-hair-index.json';
import { ScarletComparison, ScarletToggle } from './HairScarletComparison';

type Hair = (typeof index)[number];

const fields = {
  family: 'Type de coupe',
  length: 'Longueur',
  texture: 'Texture',
  attachment: 'Attache',
  origin: 'Origine',
} as const;
type Filter = keyof typeof fields;

const filterKeys = Object.keys(fields) as Filter[];
const emptyFilters: Record<Filter, string> = {
  family: '', length: '', texture: '', attachment: '', origin: '',
};
const origins: Record<string, string> = { room: 'Perruques Room 3D', lucia: 'Créations Lucia' };
const aliases: Record<string, string> = {
  'Côté rasé': 'side cut side shave shaved temple',
  'Côtés rasés': 'side cut shaved sides',
  'Rasage complet': 'buzz cut cheveux rasés',
  'Tresses plaquées': 'cornrows nattes collées',
  'Tresses hollandaises': 'dutch braids',
  'Couettes': 'pigtails twin ponytails',
  'Demi-attache': 'half up',
  'Queue-de-cheval': 'ponytail queue de cheval',
  'Carré': 'bob',
  'Frange': 'bangs fringe',
  'Raie au milieu': 'raie centrale center middle part',
  'Raie sur le côté': 'raie latérale side part',
  'Bandeau large': 'headband',
  'Bandeau noué': 'tied headband',
  'Motif cœurs': 'hearts',
  'Créations Lucia': 'gta lucia',
};

const records = index.map(item => {
  const reference = item.origin === 'lucia' ? `Lucia ${item.number}` : `Perruque #${item.number}`;
  const tags = { ...item, origin: origins[item.origin] };
  const words = filterKeys.map(key => tags[key]).concat(item.details);
  return {
    item, reference, tags,
    searchable: normalizeStyleSearch([
      item.title, item.english, reference, ...words, ...words.map(word => aliases[word]),
    ].join(' ')),
  };
});

function sortedUnique(values: string[]) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'fr'));
}

const choices = Object.fromEntries(filterKeys.map(key => [
  key, sortedUnique(records.map(record => record.tags[key])),
])) as Record<Filter, string[]>;
const detailChoices = sortedUnique(index.flatMap(item => item.details));
const imageUrl = (item: Hair) => `${import.meta.env.BASE_URL}lara-lucia-coiffure/boards/${item.board}.png`;
const captureUrl = (captureImage: string) => `${import.meta.env.BASE_URL}lara-lucia-coiffure/${captureImage}`;
const LUCIA_VIDEO_BASE = 'https://www.youtube.com/watch?v=wNQzecBeJ-w';
const videoUrl = (seconds: number) => `${LUCIA_VIDEO_BASE}&t=${seconds}s`;
const formatVideoTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
};

const scarletUrl = (item: Hair) => `${import.meta.env.BASE_URL}lara-lucia-coiffure/scarlet/${item.board}.webp`;

function HairImage({ item, compareScarlet, enlarged = false }: {
  item: Hair;
  compareScarlet: boolean;
  enlarged?: boolean;
}) {
  if (compareScarlet) {
    return <ScarletComparison
      original={<StyleItemImage crop={item.thumbnail} sourceWidth={item.width} src={imageUrl(item)}
        alt={enlarged ? `${item.title} · Original` : ''} enlarged={enlarged} />}
      scarlet={<StyleItemImage crop={item.thumbnail} sourceWidth={item.width} src={scarletUrl(item)}
        alt={enlarged ? `${item.title} · Rouge écarlate` : ''} enlarged={enlarged} />} />;
  }
  const alt = item.origin === 'lucia' ? `${item.title} · Capture, création et perruque` : item.title;
  return <StyleItemImage crop={enlarged ? item.crop : item.thumbnail} sourceWidth={item.width} src={imageUrl(item)}
    alt={enlarged ? alt : ''} enlarged={enlarged} />;
}

export function LaraLuciaHairCatalog({ compareScarlet, setCompareScarlet }: {
  compareScarlet: boolean;
  setCompareScarlet: (enabled: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<Hair | null>(null);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [details, setDetails] = useState<string[]>([]);

  const terms = normalizeStyleSearch(query).split(/\s+/).filter(Boolean);
  const results = records.filter(({ item, searchable, tags }) =>
    terms.every(term => /^\d+$/.test(term)
      ? Number(term) === Number(item.number)
      : searchable.includes(term)) &&
    filterKeys.every(key => !filters[key] || tags[key] === filters[key]) &&
    details.every(detail => tags.details.includes(detail)),
  );
  const isFiltered = query || filterKeys.some(key => filters[key]) || details.length > 0;

  function toggleDetail(detail: string) {
    setDetails(previous => previous.includes(detail)
      ? previous.filter(value => value !== detail)
      : [...previous, detail]);
  }

  function openItemDialog(item: Hair, button: HTMLButtonElement) {
    opener.current = button;
    setSelected(item);
    dialog.current?.showModal();
  }

  return (
    <section id="recherche-coiffures" className="py-4 border-bottom" aria-labelledby="recherche-coiffures-title">
      <h2 id="recherche-coiffures-title" className="h3">Rechercher une coiffure</h2>
      <form className="row g-2 align-items-end my-3" role="search" onSubmit={event => event.preventDefault()}>
        <div className="col-12 col-md-4">
          <label htmlFor="hair-query" className="form-label small mb-1">Nom, numéro ou caractéristique</label>
          <input id="hair-query" type="search" className="form-control" placeholder="Ex. tresses plaquées, side cut"
            value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        {filterKeys.map(key => (
          <div className="col-6 col-md-4 col-lg" key={key}>
            <label htmlFor={`hair-${key}`} className="form-label small mb-1">{fields[key]}</label>
            <select id={`hair-${key}`} className="form-select" value={filters[key]}
              onChange={event => setFilters({ ...filters, [key]: event.target.value })}>
              <option value="">Tout</option>
              {choices[key].map(choice => <option key={choice}>{choice}</option>)}
            </select>
          </div>
        ))}
        <div className="col-6 col-md-4 col-lg-2">
          <label htmlFor="hair-details" className="form-label small mb-1">Ajouter un détail</label>
          <select id="hair-details" className="form-select" value=""
            onChange={event => toggleDetail(event.target.value)}>
            <option value="" disabled>Choisir</option>
            {detailChoices.filter(detail => !details.includes(detail)).map(detail => <option key={detail}>{detail}</option>)}
          </select>
        </div>
        {details.length > 0 && (
          <div className="col-12 d-flex flex-wrap gap-1" role="group" aria-label="Détails sélectionnés">
            {details.map(detail => (
              <button key={detail} type="button" className="btn btn-sm btn-dark"
                aria-label={`Retirer le filtre ${detail}`} onClick={() => toggleDetail(detail)}>{detail} ×</button>
            ))}
          </div>
        )}
      </form>
      <div className="d-flex flex-wrap gap-3 align-items-center mb-3">
        <ScarletToggle checked={compareScarlet} onChange={setCompareScarlet} />
        <p className="small mb-0" role="status">{results.length} / {records.length} coiffures</p>
        {isFiltered && (
          <button type="button" className="btn btn-sm btn-outline-secondary"
            onClick={() => { setQuery(''); setFilters(emptyFilters); setDetails([]); }}>Réinitialiser</button>
        )}
      </div>
      {results.length === 0 && <p>Aucune coiffure ne correspond à la recherche.</p>}
      <div className={`row g-3 ${compareScarlet ? 'row-cols-1 row-cols-sm-2 row-cols-lg-3' : 'row-cols-2 row-cols-sm-3 row-cols-lg-4 row-cols-xl-5'}`}>
        {results.map(({ item, reference, tags }) => (
          <div className="col" key={item.id}>
            <article className="card h-100 overflow-hidden" aria-labelledby={`${item.id}-title`}>
              <button type="button" className="btn p-0 border-0 rounded-0" aria-label={`Agrandir · ${item.title} · ${reference}`}
                onClick={event => openItemDialog(item, event.currentTarget)}>
                <HairImage item={item} compareScarlet={compareScarlet} />
              </button>
              <div className="card-body p-2 d-flex flex-column gap-1">
                <h3 id={`${item.id}-title`} className="h6 mb-0">{item.title}</h3>
                <p className="small mb-1 text-body-secondary" lang="en">{item.english}</p>
                <div className="d-flex flex-wrap gap-1 mb-1">
                  {filterKeys.filter(key => key !== 'origin').map(key => (
                    <button key={key} type="button" className="btn btn-sm btn-outline-secondary py-0"
                      aria-label={`${fields[key]} : ${tags[key]}`} aria-pressed={filters[key] === tags[key]}
                      onClick={() => setFilters({ ...filters, [key]: filters[key] === tags[key] ? '' : tags[key] })}>
                      {tags[key]}
                    </button>
                  ))}
                  {item.details.map(detail => (
                    <button key={detail} type="button" className="btn btn-sm btn-outline-secondary py-0"
                      aria-pressed={details.includes(detail)} onClick={() => toggleDetail(detail)}>{detail}</button>
                  ))}
                </div>
                {item.origin === 'lucia' && item.captureImage ? (
                  <div className="mt-auto">
                    <button
                      type="button"
                      className="btn p-0 border-0 rounded-0 w-100 text-start"
                      aria-label={`Agrandir la capture vidéo · ${item.title} · ${reference}`}
                      onClick={event => openItemDialog(item, event.currentTarget)}
                    >
                      <div className="lucia-capture-thumb rounded overflow-hidden d-flex align-items-center justify-content-center p-1">
                        <img
                          src={captureUrl(item.captureImage)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="mh-100 mw-100 w-auto h-auto d-block rounded"
                        />
                      </div>
                    </button>
                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-1">
                      <span className="small text-body-secondary">{reference} · Capture vidéo</span>
                      {typeof item.videoTime === 'number' && (
                        <a
                          className="small fw-medium link-danger link-underline-opacity-25 link-underline-opacity-100-hover"
                          href={videoUrl(item.videoTime)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Vidéo · {formatVideoTime(item.videoTime)}
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <a className="small mt-auto" href={`#${item.board}`}>{reference} · Voir la planche</a>
                )}
              </div>
            </article>
          </div>
        ))}
      </div>
      <dialog ref={dialog} className="border rounded shadow p-0 w-100" aria-labelledby="hair-dialog-title"
        onClose={() => { setSelected(null); opener.current?.focus(); }}>
        {selected && <>
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 border-bottom p-3">
            <div>
              <h3 id="hair-dialog-title" className="h5 mb-0">{selected.title}</h3>
              <p className="small text-body-secondary mb-0" lang="en">{selected.english}</p>
            </div>
            <div className="d-flex flex-wrap align-items-center gap-3">
              {selected.origin === 'lucia' && typeof selected.videoTime === 'number' && (
                <a
                  className="btn btn-sm btn-outline-danger"
                  href={videoUrl(selected.videoTime)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Vidéo YouTube · {formatVideoTime(selected.videoTime)}
                </a>
              )}
              <ScarletToggle checked={compareScarlet} onChange={setCompareScarlet} />
              <button type="button" className="btn btn-sm btn-outline-dark" onClick={() => dialog.current?.close()}>Fermer</button>
            </div>
          </div>
          <HairImage item={selected} compareScarlet={compareScarlet} enlarged />
        </>}
      </dialog>
    </section>
  );
}
