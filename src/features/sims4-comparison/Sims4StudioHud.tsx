import { useState } from 'react';
import { Sims4LaraEditor } from './Sims4LaraEditor';
import type { Sims4LaraLook } from './sims4Lara';
import type { SimsaStatus } from '../scene/character/Simsa';
import { cameraState } from '../scene/cameraState';
import { useSceneStore } from '../scene/store/useSceneStore';
import type { HugControls } from './sims4Hug';
import { SIMS_COMMANDS, type SimsActor, type SimsCommand, type SimsCommands } from '../scene/character/simsaCommands';
import { NEEDS, type Need, type Needs } from '../scene/character/simsaLife';
import './Sims4StudioHud.scss';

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
  cookMeal: 'Fait cuire le repas au four',
  prepare: 'Prépare les ingrédients',
  eat: 'Mange à table',
  tableTalk: 'Discute à table',
  tableListen: 'Écoute à table',
  bath: 'Prend un bain',
  cleanSink: 'Nettoie l’évier ou le lavabo',
  cleanBasin: 'Nettoie le lavabo',
  cleanCounter: 'Nettoie le plan de travail',
  oven: 'Utilise le four',
  freezer: 'Ouvre le congélateur',
  fridge: 'Utilise le réfrigérateur',
  mirror: 'Se coiffe devant le miroir',
  lounge: 'Se détend sur le canapé Est',
  loungeDrink: 'Boit sur le canapé Est',
  nap: 'Fait une sieste sur le canapé Est',
  sunbathe: 'Prend le soleil sur le canapé Est',
  teeth: 'Se brosse les dents',
  toilet: 'Aux toilettes',
  flush: 'Tire la chasse',
  hands: 'Se lave les mains',
  shower: 'Prend une douche',
  dishes: 'Fait la vaisselle',
};

export function Sims4StudioHud({ status, hugPending, laraLook, onLaraLook, onHug, onClose, hugControls, onHugControls, commands, onCommand, onCancelCommand, needs }: {
  status: SimsaStatus;
  hugPending: boolean;
  laraLook: Sims4LaraLook;
  onLaraLook: (look: Sims4LaraLook, path: string) => void;
  onHug: () => void;
  onClose: () => void;
  commands: SimsCommands;
  needs: Partial<Record<SimsActor, Needs>>;
  onCancelCommand: (actor: SimsActor) => void;
  onCommand: (actor: SimsActor, command: SimsCommand) => void;
  hugControls: HugControls;
  onHugControls: (controls: HugControls) => void;
}) {
  const commandLabels = { waiting: 'en attente', running: 'en cours', cancelling: 'annulation en cours',
    cancelled: 'annulé', done: 'terminé' };
  const [editing, setEditing] = useState(false);
  const busy = hugPending || status === 'loading' || status === 'hugging';
  const followed = useSceneStore(state => state.cameraMode === 'follow' ? state.cameraTarget : null);
  return (
    <section
      className="sims4-studio-hud position-fixed start-0 m-2 p-2 bg-dark bg-opacity-75 text-light rounded border border-secondary shadow d-grid gap-2 small overflow-auto"
      aria-label="Commandes de Simsa et Lara Sim"
    >
      <header className="d-flex align-items-start justify-content-between gap-2">
        <div>
          <strong>Simsa et Lara Sim</strong>
          <div className="text-light opacity-75">{STATUS_LABELS[status]}</div>
        </div>
        <button type="button" className="btn-close btn-close-white" onClick={onClose} aria-label="Masquer Simsa et Lara Sim" title="Masquer Simsa et Lara Sim" />
      </header>
      <div className="btn-group btn-group-sm" role="group" aria-label="Suivi caméra">
        {([['simsa', 'Simsa'], ['lara-sim', 'Lara Sim']] as const).map(([id, label]) => (
          <button key={id} type="button" className={`btn ${followed === id ? 'btn-light' : 'btn-outline-light'}`}
            disabled={status === 'loading'} aria-pressed={followed === id} onClick={() => {
              if (followed === id) document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
              else if (cameraState.animalViews[id]) document.dispatchEvent(new CustomEvent('camera-subject', { detail: id }));
            }}>Suivre {label}</button>
        ))}
      </div>
      <button type="button" className="btn btn-sm btn-outline-light" onClick={onHug} disabled={editing || status === 'loading' || status === 'hugging'}>
        {hugPending ? 'Annuler le rendez-vous' : 'Câlin au jardin'}
      </button>
      {status === 'hugging' && <button type="button" className="btn btn-sm btn-outline-light"
        onClick={() => onHugControls({ ...hugControls, paused: !hugControls.paused })}>
        {hugControls.paused ? 'Reprendre le câlin' : 'Mettre le câlin en pause'}
      </button>}
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Actions à la demande</summary>
        <div className="d-grid gap-2 mt-2">
          {([['simsa', 'Simsa'], ['lara-sim', 'Lara Sim']] as const).map(([id, label]) => (
            <div key={id} className="d-flex flex-wrap gap-1 align-items-center" role="group" aria-label={label}>
              <span className="me-auto">{label}</span>
              {(Object.entries(SIMS_COMMANDS) as [SimsCommand, string][]).map(([command, title]) => (
                <button key={command} type="button" className="btn btn-sm btn-outline-light"
                  aria-label={`${title} pour ${label}`} disabled={status === 'loading' || commands[id]?.phase === 'running' || commands[id]?.phase === 'cancelling'
                    || (commands[id]?.phase === 'waiting' && commands[id]?.command === command)}
                  onClick={() => onCommand(id, command)}>{title}</button>
              ))}
              {commands[id] && <div className="d-flex align-items-center gap-2 w-100">
                <small className="text-info" role="status">{SIMS_COMMANDS[commands[id].command]} · {commandLabels[commands[id].phase]}</small>
                {['waiting', 'running'].includes(commands[id].phase) && <button type="button" className="btn btn-sm btn-outline-light"
                  onClick={() => onCancelCommand(id)} aria-label={`Annuler la commande pour ${label}`}>Annuler</button>}
              </div>}
            </div>
          ))}
        </div>
      </details>
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Besoins</summary>
        <div className="row g-2 mt-1">
          {([['simsa', 'Simsa'], ['lara-sim', 'Lara Sim']] as const).map(([id, label]) => (
            <div className="col-6" key={id}>
              <strong>{label}</strong>
              {(Object.keys(NEEDS) as Need[]).map(need => {
                const value = Math.round((needs[id]?.[need] ?? 0) * 100);
                return <div key={need} className="d-flex justify-content-between gap-1">
                  <span>{NEEDS[need].label}</span><span>{value} %</span>
                </div>;
              })}
            </div>
          ))}
        </div>
      </details>
      <details className="border-top border-secondary pt-2" onToggle={event => {
        if (!event.currentTarget.open) setEditing(false);
      }}>
        <summary className="text-light user-select-none">Options</summary>
        <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
          <button type="button" className={`btn btn-sm ${hugControls.showContacts ? 'btn-info' : 'btn-outline-info'}`}
            aria-pressed={hugControls.showContacts}
            onClick={() => onHugControls({ ...hugControls, showContacts: !hugControls.showContacts })}>Contacts du câlin</button>
          {hugControls.showContacts && <>
            <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={hugControls.ik}
              onClick={() => onHugControls({ ...hugControls, ik: !hugControls.ik })}>IK du câlin</button>
            <div className="w-100"><span className="text-info">Poignets</span> · <span className="text-warning">Cibles</span></div>
          </>}
          <button type="button" className="btn btn-sm btn-outline-light" onClick={() => setEditing(!editing)} disabled={busy} aria-expanded={editing}>
            Personnaliser Lara Sim
          </button>
          <a className="btn btn-sm btn-outline-light" href="/sims4-comparison.html" target="_blank" rel="noopener noreferrer">
            Comparateur
          </a>
          {editing && <Sims4LaraEditor look={laraLook} disabled={busy} onClose={() => setEditing(false)} onApply={(look, path) => {
            onLaraLook(look, path);
            setEditing(false);
          }} />}
        </div>
      </details>
    </section>
  );
}
