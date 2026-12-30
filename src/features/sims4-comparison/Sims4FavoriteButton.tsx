export interface Sims4FavoriteButtonProps {
  active: boolean;
  onToggle: () => void;
  label?: string;
  shortcut?: string;
  className?: string;
  disabled?: boolean;
}

interface Sims4MarkButtonProps extends Sims4FavoriteButtonProps {
  activeIcon: string;
  inactiveIcon: string;
  activeClass: string;
  activeTitle: string;
  inactiveTitle: string;
  activeAriaWithLabel: (label: string) => string;
  inactiveAriaWithLabel: (label: string) => string;
}

function Sims4MarkButton({
  active,
  onToggle,
  label,
  shortcut,
  className,
  disabled = false,
  activeIcon,
  inactiveIcon,
  activeClass,
  activeTitle,
  inactiveTitle,
  activeAriaWithLabel,
  inactiveAriaWithLabel,
}: Sims4MarkButtonProps) {
  const actionLabel = active
    ? (label ? activeAriaWithLabel(label) : activeTitle)
    : (label ? inactiveAriaWithLabel(label) : inactiveTitle);
  const titleBase = active ? activeTitle : inactiveTitle;
  const title = shortcut ? `${titleBase} (${shortcut})` : titleBase;

  return (
    <button
      type="button"
      className={className ?? `btn ${active ? activeClass : 'btn-outline-secondary'}`}
      aria-pressed={active}
      aria-label={actionLabel}
      title={title}
      disabled={disabled}
      onClick={onToggle}
    >
      <i className={`bi ${active ? activeIcon : inactiveIcon}`} aria-hidden="true" />
    </button>
  );
}

/** Simple star toggle button for Sims 4 animation favorites. */
export function Sims4FavoriteButton(props: Sims4FavoriteButtonProps) {
  return (
    <Sims4MarkButton
      {...props}
      activeIcon="bi-star-fill"
      inactiveIcon="bi-star"
      activeClass="btn-warning text-dark"
      activeTitle="Retirer des favoris"
      inactiveTitle="Ajouter aux favoris"
      activeAriaWithLabel={(label) => `Retirer ${label} des favoris`}
      inactiveAriaWithLabel={(label) => `Ajouter ${label} aux favoris`}
    />
  );
}

/** Simple trash toggle button to mark Sims 4 animations as "To delete". */
export function Sims4ToDeleteButton(props: Sims4FavoriteButtonProps) {
  return (
    <Sims4MarkButton
      {...props}
      activeIcon="bi-trash-fill"
      inactiveIcon="bi-trash"
      activeClass="btn-danger"
      activeTitle="Retirer de « To delete »"
      inactiveTitle="Marquer « To delete »"
      activeAriaWithLabel={(label) => `Retirer ${label} de « To delete »`}
      inactiveAriaWithLabel={(label) => `Marquer ${label} « To delete »`}
    />
  );
}

/** Simple warning toggle button to mark Sims 4 animations as having an anomaly. */
export function Sims4AnomalyButton(props: Sims4FavoriteButtonProps) {
  return (
    <Sims4MarkButton
      {...props}
      activeIcon="bi-exclamation-triangle-fill"
      inactiveIcon="bi-exclamation-triangle"
      activeClass="btn-warning text-dark"
      activeTitle="Retirer le marqueur « Anomalie »"
      inactiveTitle="Marquer « Anomalie »"
      activeAriaWithLabel={(label) => `Retirer le marqueur « Anomalie » de ${label}`}
      inactiveAriaWithLabel={(label) => `Marquer ${label} « Anomalie »`}
    />
  );
}
