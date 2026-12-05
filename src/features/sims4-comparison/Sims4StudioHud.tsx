import type { SimsaStatus } from '../scene/character/Simsa';

const STATUS_LABELS: Record<SimsaStatus, string> = {
  loading: 'Préparation de la ronde',
  walking: 'En marche',
  waiting: 'À l’arrêt',
  blocked: 'Trajet bloqué',
  'sitting-down': 'S’assoit',
  seated: 'Assise',
  'standing-up': 'Se relève',
};

export function Sims4StudioHud({ status, onClose }: { status: SimsaStatus; onClose: () => void }) {
  return (
    <div
      className="position-fixed bottom-0 start-0 m-2 p-2 bg-dark bg-opacity-75 text-light rounded border border-secondary shadow d-flex flex-wrap align-items-center gap-2 small"
      style={{ zIndex: 9998 }}
    >
      <strong>Simsa</strong>
      <span>{STATUS_LABELS[status]}</span>
      <a className="btn btn-sm btn-outline-success" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
        Comparateur
      </a>
      <button type="button" className="btn btn-sm btn-outline-danger" onClick={onClose} aria-label="Masquer Simsa" title="Masquer Simsa">
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
    </div>
  );
}
