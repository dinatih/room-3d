import { SIMS4_TAG_META, SIMS4_TAG_ORDER, type Sims4TagId } from './sims4Tags';

export interface Sims4TagFilterProps {
  selectedTags: readonly Sims4TagId[];
  counts: Record<Sims4TagId, number>;
  onToggleTag: (tag: Sims4TagId) => void;
  onClear: () => void;
}

export function Sims4TagFilter({
  selectedTags,
  counts,
  onToggleTag,
  onClear,
}: Sims4TagFilterProps) {
  return (
    <div className="d-flex flex-wrap gap-1 align-items-center" role="group" aria-label="Tags d’animations">
      {SIMS4_TAG_ORDER.map((tagId) => {
        const meta = SIMS4_TAG_META[tagId];
        const isSelected = selectedTags.includes(tagId);
        const count = counts[tagId];
        return (
          <button
            key={tagId}
            type="button"
            aria-pressed={isSelected}
            title={`${meta.label} — ${meta.description}`}
            disabled={!isSelected && count === 0}
            className={`btn btn-sm py-0 px-1 d-inline-flex align-items-center gap-1 ${
              isSelected ? meta.activeButtonClass : meta.inactiveButtonClass
            }`}
            onClick={() => onToggleTag(tagId)}
          >
            <i className={`bi ${meta.icon}`} aria-hidden="true" />
            <span>{meta.shortLabel}</span>
            <span className={`badge rounded-pill px-1 ${isSelected ? 'text-bg-light text-dark' : 'bg-secondary-subtle text-dark'}`}>
              {count}
            </span>
          </button>
        );
      })}
      {selectedTags.length > 0 && (
        <button
          type="button"
          className="btn btn-sm btn-link text-decoration-none py-0 px-1 small"
          onClick={onClear}
        >
          Réinitialiser
        </button>
      )}
    </div>
  );
}

export function Sims4ClipRowContent({
  label,
  duration,
  tags,
  category,
  hasObject = false,
  active,
  monospace = false,
}: {
  label: string;
  duration: number;
  tags: readonly Sims4TagId[];
  category?: string;
  hasObject?: boolean;
  active: boolean;
  monospace?: boolean;
}) {
  return (
    <>
      <span className="d-flex align-items-center gap-2 w-100 overflow-hidden">
        <span className={`${monospace ? 'font-monospace ' : ''}text-truncate flex-grow-1`} title={label}>
          {label}
        </span>
        <span className={`badge font-monospace flex-shrink-0 ${active ? 'text-bg-warning text-dark' : 'text-bg-dark'}`}>
          {duration.toFixed(2)} s
        </span>
      </span>
      <span className="d-flex align-items-center gap-1 flex-nowrap overflow-hidden w-100 flex-shrink-0">
        {tags.map((tagId) => {
          const meta = SIMS4_TAG_META[tagId];
          return (
            <span
              key={tagId}
              className={`badge lh-sm px-1 text-truncate flex-shrink-0 ${active ? 'text-bg-light text-dark' : meta.badgeClass}`}
              title={`${meta.label} — ${meta.description}`}
            >
              <i className={`bi ${meta.icon} me-1`} aria-hidden="true" />
              {meta.shortLabel}
            </span>
          );
        })}
        {hasObject && (
          <span
            className={`badge lh-sm px-1 flex-shrink-0 ${active ? 'text-bg-success' : 'text-bg-info text-dark'}`}
            title="Objet 3D Sims 4 disponible"
          >
            3D
          </span>
        )}
        {category && (
          <span
            className={`badge lh-sm px-1 text-truncate ${active ? 'border border-light text-light' : 'text-bg-light text-secondary border'}`}
            title={category}
          >
            {category}
          </span>
        )}
      </span>
    </>
  );
}
