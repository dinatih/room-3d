import { useEffect, useMemo, useState } from 'react';
import './sims4StoreCatalog.css';
import {
  CAS_CATEGORY_META,
  CAS_CATEGORY_ORDER,
  PACK_TYPE_META,
  THEME_LABELS,
  type CasCategory,
  type ItemGender,
  type PackType,
  type RawCatalogData,
  type StoreItem,
  type StorePack,
} from './types';

type ViewMode = 'items' | 'packs' | 'favorites';
type ScopeFilter = 'ALL' | 'CAS' | 'BB' | 'OUTFITS' | CasCategory;
type GenderFilter = 'ALL' | 'F' | 'M';
type SortMode = 'newest' | 'oldest' | 'pack' | 'priceAsc' | 'priceDesc' | 'favFirst';
type GridSize = 'compact' | 'normal' | 'large';

const FAV_STORAGE_KEY = 'room3d:ea-sims4-store-favorites-v1';
const CAT_OVERRIDE_KEY = 'room3d:ea-sims4-store-cat-overrides-v1';
const PAGE_STEP = 120;
const numberFmt = new Intl.NumberFormat('fr-FR');

function loadStringSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function loadOverrides(): Record<string, CasCategory> {
  try {
    const raw = localStorage.getItem(CAT_OVERRIDE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function packShortBadge(pack: StorePack): string {
  if (pack.packCode) return pack.packCode;
  if (pack.creator) return pack.creator;
  return PACK_TYPE_META[pack.packType].short;
}

function formatPrice(pack: StorePack): string {
  if (pack.priceAmount === 0) return 'Gratuit';
  if (!pack.price) return '—';
  if (pack.currency === 'MOOLA' && !/moola/i.test(pack.price)) return `${pack.price} Moola`;
  return pack.price;
}

function comparePrices(a: StorePack, b: StorePack, desc: boolean): number {
  if (a.currency !== b.currency) return a.currency === 'EUR' ? -1 : 1;
  const pa = a.priceAmount ?? 0;
  const pb = b.priceAmount ?? 0;
  return desc ? pb - pa : pa - pb;
}

export function Sims4StoreCatalog() {
  const [packs, setPacks] = useState<StorePack[]>([]);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [view, setView] = useState<ViewMode>('items');
  const [scope, setScope] = useState<ScopeFilter>('hair');
  const [gender, setGender] = useState<GenderFilter>('ALL');
  const [packType, setPackType] = useState<PackType | 'ALL'>('ALL');
  const [theme, setTheme] = useState<string>('ALL');
  const [packSlug, setPackSlug] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortMode>('newest');
  const [gridSize, setGridSize] = useState<GridSize>('normal');
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);

  const [favorites, setFavorites] = useState<Set<string>>(() => loadStringSet(FAV_STORAGE_KEY));
  const [catOverrides, setCatOverrides] = useState<Record<string, CasCategory>>(() => loadOverrides());
  const [selectedItem, setSelectedItem] = useState<StoreItem | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/ea-store-catalog.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<RawCatalogData>;
      })
      .then((data) => {
        if (!active) return;
        const decoded: StoreItem[] = data.items.map(([id, pidx, kCode, baseIdx, relPath, rkey, cat, g]) => {
          const img = baseIdx >= 0 ? `${data.imgBases[baseIdx]}${relPath}` : relPath;
          const pack = data.packs[pidx];
          return {
            id,
            p: pidx,
            k: kCode === 0 ? 'CAS' : 'BB',
            img,
            rkey,
            cat: kCode === 0 ? ((cat || 'other') as CasCategory) : undefined,
            g: kCode === 0 ? ((g || 'U') as ItemGender) : undefined,
            pack,
          };
        });
        setPacks(data.packs);
        setItems(decoded);
        setFetchedAt(data.fetchedAt);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...favorites]));
    } catch {
      // Ignore quota errors
    }
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem(CAT_OVERRIDE_KEY, JSON.stringify(catOverrides));
    } catch {
      // Ignore quota errors
    }
  }, [catOverrides]);

  useEffect(() => {
    if (!selectedItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedItem]);

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [view, scope, gender, packType, theme, packSlug, query, sort, onlyFavs]);

  const effectiveCat = (it: StoreItem): CasCategory | undefined => {
    if (it.k !== 'CAS') return undefined;
    return catOverrides[it.id] ?? it.cat ?? 'other';
  };

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setItemCategory = (id: string, cat: CasCategory) => {
    setCatOverrides((prev) => ({ ...prev, [id]: cat }));
  };

  // Global counts for header & category pills
  const stats = useMemo(() => {
    let cas = 0;
    let bb = 0;
    const byCat: Record<string, number> = {};
    for (const it of items) {
      if (it.k === 'CAS') {
        cas++;
        const c = effectiveCat(it)!;
        byCat[c] = (byCat[c] ?? 0) + 1;
      } else {
        bb++;
      }
    }
    const outfits = (byCat.fullBody ?? 0) + (byCat.top ?? 0) + (byCat.bottom ?? 0);
    return { total: items.length, cas, bb, outfits, byCat };
  }, [items, catOverrides]);

  const themeOptions = useMemo(() => {
    const s = new Set<string>();
    for (const p of packs) for (const t of p.themes) s.add(t);
    return [...s].sort();
  }, [packs]);

  const packOptions = useMemo(() => {
    return packs
      .filter((p) => (packType === 'ALL' || p.packType === packType) && (theme === 'ALL' || p.themes.includes(theme)))
      .sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  }, [packs, packType, theme]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((it) => {
      if (onlyFavs && !favorites.has(it.id)) return false;
      if (scope === 'CAS' && it.k !== 'CAS') return false;
      if (scope === 'BB' && it.k !== 'BB') return false;
      if (scope === 'OUTFITS') {
        if (it.k !== 'CAS') return false;
        const c = effectiveCat(it);
        if (c !== 'fullBody' && c !== 'top' && c !== 'bottom') return false;
      } else if (scope !== 'ALL' && scope !== 'CAS' && scope !== 'BB') {
        if (it.k !== 'CAS' || effectiveCat(it) !== scope) return false;
      }
      if (gender !== 'ALL' && it.k === 'CAS' && it.g !== gender) return false;
      if (packType !== 'ALL' && it.pack.packType !== packType) return false;
      if (theme !== 'ALL' && !it.pack.themes.includes(theme)) return false;
      if (packSlug !== 'ALL' && it.pack.slug !== packSlug) return false;
      if (q) {
        const hay = `${it.pack.title} ${it.pack.packCode ?? ''} ${it.pack.creator ?? ''} ${it.pack.slug} ${it.rkey}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'favFirst') {
        const fa = favorites.has(a.id) ? 0 : 1;
        const fb = favorites.has(b.id) ? 0 : 1;
        if (fa !== fb) return fa - fb;
      }
      if (sort === 'newest' || sort === 'favFirst') {
        return (b.pack.releaseDate ?? '').localeCompare(a.pack.releaseDate ?? '') || a.p - b.p;
      }
      if (sort === 'oldest') {
        return (a.pack.releaseDate ?? '').localeCompare(b.pack.releaseDate ?? '') || a.p - b.p;
      }
      if (sort === 'pack') {
        return a.pack.title.localeCompare(b.pack.title, 'fr');
      }
      if (sort === 'priceAsc') return comparePrices(a.pack, b.pack, false);
      return comparePrices(a.pack, b.pack, true);
    });
    return list;
  }, [items, scope, gender, packType, theme, packSlug, query, sort, onlyFavs, favorites, catOverrides]);

  const filteredPacks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = packs.filter((p) => {
      if (packType !== 'ALL' && p.packType !== packType) return false;
      if (theme !== 'ALL' && !p.themes.includes(theme)) return false;
      if (scope === 'CAS' && p.casCount === 0) return false;
      if (scope === 'BB' && p.bbCount === 0) return false;
      if (q) {
        const hay = `${p.title} ${p.packCode ?? ''} ${p.creator ?? ''} ${p.slug} ${p.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (sort === 'oldest') return (a.releaseDate ?? '').localeCompare(b.releaseDate ?? '');
      if (sort === 'pack') return a.title.localeCompare(b.title, 'fr');
      if (sort === 'priceAsc') return comparePrices(a, b, false);
      if (sort === 'priceDesc') return comparePrices(a, b, true);
      return (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '');
    });
    return list;
  }, [packs, packType, theme, scope, query, sort]);

  // Pack breakdown of starred items
  const favoritePacks = useMemo(() => {
    const map = new Map<string, { pack: StorePack; items: StoreItem[]; byCat: Record<string, number> }>();
    for (const it of items) {
      if (!favorites.has(it.id)) continue;
      let entry = map.get(it.pack.id);
      if (!entry) {
        entry = { pack: it.pack, items: [], byCat: {} };
        map.set(it.pack.id, entry);
      }
      entry.items.push(it);
      const label = it.k === 'CAS' ? CAS_CATEGORY_META[effectiveCat(it)!].label : 'Construction';
      entry.byCat[label] = (entry.byCat[label] ?? 0) + 1;
    }
    return [...map.values()].sort((a, b) => b.items.length - a.items.length);
  }, [items, favorites, catOverrides]);

  const visibleItems = filteredItems.slice(0, visibleCount);
  const openPackInItems = (slug: string) => {
    setPackSlug(slug);
    setScope('ALL');
    setView('items');
  };

  const resetFilters = () => {
    setGender('ALL');
    setPackType('ALL');
    setTheme('ALL');
    setPackSlug('ALL');
    setQuery('');
    setOnlyFavs(false);
  };

  const hasActiveFilters = gender !== 'ALL' || packType !== 'ALL' || theme !== 'ALL' || packSlug !== 'ALL' || query.trim() !== '' || onlyFavs;

  return (
    <div className="ea-catalog-page pb-5">
      <nav className="border-bottom bg-body-tertiary">
        <div className="container-fluid px-3 px-lg-4 py-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="d-flex flex-wrap align-items-center gap-3">
            <span className="fw-bold d-flex align-items-center gap-2">
              <i className="bi bi-grid-3x3-gap-fill text-primary" aria-hidden="true" />
              Catalogue Boutique EA · Les Sims 4
            </span>
            <a className="small text-decoration-none" href="/sims4-comparison.html">Comparateur Sims 4</a>
            <a className="small text-decoration-none" href="/create-sims-styles.html">Styles locaux</a>
            <a className="small text-decoration-none" href="/">Studio 3D</a>
          </div>
          <div className="small text-body-secondary">
            {fetchedAt ? `Synchronisé le ${new Date(fetchedAt).toLocaleDateString('fr-FR')} · ` : ''}
            <a
              className="text-decoration-none"
              href="https://www.ea.com/fr/games/the-sims/the-sims-4/store/categories/all-packs/1"
              target="_blank"
              rel="noreferrer"
            >
              Source EA <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
            </a>
          </div>
        </div>
      </nav>

      <header className="container-fluid px-3 px-lg-4 pt-3 pb-2">
        <div className="d-flex flex-wrap align-items-end justify-content-between gap-3">
          <div>
            <h1 className="h3 mb-1">Tous les objets Sims 4 sans naviguer par pack</h1>
            <p className="text-body-secondary small mb-0">
              {packs.length > 0
                ? `${numberFmt.format(packs.length)} packs et kits · ${numberFmt.format(stats.total)} objets (${numberFmt.format(stats.cas)} Créer un Sim, ${numberFmt.format(stats.bb)} Mode Construction)`
                : 'Chargement du catalogue complet...'}
            </p>
          </div>
          <div className="btn-group btn-group-sm" role="group" aria-label="Mode d'affichage">
            <button
              type="button"
              className={`btn ${view === 'items' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setView('items')}
            >
              <i className="bi bi-images me-1" aria-hidden="true" />
              Par objets ({numberFmt.format(stats.total)})
            </button>
            <button
              type="button"
              className={`btn ${view === 'packs' ? 'btn-primary' : 'btn-outline-secondary'}`}
              onClick={() => setView('packs')}
            >
              <i className="bi bi-collection me-1" aria-hidden="true" />
              Par packs ({numberFmt.format(packs.length)})
            </button>
            <button
              type="button"
              className={`btn ${view === 'favorites' ? 'btn-warning' : 'btn-outline-secondary'}`}
              onClick={() => setView('favorites')}
            >
              <i className="bi bi-star-fill me-1" aria-hidden="true" />
              Favoris ({favorites.size})
            </button>
          </div>
        </div>
      </header>

      <div className="ea-sticky-toolbar">
        <div className="container-fluid px-3 px-lg-4 py-2 d-flex flex-column gap-2">
          {view !== 'favorites' && (
            <div className="d-flex flex-wrap align-items-center gap-1">
              <button
                type="button"
                className={`btn btn-sm ${scope === 'hair' ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => { setScope('hair'); setView('items'); }}
              >
                <i className="bi bi-scissors me-1" aria-hidden="true" />
                Coiffures <span className="badge text-bg-light text-dark ms-1">{numberFmt.format(stats.byCat.hair ?? 0)}</span>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${scope === 'OUTFITS' ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => { setScope('OUTFITS'); setView('items'); }}
              >
                <i className="bi bi-person-standing-dress me-1" aria-hidden="true" />
                Tenues (toutes) <span className="badge text-bg-light text-dark ms-1">{numberFmt.format(stats.outfits)}</span>
              </button>
              {CAS_CATEGORY_ORDER.filter((c) => c !== 'hair' && (stats.byCat[c] ?? 0) > 0).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`btn btn-sm ${scope === cat ? 'btn-primary' : 'btn-outline-secondary'}`}
                  onClick={() => { setScope(cat); setView('items'); }}
                >
                  <i className={`bi bi-${CAS_CATEGORY_META[cat].icon} me-1`} aria-hidden="true" />
                  {CAS_CATEGORY_META[cat].label}
                  <span className="badge text-bg-light text-dark ms-1">{numberFmt.format(stats.byCat[cat] ?? 0)}</span>
                </button>
              ))}
              <button
                type="button"
                className={`btn btn-sm ${scope === 'CAS' ? 'btn-primary' : 'btn-outline-secondary'}`}
                onClick={() => { setScope('CAS'); setView('items'); }}
              >
                Tout CAS <span className="badge text-bg-light text-dark ms-1">{numberFmt.format(stats.cas)}</span>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${scope === 'BB' ? 'btn-success' : 'btn-outline-success'}`}
                onClick={() => { setScope('BB'); setView('items'); }}
              >
                <i className="bi bi-house-door me-1" aria-hidden="true" />
                Construction <span className="badge text-bg-light text-dark ms-1">{numberFmt.format(stats.bb)}</span>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${scope === 'ALL' ? 'btn-dark' : 'btn-outline-dark'}`}
                onClick={() => { setScope('ALL'); setView('items'); }}
              >
                Tout <span className="badge text-bg-light text-dark ms-1">{numberFmt.format(stats.total)}</span>
              </button>
            </div>
          )}

          <div className="d-flex flex-wrap align-items-center gap-2">
            <div className="input-group input-group-sm w-auto ea-search-group flex-grow-1 flex-lg-grow-0">
              <span className="input-group-text"><i className="bi bi-search" aria-hidden="true" /></span>
              <input
                type="search"
                className="form-control"
                placeholder="Pack, code (EP12, SP48), créateur..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Rechercher un pack ou un créateur"
              />
            </div>

            {view === 'items' && scope !== 'BB' && (
              <select
                className="form-select form-select-sm w-auto"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderFilter)}
                aria-label="Filtrer par morphologie"
              >
                <option value="ALL">Tous genres</option>
                <option value="F">Féminin / Mixte</option>
                <option value="M">Masculin</option>
              </select>
            )}

            <select
              className="form-select form-select-sm w-auto"
              value={packType}
              onChange={(e) => { setPackType(e.target.value as PackType | 'ALL'); setPackSlug('ALL'); }}
              aria-label="Filtrer par type de pack"
            >
              <option value="ALL">Tous les types</option>
              {(Object.keys(PACK_TYPE_META) as PackType[]).map((pt) => (
                <option key={pt} value={pt}>{PACK_TYPE_META[pt].label}</option>
              ))}
            </select>

            <select
              className="form-select form-select-sm w-auto"
              value={theme}
              onChange={(e) => { setTheme(e.target.value); setPackSlug('ALL'); }}
              aria-label="Filtrer par thème"
            >
              <option value="ALL">Tous thèmes</option>
              {themeOptions.map((t) => (
                <option key={t} value={t}>{THEME_LABELS[t] ?? t}</option>
              ))}
            </select>

            {view === 'items' && (
              <select
                className="form-select form-select-sm w-auto ea-pack-select"
                value={packSlug}
                onChange={(e) => setPackSlug(e.target.value)}
                aria-label="Filtrer par pack précis"
              >
                <option value="ALL">Tous les packs ({packOptions.length})</option>
                {packOptions.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.packCode ? `[${p.packCode}] ` : ''}{p.title}{p.creator ? ` (${p.creator})` : ''}
                  </option>
                ))}
              </select>
            )}

            <select
              className="form-select form-select-sm w-auto"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortMode)}
              aria-label="Trier les résultats"
            >
              <option value="newest">Plus récents</option>
              <option value="oldest">Plus anciens</option>
              <option value="pack">Nom de pack (A→Z)</option>
              <option value="priceAsc">Prix croissant</option>
              <option value="priceDesc">Prix décroissant</option>
              {view === 'items' && <option value="favFirst">Favoris d&apos;abord</option>}
            </select>

            {view === 'items' && (
              <>
                <button
                  type="button"
                  className={`btn btn-sm ${onlyFavs ? 'btn-warning' : 'btn-outline-warning'}`}
                  onClick={() => setOnlyFavs((v) => !v)}
                  title="Afficher uniquement mes favoris"
                >
                  <i className={`bi ${onlyFavs ? 'bi-star-fill' : 'bi-star'}`} aria-hidden="true" />
                </button>
                <div className="btn-group btn-group-sm" role="group" aria-label="Taille des vignettes">
                  <button type="button" className={`btn ${gridSize === 'compact' ? 'btn-secondary' : 'btn-outline-secondary'}`} onClick={() => setGridSize('compact')} title="Compact">S</button>
                  <button type="button" className={`btn ${gridSize === 'normal' ? 'btn-secondary' : 'btn-outline-secondary'}`} onClick={() => setGridSize('normal')} title="Normal">M</button>
                  <button type="button" className={`btn ${gridSize === 'large' ? 'btn-secondary' : 'btn-outline-secondary'}`} onClick={() => setGridSize('large')} title="Grand">L</button>
                </div>
              </>
            )}

            {hasActiveFilters && (
              <button type="button" className="btn btn-sm btn-outline-danger" onClick={resetFilters}>
                <i className="bi bi-x-lg me-1" aria-hidden="true" />Réinitialiser
              </button>
            )}
          </div>
        </div>
      </div>

      <main className="container-fluid px-3 px-lg-4 pt-3">
        {loading && (
          <div className="text-center py-5 text-body-secondary">
            <div className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true" />
            Chargement du catalogue EA ({numberFmt.format(14276)} objets)...
          </div>
        )}

        {error && (
          <div className="alert alert-danger" role="alert">
            Impossible de charger <code>/ea-store-catalog.json</code> : {error}
          </div>
        )}

        {!loading && !error && view === 'items' && (
          <>
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 small text-body-secondary">
              <span>
                <strong>{numberFmt.format(filteredItems.length)}</strong> résultat{filteredItems.length > 1 ? 's' : ''}
                {filteredItems.length > visibleItems.length ? ` · ${numberFmt.format(visibleItems.length)} affichés` : ''}
                {scope !== 'BB' && scope !== 'ALL' ? ' · Classification automatique par silhouette (modifiable en cliquant sur une vignette)' : ''}
              </span>
              {favorites.size > 0 && (
                <button type="button" className="btn btn-sm btn-outline-warning" onClick={() => setView('favorites')}>
                  <i className="bi bi-bar-chart-fill me-1" aria-hidden="true" />
                  Voir la synthèse par pack ({favorites.size} favoris)
                </button>
              )}
            </div>

            {filteredItems.length === 0 ? (
              <div className="alert alert-secondary">Aucun objet ne correspond à ces filtres.</div>
            ) : (
              <>
                <div className={`ea-item-grid ea-item-grid--${gridSize}`}>
                  {visibleItems.map((it) => {
                    const isFav = favorites.has(it.id);
                    const cat = effectiveCat(it);
                    const pMeta = PACK_TYPE_META[it.pack.packType];
                    return (
                      <article
                        key={it.id}
                        className={`ea-item-card ${isFav ? 'ea-item-card--fav' : ''}`}
                        onClick={() => setSelectedItem(it)}
                        title={`${it.pack.title}${it.pack.creator ? ` (${it.pack.creator})` : ''} · ${formatPrice(it.pack)}`}
                      >
                        <div className={`ea-item-thumb-wrap ${it.k === 'BB' ? 'ea-item-thumb-wrap--bb' : ''}`}>
                          <span className={`badge ${pMeta.badge} ea-item-pack-badge`}>
                            {packShortBadge(it.pack)}
                          </span>
                          <button
                            type="button"
                            className={`btn btn-sm ${isFav ? 'btn-warning ea-fav-btn--active' : 'btn-light'} ea-fav-btn py-0 px-1`}
                            aria-label={isFav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(it.id);
                            }}
                          >
                            <i className={`bi ${isFav ? 'bi-star-fill' : 'bi-star'}`} aria-hidden="true" />
                          </button>
                          <img
                            src={it.img}
                            alt={`${it.pack.title} ${it.rkey}`}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className={`ea-item-thumb ${it.k === 'BB' ? 'ea-item-thumb--contain p-1' : ''}`}
                          />
                          {it.k === 'CAS' && cat && (
                            <span className="badge text-bg-dark bg-opacity-75 ea-item-cat-badge">
                              {CAS_CATEGORY_META[cat].label}
                            </span>
                          )}
                        </div>
                        {gridSize !== 'compact' && (
                          <div className="p-2">
                            <div className="small fw-semibold text-truncate">{it.pack.title}</div>
                            <div className="d-flex justify-content-between align-items-center small text-body-secondary">
                              <span className="text-truncate">{formatPrice(it.pack)}</span>
                              {it.pack.discountPercent > 0 && (
                                <span className="badge text-bg-danger">-{it.pack.discountPercent}%</span>
                              )}
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>

                {visibleItems.length < filteredItems.length && (
                  <div className="d-flex justify-content-center gap-2 mt-4">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
                    >
                      Afficher {Math.min(PAGE_STEP, filteredItems.length - visibleItems.length)} de plus
                      ({numberFmt.format(filteredItems.length - visibleItems.length)} restants)
                    </button>
                    {filteredItems.length - visibleItems.length <= 1500 && (
                      <button
                        type="button"
                        className="btn btn-outline-secondary"
                        onClick={() => setVisibleCount(filteredItems.length)}
                      >
                        Tout afficher
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {!loading && !error && view === 'packs' && (
          <>
            <div className="small text-body-secondary mb-3">
              <strong>{numberFmt.format(filteredPacks.length)}</strong> packs affichés
            </div>
            <div className="ea-pack-grid">
              {filteredPacks.map((p) => {
                const pMeta = PACK_TYPE_META[p.packType];
                return (
                  <article key={p.id} className="card h-100 shadow-sm">
                    {p.cover && (
                      <img
                        src={p.cover}
                        alt={p.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="card-img-top ea-pack-cover"
                      />
                    )}
                    <div className="card-body d-flex flex-column gap-2 p-3">
                      <div className="d-flex flex-wrap align-items-center justify-content-between gap-1">
                        <span className={`badge ${pMeta.badge}`}>
                          {p.packCode ? `${p.packCode} · ` : ''}{pMeta.short}
                        </span>
                        {p.releaseDate && <span className="small text-body-secondary">{p.releaseDate}</span>}
                      </div>
                      <h2 className="h6 mb-0">{p.title}</h2>
                      {p.creator && <div className="small text-body-secondary">Créateur : <strong>{p.creator}</strong></div>}
                      <div className="d-flex flex-wrap gap-1 mt-auto pt-1">
                        {p.casCount > 0 && <span className="badge text-bg-light border text-dark">{p.casCount} CAS</span>}
                        {p.bbCount > 0 && <span className="badge text-bg-light border text-dark">{p.bbCount} Construction</span>}
                        <span className="badge text-bg-success ms-auto">{formatPrice(p)}</span>
                        {p.discountPercent > 0 && <span className="badge text-bg-danger">-{p.discountPercent}%</span>}
                      </div>
                      <div className="d-flex gap-2 pt-1">
                        <button type="button" className="btn btn-sm btn-primary flex-grow-1" onClick={() => openPackInItems(p.slug)}>
                          Voir les objets
                        </button>
                        <a className="btn btn-sm btn-outline-secondary" href={p.url} target="_blank" rel="noreferrer" title="Ouvrir sur EA.com">
                          <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}

        {!loading && !error && view === 'favorites' && (
          <section className="d-flex flex-column gap-3">
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div>
                <h2 className="h5 mb-0">Synthèse de vos favoris par pack</h2>
                <p className="small text-body-secondary mb-0">
                  Identifiez rapidement quels packs regroupent le plus de coiffures et tenues que vous aimez.
                </p>
              </div>
              {favorites.size > 0 && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-danger"
                  onClick={() => { if (window.confirm('Vider tous les favoris ?')) setFavorites(new Set()); }}
                >
                  Vider les favoris
                </button>
              )}
            </div>

            {favoritePacks.length === 0 ? (
              <div className="alert alert-secondary">
                Aucun favori pour l&apos;instant. Cliquez sur l&apos;étoile d&apos;une coiffure ou tenue pour l&apos;ajouter ici.
              </div>
            ) : (
              favoritePacks.map(({ pack, items: favItems, byCat }) => (
                <div key={pack.id} className="card">
                  <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-2">
                    <div className="d-flex flex-wrap align-items-center gap-2">
                      <span className={`badge ${PACK_TYPE_META[pack.packType].badge}`}>{packShortBadge(pack)}</span>
                      <strong>{pack.title}</strong>
                      {pack.creator && <span className="small text-body-secondary">({pack.creator})</span>}
                      <span className="badge text-bg-warning">{favItems.length} favori{favItems.length > 1 ? 's' : ''}</span>
                    </div>
                    <div className="d-flex flex-wrap align-items-center gap-2">
                      {Object.entries(byCat).map(([label, cnt]) => (
                        <span key={label} className="badge text-bg-light border text-dark">{label}: {cnt}</span>
                      ))}
                      <span className="badge text-bg-success">{formatPrice(pack)}</span>
                      {pack.discountPercent > 0 && <span className="badge text-bg-danger">-{pack.discountPercent}%</span>}
                      <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => openPackInItems(pack.slug)}>
                        Tout voir
                      </button>
                      <a className="btn btn-sm btn-outline-secondary" href={pack.url} target="_blank" rel="noreferrer">
                        EA <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                  <div className="card-body">
                    <div className="ea-item-grid ea-item-grid--compact">
                      {favItems.map((it) => (
                        <div key={it.id} className="ea-item-card ea-item-card--fav" onClick={() => setSelectedItem(it)}>
                          <div className={`ea-item-thumb-wrap ${it.k === 'BB' ? 'ea-item-thumb-wrap--bb' : ''}`}>
                            <button
                              type="button"
                              className="btn btn-sm btn-warning ea-fav-btn ea-fav-btn--active py-0 px-1"
                              onClick={(e) => { e.stopPropagation(); toggleFavorite(it.id); }}
                              aria-label="Retirer des favoris"
                            >
                              <i className="bi bi-star-fill" aria-hidden="true" />
                            </button>
                            <img
                              src={it.img}
                              alt={it.rkey}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className={`ea-item-thumb ${it.k === 'BB' ? 'ea-item-thumb--contain p-1' : ''}`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </section>
        )}
      </main>

      {selectedItem && (
        <div className="ea-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setSelectedItem(null)}>
          <div className="ea-modal-dialog card shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="card-header d-flex align-items-center justify-content-between gap-2">
              <div className="d-flex align-items-center gap-2 text-truncate">
                <span className={`badge ${PACK_TYPE_META[selectedItem.pack.packType].badge}`}>
                  {packShortBadge(selectedItem.pack)}
                </span>
                <strong className="text-truncate">{selectedItem.pack.title}</strong>
              </div>
              <button type="button" className="btn-close" aria-label="Fermer" onClick={() => setSelectedItem(null)} />
            </div>
            <div className="card-body">
              <div className="row g-3 align-items-start">
                <div className="col-md-5">
                  <div className="ea-modal-preview">
                    <img src={selectedItem.img} alt={selectedItem.pack.title} referrerPolicy="no-referrer" />
                  </div>
                </div>
                <div className="col-md-7 d-flex flex-column gap-2">
                  <div className="d-flex flex-wrap gap-2 align-items-center">
                    <button
                      type="button"
                      className={`btn btn-sm ${favorites.has(selectedItem.id) ? 'btn-warning' : 'btn-outline-warning'}`}
                      onClick={() => toggleFavorite(selectedItem.id)}
                    >
                      <i className={`bi ${favorites.has(selectedItem.id) ? 'bi-star-fill' : 'bi-star'} me-1`} aria-hidden="true" />
                      {favorites.has(selectedItem.id) ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => { openPackInItems(selectedItem.pack.slug); setSelectedItem(null); }}
                    >
                      Filtrer sur ce pack
                    </button>
                    <a className="btn btn-sm btn-outline-secondary" href={selectedItem.pack.url} target="_blank" rel="noreferrer">
                      Fiche EA <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                    </a>
                  </div>

                  <dl className="row small mb-0 mt-1">
                    <dt className="col-4 text-body-secondary">Pack</dt>
                    <dd className="col-8">{selectedItem.pack.title}</dd>
                    <dt className="col-4 text-body-secondary">Type</dt>
                    <dd className="col-8">{PACK_TYPE_META[selectedItem.pack.packType].label}</dd>
                    {selectedItem.pack.packCode && (
                      <>
                        <dt className="col-4 text-body-secondary">Code</dt>
                        <dd className="col-8"><code>{selectedItem.pack.packCode}</code></dd>
                      </>
                    )}
                    {selectedItem.pack.creator && (
                      <>
                        <dt className="col-4 text-body-secondary">Créateur</dt>
                        <dd className="col-8">{selectedItem.pack.creator}</dd>
                      </>
                    )}
                    <dt className="col-4 text-body-secondary">Prix</dt>
                    <dd className="col-8">
                      <strong>{formatPrice(selectedItem.pack)}</strong>
                      {selectedItem.pack.discountPercent > 0 && selectedItem.pack.originalPrice && selectedItem.pack.originalPrice !== selectedItem.pack.price && (
                        <span className="text-decoration-line-through text-body-secondary ms-2">
                          {selectedItem.pack.currency === 'MOOLA' && !/moola/i.test(selectedItem.pack.originalPrice)
                            ? `${selectedItem.pack.originalPrice} Moola`
                            : selectedItem.pack.originalPrice}
                        </span>
                      )}
                      {selectedItem.pack.discountPercent > 0 && (
                        <span className="badge text-bg-danger ms-2">-{selectedItem.pack.discountPercent}%</span>
                      )}
                    </dd>
                    {selectedItem.pack.releaseDate && (
                      <>
                        <dt className="col-4 text-body-secondary">Sortie</dt>
                        <dd className="col-8">{selectedItem.pack.releaseDate}</dd>
                      </>
                    )}
                    <dt className="col-4 text-body-secondary">Clé ressource</dt>
                    <dd className="col-8"><code>{selectedItem.rkey || selectedItem.id}</code></dd>
                    {selectedItem.k === 'CAS' && (
                      <>
                        <dt className="col-4 text-body-secondary">Genre rendu</dt>
                        <dd className="col-8">
                          {selectedItem.g === 'M' ? 'Masculin' : selectedItem.g === 'F' ? 'Féminin / Mixte' : 'Non précisé'}
                        </dd>
                        <dt className="col-4 text-body-secondary">Catégorie</dt>
                        <dd className="col-8">
                          <select
                            className="form-select form-select-sm w-auto"
                            value={effectiveCat(selectedItem) ?? 'other'}
                            onChange={(e) => setItemCategory(selectedItem.id, e.target.value as CasCategory)}
                            aria-label="Corriger la catégorie de cet objet"
                          >
                            {CAS_CATEGORY_ORDER.map((cat) => (
                              <option key={cat} value={cat}>{CAS_CATEGORY_META[cat].label}</option>
                            ))}
                          </select>
                        </dd>
                      </>
                    )}
                  </dl>

                  {selectedItem.pack.description && (
                    <p className="small text-body-secondary border-top pt-2 mb-0">{selectedItem.pack.description}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
