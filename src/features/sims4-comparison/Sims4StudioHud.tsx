import type { SimsaStatus } from '../scene/character/Simsa';

const STATUS_LABELS: Record<SimsaStatus, string> = {
  loading: 'Préparation de la ronde',
  walking: 'En marche',
  waiting: 'À l’arrêt',
  blocked: 'Trajet bloqué',
  'sitting-down': 'S’assoit',
  seated: 'Assise',
  'standing-up': 'Se relève',
  meeting: 'Le mannequin rejoint Simsa',
  'meeting-blocked': 'Le trajet du mannequin est bloqué',
  hugging: 'Câlin au jardin',
};

export function Sims4StudioHud({ status, hugPending, onHug, onClose }: {
  status: SimsaStatus;
  hugPending: boolean;
  onHug: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className="position-fixed bottom-0 start-0 m-2 p-2 bg-dark bg-opacity-75 text-light rounded border border-secondary shadow d-flex flex-wrap align-items-center gap-2 small"
      style={{ zIndex: 9998 }}
    >
      <strong>Simsa</strong>
      <span>{STATUS_LABELS[status]}</span>
      <button type="button" className="btn btn-sm btn-outline-light" onClick={onHug} disabled={status === 'loading' || status === 'hugging'}>
        {hugPending ? 'Annuler le rendez-vous' : 'Câlin au jardin'}
      </button>
      <a className="btn btn-sm btn-outline-success" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
        Comparateur
      </a>
      <button type="button" className="btn btn-sm btn-outline-danger" onClick={onClose} aria-label="Masquer Simsa" title="Masquer Simsa">
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
    </div>
  );
}
