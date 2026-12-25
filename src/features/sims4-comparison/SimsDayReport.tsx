import { SIMS_LABELS } from '../scene/sims4/autonomy/simsProfiles';
import { SIMS_DAY_MINUTES, type SimsDayReportData } from '../scene/sims4/autonomy/simsDayReport';

export function SimsDayReport({ report }: { report: SimsDayReportData }) {
  return <div className="small" aria-label="Bilan de simulation">
    <div>{Math.floor(report.minutes)} / {SIMS_DAY_MINUTES} min simulées · {report.meals} repas partagés · {report.abandoned} trajets abandonnés</div>
    {Object.entries(SIMS_LABELS).map(([id, label]) => <div key={id}>{label} · {Math.round(report.waits[id] ?? 0)} min d’attente</div>)}
    {Object.entries(report.furniture).sort((a, b) => b[1] - a[1]).map(([label, minutes]) =>
      <div key={label}>{label} · {Math.round(minutes)} min de saturation</div>)}
  </div>;
}

export function SimsDayComparison({ name, dry, rain }: { name: string; dry: SimsDayReportData; rain: SimsDayReportData }) {
  const furniture = [...new Set([...Object.keys(dry.furniture), ...Object.keys(rain.furniture)])].sort();
  const row = (label: string, a: number, b: number) => {
    const dry = Math.round(a), rain = Math.round(b);
    const difference = rain - dry;
    return <tr key={label}><th scope="row">{label}</th><td>{dry}</td><td>{rain}</td><td>{difference > 0 ? '+' : ''}{difference}</td></tr>;
  };
  return <div className="table-responsive">
    <table className="table table-sm table-dark align-middle mb-0">
      <caption className="caption-top text-light">« {name} » · 24 h par essai à ×10</caption>
      <thead><tr><th scope="col">Mesure</th><th scope="col">Temps sec</th><th scope="col">Pluie</th><th scope="col">Écart</th></tr></thead>
      <tbody>
        {row('Repas partagés', dry.meals, rain.meals)}
        {row('Trajets abandonnés', dry.abandoned, rain.abandoned)}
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
