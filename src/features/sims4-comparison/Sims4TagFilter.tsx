import { useMemo, useState } from 'react';
import { SIMS4_OBJECT_TAG_ORDER, SIMS4_TAG_META, SIMS4_TAG_ORDER, type Sims4TagId } from './sims4Tags';

export interface Sims4TagFilterProps {
  selectedTags: readonly Sims4TagId[];
  counts: Record<Sims4TagId, number>;
  onToggleTag: (tag: Sims4TagId) => void;
  onClear: () => void;
}

function TagButton({
  tagId,
  isSelected,
  count,
  onToggle,
}: {
  tagId: Sims4TagId;
  isSelected: boolean;
  count: number;
  onToggle: (tag: Sims4TagId) => void;
}) {
  const meta = SIMS4_TAG_META[tagId];
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      title={`${meta.label} — ${meta.description}`}
      disabled={!isSelected && count === 0}
      className={`btn btn-sm py-0 px-1 d-inline-flex align-items-center gap-1 ${
        isSelected ? meta.activeButtonClass : meta.inactiveButtonClass
      }`}
      onClick={() => onToggle(tagId)}
    >
      <i className={`bi ${meta.icon}`} aria-hidden="true" />
      <span>{meta.shortLabel}</span>
      <span className={`badge rounded-pill px-1 ${isSelected ? 'text-bg-light text-dark' : 'bg-secondary-subtle text-dark'}`}>
        {count}
      </span>
    </button>
  );
}

export function Sims4TagFilter({
  selectedTags,
  counts,
  onToggleTag,
  onClear,
}: Sims4TagFilterProps) {
  const [objectQuery, setObjectQuery] = useState('');
  const selectedObjectTags = selectedTags.filter((tagId) => tagId.startsWith('obj_'));
  const normalizedQuery = objectQuery.trim().toLowerCase();

  const visibleObjectTags = useMemo(() => {
    return SIMS4_OBJECT_TAG_ORDER
      .filter((tagId) => {
        const isSelected = selectedTags.includes(tagId);
        const count = counts[tagId] ?? 0;
        if (!isSelected && count === 0) return false;
        if (!normalizedQuery) return true;
        const meta = SIMS4_TAG_META[tagId];
        return (
          meta.label.toLowerCase().includes(normalizedQuery) ||
          meta.shortLabel.toLowerCase().includes(normalizedQuery) ||
          meta.description.toLowerCase().includes(normalizedQuery) ||
          tagId.toLowerCase().includes(normalizedQuery)
        );
      })
      .sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
  }, [counts, normalizedQuery, selectedTags]);

  const availableObjectCount = useMemo(
    () => SIMS4_OBJECT_TAG_ORDER.filter((tagId) => (counts[tagId] ?? 0) > 0 || selectedTags.includes(tagId)).length,
    [counts, selectedTags],
  );

  return (
    <div className="d-flex flex-column gap-1">
      <div className="d-flex flex-wrap gap-1 align-items-center" role="group" aria-label="Tags de clips">
        {SIMS4_TAG_ORDER.map((tagId) => (
          <TagButton
            key={tagId}
            tagId={tagId}
            isSelected={selectedTags.includes(tagId)}
            count={counts[tagId]}
            onToggle={onToggleTag}
          />
        ))}
        {selectedObjectTags.map((tagId) => (
          <TagButton
            key={`sel-${tagId}`}
            tagId={tagId}
            isSelected
            count={counts[tagId]}
            onToggle={onToggleTag}
          />
        ))}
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

      {availableObjectCount > 0 && (
        <details className="small border rounded p-2 bg-light">
          <summary className="fw-semibold text-secondary">
            Tags d’objets ({availableObjectCount})
            {selectedObjectTags.length > 0 && (
              <span className="badge text-bg-primary ms-1">{selectedObjectTags.length} actif(s)</span>
            )}
          </summary>
          <div className="d-flex flex-column gap-2 mt-2">
            <input
              type="search"
              className="form-control form-control-sm"
              placeholder="Filtrer un objet (assiette, bol, brosse, verre…)"
              value={objectQuery}
              onChange={(event) => setObjectQuery(event.target.value)}
            />
            <div className="d-flex flex-wrap gap-1 align-items-center" role="group" aria-label="Tags d’objets">
              {visibleObjectTags.map((tagId) => (
                <TagButton
                  key={tagId}
                  tagId={tagId}
                  isSelected={selectedTags.includes(tagId)}
                  count={counts[tagId]}
                  onToggle={onToggleTag}
                />
              ))}
              {visibleObjectTags.length === 0 && (
                <span className="text-secondary small">Aucun objet correspondant.</span>
              )}
            </div>
          </div>
        </details>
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
