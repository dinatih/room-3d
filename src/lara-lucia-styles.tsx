import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import './lara-lucia-styles.css';
import { LaraLuciaHairCatalog } from './LaraLuciaHairCatalog';
import { LaraLuciaItemCatalog } from './LaraLuciaItemCatalog';
import { ScarletComparison, ScarletToggle } from './HairScarletComparison';
import manifest from '../public/lara-lucia-styles/manifest.json';

type Board = { id: string; title: string; image: string | null; crop?: { x: number; y: number; width: number; height: number } };
type Group = { section: string; category: string; boards: Board[] };
const root = document.getElementById('root')!;
const hairGallery = root.dataset.gallery === 'coiffures';
const outfitsUrl = `${import.meta.env.BASE_URL}lara-lucia-styles/`;
const hairUrl = `${import.meta.env.BASE_URL}lara-lucia-coiffure/`;
const galleryTitle = hairGallery ? 'Lara–Lucia Coiffures' : 'Lara–Lucia Styles';
const groups: Group[] = hairGallery ? [{
  section: 'coiffures',
  category: '63 coupes de Room 3D',
  boards: ['01', '02', '03', '04', '05', '06', '07'].map(number => ({
    id: `coiffures-${number}`,
    title: `Planche ${number}`,
    image: `boards/coiffures-${number}.png`,
  })),
}, {
  section: 'inspirations-lucia',
  category: '68 coiffures du catalogue Lucia',
  boards: [
    ['01', '10'], ['11', '20'], ['21', '30'], ['31', '40'],
    ['41', '50'], ['51', '60'], ['61', '68'],
  ].map(([first, last]) => ({
    id: `lucia-coiffures-${first}`,
    title: `Lucia ${first}–${last} · Capture, création et perruque`,
    image: `boards/lucia-coiffures-${first}.png`,
  })),
}] : manifest;
const sources = new Map(groups.flatMap(group =>
  group.boards.map(board => [board.id, { ...board, section: group.section }] as const),
));
const sections = hairGallery ? [
  { id: 'coiffures', title: 'BASIQUES · Coiffures 3D' },
  { id: 'inspirations-lucia', title: 'Inspirations Lucia' },
] : [
  { id: 'original', title: 'BASIQUES · Créations originales' },
  { id: 'lucia', title: 'Coupes inspirées du catalogue GTA 6 · Lucia' },
  { id: 'draft', title: 'Variantes à valider' },
];
const imageUrl = (board: Board) => `${hairGallery ? hairUrl : outfitsUrl}${board.image}`;

function BoardImage({ board, enlarged = false }: { board: Board; enlarged?: boolean }) {
  const alt = enlarged ? board.title : '';
  if (board.crop) {
    // The recovered portrait references are 1024 × 1536 pixels.
    const { x, y, width, height } = board.crop;
    return (
      <div className="position-relative overflow-hidden" style={{ aspectRatio: width / height }}>
        <img src={imageUrl(board)} alt={alt} loading={enlarged ? 'eager' : 'lazy'} className="position-absolute"
          style={{ width: `${1024 / width * 100}%`, left: `${-x / width * 100}%`, top: `${-y / height * 100}%` }} />
      </div>
    );
  }
  return (
    <div className="position-relative denim-label-container">
      <img src={imageUrl(board)} alt={alt} loading={enlarged ? 'eager' : 'lazy'} className="img-fluid w-100 d-block" />
      {board.id === 'basiques-denim' && (
        <span className="denim-flare-label">
          <strong>Jean patte d’éléphant</strong>
          <em lang="en">Flared jeans</em>
        </span>
      )}
    </div>
  );
}

const scarletBoardUrl = (board: Board) => `${hairUrl}scarlet/${board.id}.webp`;

function HairBoardComparison({ board, enlarged = false }: { board: Board; enlarged?: boolean }) {
  return <ScarletComparison original={<BoardImage board={board} enlarged={enlarged} />}
    scarlet={<img src={scarletBoardUrl(board)} alt={enlarged ? `${board.title} · Rouge écarlate` : ''}
      loading={enlarged ? 'eager' : 'lazy'} decoding="async" className="img-fluid w-100 d-block" />} />;
}

function Gallery() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Board | null>(null);
  const [compareScarlet, setCompareScarlet] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  function open(board: Board, button: HTMLButtonElement) {
    opener.current = button;
    setSelected(board);
    dialog.current?.showModal();
  }

  return (
    <main className="container py-4 py-md-5">
      <header className="pb-4 border-bottom">
        <a href="../" className="small">Room 3D</a>
        <h1 className="display-5 fw-semibold mt-2 mb-3">{galleryTitle}</h1>
        <nav className="d-flex flex-wrap gap-2" aria-label="Sections de la galerie">
          <a href={hairGallery ? '#recherche-coiffures' : '#articles'} className="btn btn-sm btn-dark">
            {hairGallery ? 'Rechercher une coiffure' : 'Articles et recherche'}
          </a>
          {sections.map(section => (
            <a key={section.id} href={`#${section.id}`} className="btn btn-sm btn-outline-dark">{section.title}</a>
          ))}
        </nav>
        <nav className="d-flex flex-wrap gap-2 mt-2" aria-label="Catalogues Lara et Lucia">
          <a className="btn btn-sm btn-outline-dark" href="../lucia-styles/">Lucia · Coiffures et maquillage</a>
          <a className="btn btn-sm btn-outline-dark" href="../lucia-clothes/">Lucia · Vêtements et accessoires</a>
          <a className={`btn btn-sm ${hairGallery ? 'btn-outline-dark' : 'btn-dark'}`}
            href={outfitsUrl} aria-current={hairGallery ? undefined : 'page'}>Lara–Lucia Styles</a>
          <a className={`btn btn-sm ${hairGallery ? 'btn-dark' : 'btn-outline-dark'}`}
            href={hairUrl} aria-current={hairGallery ? 'page' : undefined}>Lara–Lucia Coiffures</a>
          <a className="btn btn-sm btn-outline-dark" href={hairGallery ? '../hair-pipeline/' : '../wardrobe-manager/'}>
            {hairGallery ? 'Pipeline de coiffures' : 'Documentation Wardrobe Manager'}
          </a>
        </nav>
      </header>

      {hairGallery
        ? <LaraLuciaHairCatalog compareScarlet={compareScarlet} setCompareScarlet={setCompareScarlet} />
        : <LaraLuciaItemCatalog sources={sources} />}

      {sections.map(section => (
        <section key={section.id} id={section.id} className="pt-4" aria-labelledby={`${section.id}-title`}>
          <h2 id={`${section.id}-title`} className="h3">{section.title}</h2>
          {section.id === 'lucia' && <a href="../lucia-clothes/">Consulter le catalogue Lucia</a>}
          {section.id === 'inspirations-lucia' && (
            <p className="mb-2">
              Chaque coupe associe la capture de Lucia à gauche, une nouvelle interprétation
              illustrée par IA sur Lara au centre et la perruque Room 3D la plus proche à droite,
              quand elle existe.{' '}
              <a href="https://howtovideogame.com/gta-6-lucia-hairstyles/">Voir le guide source</a>.
            </p>
          )}
          {groups.filter(group => group.section === section.id).map(group => (
            <div key={group.category} className="mt-4">
              <h3 className="h5">{group.category}</h3>
              <div className={`row row-cols-1 g-3 ${compareScarlet ? 'row-cols-lg-2' : 'row-cols-sm-2 row-cols-lg-3'}`}>
                {group.boards.map(board => (
                  <div key={board.id} id={board.id} className="col">
                    <article className="card h-100 overflow-hidden">
                      {board.image ? (
                        <button type="button" className="btn rounded-0 text-start w-100 p-2"
                          aria-label={`Agrandir · ${board.title}`} onClick={event => open(board, event.currentTarget)}>
                          {compareScarlet ? <HairBoardComparison board={board} /> : <BoardImage board={board} />}
                          <span className="d-block fw-medium px-2 py-2">{board.title}</span>
                        </button>
                      ) : (
                        <div className="card-body">
                          <h4 className="h6">{board.title}</h4>
                          <p className="mb-0">Image en attente</p>
                        </div>
                      )}
                    </article>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}

      <dialog ref={dialog} className="border rounded shadow p-0 w-100"
        aria-labelledby="board-dialog-title" onClose={() => { setSelected(null); opener.current?.focus(); }}>
        {selected && <>
          <div className="sticky-top bg-white border-bottom d-flex flex-wrap align-items-center justify-content-between gap-3 p-3">
            <h2 id="board-dialog-title" className="h5 mb-0">{selected.title}</h2>
            <div className="d-flex flex-wrap align-items-center gap-3">
              {hairGallery && <ScarletToggle checked={compareScarlet} onChange={setCompareScarlet} />}
              <button type="button" className="btn btn-sm btn-outline-dark" onClick={() => dialog.current?.close()}>Fermer</button>
            </div>
          </div>
          {compareScarlet
            ? <HairBoardComparison board={selected} enlarged />
            : <BoardImage board={selected} enlarged />}
          {!selected.crop && selected.id !== 'basiques-denim' && (
            <div className="d-flex flex-wrap gap-3 p-3">
              <a href={imageUrl(selected)} target="_blank" rel="noreferrer">Ouvrir le PNG en pleine résolution</a>
              {compareScarlet && (
                <a href={scarletBoardUrl(selected)} target="_blank" rel="noreferrer">Ouvrir la planche écarlate en pleine résolution</a>
              )}
            </div>
          )}
        </>}
      </dialog>
    </main>
  );
}

createRoot(root).render(<Gallery />);
