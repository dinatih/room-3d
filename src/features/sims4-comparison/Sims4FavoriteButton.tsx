export interface Sims4FavoriteButtonProps {
  active: boolean;
  onToggle: () => void;
  label?: string;
  shortcut?: string;
  className?: string;
  disabled?: boolean;
}

/** Simple star toggle button for Sims 4 animation favorites. */
export function Sims4FavoriteButton({
  active,
  onToggle,
  label,
  shortcut,
  className,
  disabled = false,
}: Sims4FavoriteButtonProps) {
  const actionLabel = active
    ? (label ? `Retirer ${label} des favoris` : 'Retirer des favoris')
    : (label ? `Ajouter ${label} aux favoris` : 'Ajouter aux favoris');
  const titleBase = active ? 'Retirer des favoris' : 'Ajouter aux favoris';
  const title = shortcut ? `${titleBase} (${shortcut})` : titleBase;

  return (
    <button
      type="button"
      className={className ?? `btn ${active ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
      aria-pressed={active}
      aria-label={actionLabel}
      title={title}
      disabled={disabled}
      onClick={onToggle}
    >
      <i className={`bi ${active ? 'bi-star-fill' : 'bi-star'}`} aria-hidden="true" />
    </button>
  );
}
