import { useEffect, useMemo, useState } from 'react';
import { HDRI_LIST } from '../scene/hdriConfig';
import { CelebrityStage, type CelebrityItem } from './CelebrityStage';

type ReviewStatus = 'fav' | 'delete' | 'none';
type StatusFilter = 'all' | 'fav' | 'delete' | 'none';
type CategoryFilter = 'all' | 'french' | 'bi_lesbian' | 'international';
type FormatFilter = 'all' | 'sims4_full' | 'sims4_tray_only' | 'cc_only' | 'sims2';

const STORAGE_KEY = 'room3d:sims4-celebrities-review-v1';

const CATEGORY_LABELS: Record<CelebrityItem['category'], string> = {
  french: 'Française',
  bi_lesbian: 'Bi / Lesbienne / Queer',
  international: 'Internationale',
};

const FORMAT_META: Record<CelebrityItem['format'], { label: string; badge: string }> = {
  sims4_full: { label: 'Sims 4 complet', badge: 'text-bg-success' },
  sims4_tray_only: { label: 'Tray seul', badge: 'text-bg-info' },
  cc_only: { label: 'CC seul', badge: 'text-bg-warning' },
  sims2: { label: 'Sims 2 (invalide)', badge: 'text-bg-danger' },
  unknown: { label: 'Inconnu', badge: 'text-bg-secondary' },
};

function loadStatuses(): Record<string, ReviewStatus> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function Sims4Celebrities() {
  const [items, setItems] = useState<CelebrityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, ReviewStatus>>(() => loadStatuses());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [query, setQuery] = useState('');
  const [hdriId, setHdriId] = useState('default');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/celebrities/manifest.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { items: CelebrityItem[] }) => {
        if (!active) return;
        setItems(data.items);
        const first3d = data.items.find((it) => it.glbUrl && (it.ccMatched ?? 0) > 0) ?? data.items.find((it) => it.glbUrl) ?? data.items[0];
        if (first3d) setSelectedId(first3d.id);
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify(statuses));
    } catch {
      // Ignore storage quota errors
    }
  }, [statuses]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const getStatus = (id: string): ReviewStatus => statuses[id] ?? 'none';

  const setStatus = (id: string, next: ReviewStatus) => {
    setStatuses((prev) => {
      const updated = { ...prev };
      if (next === 'none') delete updated[id];
      else updated[id] = next;
      return updated;
    });
  };

  const counts = useMemo(() => {
    let fav = 0;
    let del = 0;
    let sims2 = 0;
    for (const it of items) {
      const st = getStatus(it.id);
      if (st === 'fav') fav++;
      if (st === 'delete') del++;
      if (it.format === 'sims2') sims2++;
    }
    return { total: items.length, fav, del, none: items.length - fav - del, sims2 };
  }, [items, statuses]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (statusFilter !== 'all' && getStatus(it.id) !== statusFilter) return false;
      if (categoryFilter !== 'all' && it.category !== categoryFilter) return false;
      if (formatFilter !== 'all' && it.format !== formatFilter) return false;
      if (q && !`${it.name} ${it.creator} ${it.fileName}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, statuses, statusFilter, categoryFilter, formatFilter, query]);

  const selected = useMemo(
    () => filtered.find((it) => it.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId],
  );

  const markAllSims2ForDelete = () => {
    setStatuses((prev) => {
      const next = { ...prev };
      for (const it of items) {
        if (it.format === 'sims2') next[it.id] = 'delete';
      }
      return next;
    });
    setNotice(`${counts.sims2} archives Sims 2 marquées « À supprimer ».`);
  };

  const exportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      favorites: items.filter((it) => getStatus(it.id) === 'fav').map((it) => it.relativePath),
      toDelete: items.filter((it) => getStatus(it.id) === 'delete').map((it) => it.relativePath),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'celebrities-review.json';
    a.click();
    URL.revokeObjectURL(url);
    setNotice('Export JSON téléchargé.');
  };

  const copyDeleteCommand = async () => {
    const files = items.filter((it) => getStatus(it.id) === 'delete').map((it) => it.relativePath);
    if (files.length === 0) {
      setNotice('Aucun fichier marqué « À supprimer ».');
      return;
    }
    const cmd = `rm -f ${files.map((p) => JSON.stringify(p)).join(' ')}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setNotice(`Commande rm copiée (${files.length} fichiers).`);
    } catch {
      setNotice('Impossible de copier automatiquement dans le presse-papiers.');
    }
  };

  const selectNeighbor = (delta: number) => {
    if (!selected || filtered.length === 0) return;
    const idx = filtered.findIndex((it) => it.id === selected.id);
    const nextIdx = (idx + delta + filtered.length) % filtered.length;
    setSelectedId(filtered[nextIdx].id);
  };

  return (
    <main className="bg-body-tertiary min-vh-100">
      <div className="container-xl px-3 px-lg-4 pb-5">
        <header className="d-flex flex-wrap justify-content-between align-items-center gap-2 py-3 border-bottom mb-3">
          <div className="d-flex align-items-center gap-3">
            <a href="/" className="text-decoration-none fw-semibold text-body">
              <i className="bi bi-arrow-left me-1" /> Studio 3D
            </a>
            <span className="text-body-secondary">/</span>
            <span className="fw-semibold">Célébrités Sims 4</span>
          </div>
          <nav className="d-flex flex-wrap gap-2">
            <a href="/create-sims-styles.html" className="btn btn-sm btn-outline-secondary">
              <i className="bi bi-person-bounding-box me-1" /> CAS (Styles)
            </a>
            <a href="/sims4-comparison.html" className="btn btn-sm btn-outline-secondary">
              Comparateur Sims 4 <i className="bi bi-arrow-up-right ms-1" />
            </a>
          </nav>
        </header>

        <div className="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-3">
          <div>
            <h1 className="h3 mb-1">Revue des célébrités Sims 4</h1>
            <p className="small text-body-secondary mb-0">
              {counts.total} archives · <span className="text-danger fw-semibold">{counts.fav} fav</span> ·{' '}
              <span className="text-warning-emphasis fw-semibold">{counts.del} à supprimer</span> ·{' '}
              {counts.sims2} Sims 2 détectées
            </p>
          </div>
          <div className="d-flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm btn-outline-danger" onClick={markAllSims2ForDelete} disabled={counts.sims2 === 0}>
              <i className="bi bi-trash3 me-1" /> Marquer Sims 2 ({counts.sims2})
            </button>
            <button type="button" className="btn btn-sm btn-outline-primary" onClick={copyDeleteCommand} disabled={counts.del === 0}>
              <i className="bi bi-clipboard me-1" /> Copier rm ({counts.del})
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={exportJson}>
              <i className="bi bi-download me-1" /> Export JSON
            </button>
          </div>
        </div>

        {notice && (
          <div className="alert alert-info py-2 px-3 small" role="status">
            {notice}
          </div>
        )}

        {error && (
          <div className="alert alert-danger" role="alert">
            Impossible de charger <code>/celebrities/manifest.json</code> : {error}
          </div>
        )}

        {loading ? (
          <div className="text-center py-5 text-body-secondary">Chargement du catalogue…</div>
        ) : (
          <div className="row g-3">
            {/* Left column: Studio Paris 3D preview & details */}
            <div className="col-lg-7">
              {selected ? (
                <div className="card shadow-sm border-0">
                  <div className="card-body">
                    <CelebrityStage item={selected} hdriId={hdriId} />

                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3">
                      <div className="btn-group btn-group-sm" role="group" aria-label="Trier la célébrité">
                        <button
                          type="button"
                          className={`btn ${getStatus(selected.id) === 'fav' ? 'btn-danger' : 'btn-outline-danger'}`}
                          onClick={() => setStatus(selected.id, getStatus(selected.id) === 'fav' ? 'none' : 'fav')}
                        >
                          <i className={`bi ${getStatus(selected.id) === 'fav' ? 'bi-heart-fill' : 'bi-heart'} me-1`} />
                          Fav
                        </button>
                        <button
                          type="button"
                          className={`btn ${getStatus(selected.id) === 'delete' ? 'btn-warning' : 'btn-outline-warning'}`}
                          onClick={() => setStatus(selected.id, getStatus(selected.id) === 'delete' ? 'none' : 'delete')}
                        >
                          <i className="bi bi-trash3 me-1" />
                          À supprimer
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          onClick={() => setStatus(selected.id, 'none')}
                          disabled={getStatus(selected.id) === 'none'}
                        >
                          Neutre
                        </button>
                      </div>

                      <div className="d-flex align-items-center gap-2">
                        <select
                          className="form-select form-select-sm w-auto"
                          aria-label="Ambiance Studio"
                          value={hdriId}
                          onChange={(e) => setHdriId(e.target.value)}
                        >
                          {HDRI_LIST.map((h) => (
                            <option key={h.id} value={h.id}>{h.name}</option>
                          ))}
                        </select>
                        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => selectNeighbor(-1)} aria-label="Précédente">
                          <i className="bi bi-chevron-left" />
                        </button>
                        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => selectNeighbor(1)} aria-label="Suivante">
                          <i className="bi bi-chevron-right" />
                        </button>
                      </div>
                    </div>

                    <div className="d-flex flex-wrap gap-2 mt-3">
                      <span className={`badge ${FORMAT_META[selected.format].badge}`}>{FORMAT_META[selected.format].label}</span>
                      <span className="badge text-bg-light border">{CATEGORY_LABELS[selected.category]}</span>
                      <span className="badge text-bg-light border">{selected.creator}</span>
                      <span className="badge text-bg-light border">{selected.sizeMB} Mo</span>
                      <span className="badge text-bg-light border">{selected.trayCount} tray</span>
                      <span className="badge text-bg-light border">{selected.packageCount} CC .package</span>
                      {selected.glbUrl && (
                        <span className="badge text-bg-primary">
                          3D · {selected.ccMatched ?? 0} CC / {selected.baseMatched ?? 0} jeu
                          {(selected.ccMissing ?? 0) > 0 ? ` / ${selected.ccMissing} manq.` : ''}
                        </span>
                      )}
                      {selected.nestedArchiveCount > 0 && (
                        <span className="badge text-bg-secondary">{selected.nestedArchiveCount} archive imbriquée</span>
                      )}
                    </div>

                    <dl className="row small mb-0 mt-3">
                      <dt className="col-sm-3 text-body-secondary">Fichier</dt>
                      <dd className="col-sm-9 mb-1"><code className="text-break">{selected.relativePath}</code></dd>
                      {selected.error && (
                        <>
                          <dt className="col-sm-3 text-danger">Erreur</dt>
                          <dd className="col-sm-9 mb-0 text-danger">{selected.error}</dd>
                        </>
                      )}
                    </dl>
                  </div>
                </div>
              ) : (
                <div className="card shadow-sm border-0 p-5 text-center text-body-secondary">
                  Aucune archive ne correspond aux filtres actifs.
                </div>
              )}
            </div>

            {/* Right column: Filters & list */}
            <div className="col-lg-5">
              <div className="card shadow-sm border-0">
                <div className="card-body d-flex flex-column gap-2">
                  <input
                    type="search"
                    className="form-control form-control-sm"
                    placeholder="Rechercher un nom ou créateur…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <div className="row g-2">
                    <div className="col-4">
                      <select
                        className="form-select form-select-sm"
                        aria-label="Filtrer par statut"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                      >
                        <option value="all">Tous ({counts.total})</option>
                        <option value="fav">Fav ({counts.fav})</option>
                        <option value="delete">À supprimer ({counts.del})</option>
                        <option value="none">Non triés ({counts.none})</option>
                      </select>
                    </div>
                    <div className="col-4">
                      <select
                        className="form-select form-select-sm"
                        aria-label="Filtrer par catégorie"
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
                      >
                        <option value="all">Toutes cat.</option>
                        <option value="french">Françaises</option>
                        <option value="bi_lesbian">Bi / Lesb. / Queer</option>
                        <option value="international">Internationales</option>
                      </select>
                    </div>
                    <div className="col-4">
                      <select
                        className="form-select form-select-sm"
                        aria-label="Filtrer par format"
                        value={formatFilter}
                        onChange={(e) => setFormatFilter(e.target.value as FormatFilter)}
                      >
                        <option value="all">Tous formats</option>
                        <option value="sims4_full">Sims 4 complet</option>
                        <option value="sims4_tray_only">Tray seul</option>
                        <option value="cc_only">CC seul</option>
                        <option value="sims2">Sims 2</option>
                      </select>
                    </div>
                  </div>

                  <div className="list-group list-group-flush overflow-auto mt-1" style={{ maxHeight: '62vh' }}>
                    {filtered.map((it) => {
                      const st = getStatus(it.id);
                      const isActive = selected?.id === it.id;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => setSelectedId(it.id)}
                          className={`list-group-item list-group-item-action d-flex align-items-center gap-2 px-2 py-2 ${isActive ? 'active' : ''}`}
                        >
                          {it.thumbnail ? (
                            <img
                              src={it.thumbnail}
                              alt=""
                              className="rounded object-fit-cover flex-shrink-0"
                              style={{ width: 42, height: 42 }}
                            />
                          ) : (
                            <div
                              className="rounded bg-secondary-subtle text-secondary d-flex align-items-center justify-content-center flex-shrink-0"
                              style={{ width: 42, height: 42 }}
                            >
                              <i className="bi bi-person" />
                            </div>
                          )}
                          <div className="flex-grow-1 text-start min-w-0">
                            <div className="fw-medium text-truncate small">{it.name}</div>
                            <div className={`small text-truncate ${isActive ? 'text-white-50' : 'text-body-secondary'}`}>
                              {it.creator} · {it.sizeMB} Mo · {it.packageCount} CC
                            </div>
                          </div>
                          <div className="d-flex flex-column align-items-end gap-1 flex-shrink-0">
                            <span className={`badge ${FORMAT_META[it.format].badge}`}>{it.format === 'sims2' ? 'S2' : it.format === 'sims4_full' ? 'S4' : it.format === 'cc_only' ? 'CC' : 'Tray'}</span>
                            {st === 'fav' && <i className="bi bi-heart-fill text-danger small" aria-label="Favorite" />}
                            {st === 'delete' && <i className="bi bi-trash3-fill text-warning small" aria-label="À supprimer" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
