export function Sims4SourceFilter({ sources, value, onChange }: {
  sources: string[];
  value: string;
  onChange: (source: string) => void;
}) {
  return (
    <label className="form-label small mb-0">
      Source des animations
      <select className="form-select form-select-sm" value={value}
        onChange={event => onChange(event.target.value)}>
        <option value="all">Toutes les sources</option>
        {sources.map(source => <option key={source} value={source}>{source}</option>)}
      </select>
    </label>
  );
}
