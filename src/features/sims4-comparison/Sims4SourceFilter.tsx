export interface Sims4SourceOption {
  name: string;
  count: number;
}

export function Sims4SourceFilter({ sources, totalCount, value, onChange }: {
  sources: Sims4SourceOption[];
  totalCount?: number;
  value: string;
  onChange: (source: string) => void;
}) {
  const total = totalCount ?? sources.reduce((sum, s) => sum + s.count, 0);
  return (
    <label className="form-label small mb-0">
      Source des animations
      <select className="form-select form-select-sm" value={value}
        onChange={event => onChange(event.target.value)}>
        <option value="all">Toutes les sources ({total.toLocaleString('fr-FR')})</option>
        {sources.map(({ name, count }) => (
          <option key={name} value={name}>{name} ({count.toLocaleString('fr-FR')})</option>
        ))}
      </select>
    </label>
  );
}
