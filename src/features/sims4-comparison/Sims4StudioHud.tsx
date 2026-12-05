import { useState } from 'react';
import { Sims4LaraEditor } from './Sims4LaraEditor';
import type { Sims4LaraLook } from './sims4Lara';
import type { SimsaStatus } from '../scene/character/Simsa';
import { cameraState } from '../scene/cameraState';
import { useSceneStore } from '../scene/store/useSceneStore';
import type { HugControls } from './sims4Hug';

const STATUS_LABELS: Record<SimsaStatus, string> = {
  loading: 'Préparation de la ronde',
  walking: 'En marche',
  waiting: 'À l’arrêt',
  blocked: 'Trajet bloqué',
  'sitting-down': 'S’assoit',
  seated: 'Assise',
  'standing-up': 'Se relève',
  meeting: 'Lara Sim rejoint Simsa',
  'meeting-blocked': 'Le trajet de Lara Sim est bloqué',
  hugging: 'Câlin au jardin',
  'opening-cabinet': 'Ouvre le placard',
  'taking-cup': 'Prend la tasse',
  drinking: 'Boit',
  'putting-cup-back': 'Range la tasse',
  'closing-cabinet': 'Ferme le placard',
  'lying-down': 'Se couche',
  sleeping: 'Dort',
  'waking-up': 'Se lève du lit',
};

export function Sims4StudioHud({ status, hugPending, laraLook, onLaraLook, onHug, onClose, hugControls, onHugControls }: {
  status: SimsaStatus;
  hugPending: boolean;
  laraLook: Sims4LaraLook;
  onLaraLook: (look: Sims4LaraLook, path: string) => void;
  onHug: () => void;
  onClose: () => void;
  hugControls: HugControls;
  onHugControls: (controls: HugControls) => void;
}) {
  const [editing, setEditing] = useState(false);
  const busy = hugPending || status === 'loading' || status === 'hugging';
  const followed = useSceneStore(state => state.cameraMode === 'follow' ? state.cameraTarget : null);
  return (
    <div
      className="position-fixed bottom-0 start-0 m-2 p-2 bg-dark bg-opacity-75 text-light rounded border border-secondary shadow d-flex flex-wrap align-items-center gap-2 small"
      style={{ zIndex: 9998 }}
    >
      <strong>Simsa et Lara Sim</strong>
      <span>Simsa · {STATUS_LABELS[status]}</span>
      {([['simsa', 'Simsa'], ['lara-sim', 'Lara Sim']] as const).map(([id, label]) => (
        <button key={id} type="button" className={`btn btn-sm ${followed === id ? 'btn-primary' : 'btn-outline-light'}`}
          disabled={status === 'loading'} aria-pressed={followed === id} onClick={() => {
            if (followed === id) document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
            else if (cameraState.animalViews[id]) document.dispatchEvent(new CustomEvent('camera-subject', { detail: id }));
          }}>Suivre {label}</button>
      ))}
      <button type="button" className="btn btn-sm btn-outline-light" onClick={onHug} disabled={editing || status === 'loading' || status === 'hugging'}>
        {hugPending ? 'Annuler le rendez-vous' : 'Câlin au jardin'}
      </button>
      <button type="button" className="btn btn-sm btn-outline-info" aria-expanded={hugControls.showContacts}
        onClick={() => onHugControls({ ...hugControls, showContacts: !hugControls.showContacts })}>Contacts du câlin</button>
      {hugControls.showContacts && <>
        <span><span className="text-info">Poignets</span> · <span className="text-warning">Cibles</span></span>
        <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={hugControls.ik}
          onClick={() => onHugControls({ ...hugControls, ik: !hugControls.ik })}>IK du câlin</button>
      </>}
      {status === 'hugging' && <button type="button" className="btn btn-sm btn-outline-light"
        onClick={() => onHugControls({ ...hugControls, paused: !hugControls.paused })}>
        {hugControls.paused ? 'Reprendre le câlin' : 'Mettre le câlin en pause'}
      </button>}
      <a className="btn btn-sm btn-outline-success" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
        Comparateur
      </a>
      <button type="button" className="btn btn-sm btn-outline-light" onClick={() => setEditing(!editing)} disabled={busy} aria-expanded={editing}>
        Personnaliser Lara Sim
      </button>
      <button type="button" className="btn btn-sm btn-outline-danger" onClick={onClose} aria-label="Masquer Simsa et Lara Sim" title="Masquer Simsa et Lara Sim">
        <i className="bi bi-x-lg" aria-hidden="true" />
      </button>
      {editing && <Sims4LaraEditor look={laraLook} disabled={busy} onClose={() => setEditing(false)} onApply={(look, path) => {
        onLaraLook(look, path);
        setEditing(false);
      }} />}
    </div>
  );
}
