import { SIMS_LABELS } from '../scene/sims4/autonomy/simInfo';
import { HOUSEHOLD_CLEANING_LEAD } from '../scene/sims4/autonomy/household';
import { SIMS_DAY_MINUTES, type SimsDayReportData } from '../scene/sims4/autonomy/dayReport';

const cleaningShare = (cleanings: Record<string, number>) => {
  const total = Object.values(cleanings).reduce((sum, count) => sum + count, 0);
  const lead = cleanings[HOUSEHOLD_CLEANING_LEAD] ?? 0;
  return { lead, total, pct: total > 0 ? Math.round((lead / total) * 100) : 0 };
};

export function SimsDayReport({ report }: { report: SimsDayReportData }) {
  const { lead, total, pct } = cleaningShare(report.cleanings);
  return <div className="small" aria-label="Bilan de simulation">
    <div>{Math.floor(report.minutes)} / {SIMS_DAY_MINUTES} min simulées · {report.meals} repas partagés · {report.abandoned} trajets abandonnés</div>
    <div>Ménage · {total} tâches ({SIMS_LABELS[HOUSEHOLD_CLEANING_LEAD]} : {lead}, {pct}%)</div>
    {Object.entries(SIMS_LABELS).map(([id, label]) => <div key={id}>{label} · {Math.round(report.waits[id] ?? 0)} min d’attente · {report.cleanings[id] ?? 0} ménages</div>)}
    {Object.entries(report.furniture).sort((a, b) => b[1] - a[1]).map(([label, minutes]) =>
      <div key={label}>{label} · {Math.round(minutes)} min de saturation</div>)}
  </div>;
}

export function SimsDayComparison({ name, dry, rain }: { name: string; dry: SimsDayReportData; rain: SimsDayReportData }) {
  const furniture = [...new Set([...Object.keys(dry.furniture), ...Object.keys(rain.furniture)])].sort();
  const dryShare = cleaningShare(dry.cleanings);
  const rainShare = cleaningShare(rain.cleanings);
  const row = (label: string, a: number, b: number) => {
    const dry = Math.round(a), rain = Math.round(b);
    const difference = rain - dry;
    return <tr key={label}><th scope="row">{label}</th><td>{dry}</td><td>{rain}</td><td>{difference > 0 ? '+' : ''}{difference}</td></tr>;
  };
  return <div className="table-responsive">
    <table className="table table-sm align-middle mb-0">
      <caption className="caption-top text-muted">« {name} » · 24 h par essai à ×10</caption>
      <thead><tr><th scope="col">Mesure</th><th scope="col">Temps sec</th><th scope="col">Pluie</th><th scope="col">Écart</th></tr></thead>
      <tbody>
        {row('Repas partagés', dry.meals, rain.meals)}
        {row('Trajets abandonnés', dry.abandoned, rain.abandoned)}
        {row('Tâches de ménage (total)', dryShare.total, rainShare.total)}
        {row(`Part ménage ${SIMS_LABELS[HOUSEHOLD_CLEANING_LEAD]} (%)`, dryShare.pct, rainShare.pct)}
        <tr><th colSpan={4}>Ménage par Sim (tâches)</th></tr>
        {Object.entries(SIMS_LABELS).map(([id, label]) => row(label, dry.cleanings[id] ?? 0, rain.cleanings[id] ?? 0))}
        <tr><th colSpan={4}>Attente par Sim (min)</th></tr>
        {Object.entries(SIMS_LABELS).map(([id, label]) => row(label, dry.waits[id] ?? 0, rain.waits[id] ?? 0))}
        <tr><th colSpan={4}>Saturation des meubles (min)</th></tr>
        {furniture.length ? furniture.map(label => row(label, dry.furniture[label] ?? 0, rain.furniture[label] ?? 0))
          : <tr><td colSpan={4}>Aucun meuble saturé pendant les deux essais</td></tr>}
      </tbody>
    </table>
    <p className="small mt-1 mb-0">Écarts observés sur cette paire d’essais, calculés pluie moins temps sec.</p>
  </div>;
}
