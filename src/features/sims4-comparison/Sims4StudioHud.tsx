import { useState } from 'react';
import { Sims4LaraEditor } from './Sims4LaraEditor';
import type { Sims4LaraLook } from './sims4Lara';
import type { SimsaStatus } from '../scene/character/Simsa';
import { cameraState } from '../scene/cameraState';
import { useSceneStore } from '../scene/store/useSceneStore';
import { isSimsCameraSubject } from '../scene/camera/cameraSubjects';
import type { HugControls } from './sims4Hug';
import { isSimsDuo, SIMS_COMMANDS, type SimsCommand, type SimsCommands, type SimsDuoKind } from '../scene/character/simsaCommands';
import { NEEDS, type Need, type Needs } from '../scene/character/simsaLife';
import { EXTRA_SIMS, SIM_PROFILES, type StudioSimId } from '../scene/character/simsProfiles';
import { editFurnitureOffset, furnitureOffset, FURNITURE_CONTACTS, type FurnitureContact, type FurnitureContacts } from '../scene/character/simsFurnitureContacts';
import { defaultSimsPartner } from '../scene/character/simsDuoScenes';
import './Sims4StudioHud.scss';

const SIMS = [['simsa', 'Simsa'], ['lara-sim', 'Lara Sim'], ...EXTRA_SIMS.map(({ id, label }) => [id, label] as const)] as const;
const DRINK_LABELS = { Bottle: 'Bouteille', Stemmed: 'Verre à pied', Tumbler: 'Verre', TumblerStraw: 'Verre avec paille' };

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

export function Sims4StudioHud({ status, hugPending, laraLook, onLaraLook, onHug, onClose, hugControls, onHugControls, commands, onCommand, onCancelCommand, needs, furnitureContacts, onFurnitureContacts }: {
  status: SimsaStatus;
  hugPending: boolean;
  laraLook: Sims4LaraLook;
  onLaraLook: (look: Sims4LaraLook, path: string) => void;
  onHug: () => void;
  onClose: () => void;
  commands: SimsCommands;
  furnitureContacts: FurnitureContacts;
  onFurnitureContacts: (controls: FurnitureContacts) => void;
  needs: Partial<Record<StudioSimId, Needs>>;
  onCancelCommand: (actor: StudioSimId) => void;
  onCommand: (actor: StudioSimId, command: SimsCommand, partner?: StudioSimId) => void;
  hugControls: HugControls;
  onHugControls: (controls: HugControls) => void;
}) {
  const commandLabels = { waiting: 'en attente', running: 'en cours', cancelling: 'annulation en cours',
    cancelled: 'annulé', done: 'terminé' };
  const [editing, setEditing] = useState(false);
  const [contactClip, setContactClip] = useState<string>();
  const [initiator, setInitiator] = useState<StudioSimId>('simsa');
  const [guest, setGuest] = useState<StudioSimId>('lara-sim');
  const [duoKind, setDuoKind] = useState<SimsDuoKind>('table');
  const busy = hugPending || status === 'loading' || status === 'hugging';
  const followed = useSceneStore(state => state.cameraMode === 'follow' ? state.cameraTarget : null);
  const contactOffset = furnitureOffset(furnitureContacts, furnitureContacts.target, contactClip);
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
        <summary className="text-light user-select-none">Lara Native et mannequin</summary>
        <div className="d-grid gap-1 mt-2">
          {EXTRA_SIMS.map(({ id, label }) => (
            <button type="button" className="btn btn-sm btn-outline-light" key={id} aria-label={`Suivre ${label}`} aria-pressed={followed === id}
              onClick={() => {
                if (followed === id) document.dispatchEvent(new CustomEvent('camera-mode', { detail: 'reset-orbit' }));
                else if (cameraState.animalViews[id]) document.dispatchEvent(new CustomEvent('camera-subject', { detail: id }));
              }}>Suivre {label}</button>
          ))}
        </div>
      </details>
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Contacts des meubles</summary>
        <div className="d-grid gap-2 mt-2">
          <select aria-label="Contact à régler" className="form-select form-select-sm" value={furnitureContacts.target}
            onChange={event => onFurnitureContacts({ ...furnitureContacts, target: event.target.value as FurnitureContact })}>
            {(Object.entries(FURNITURE_CONTACTS) as [FurnitureContact, string][]).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <div className="d-flex flex-wrap gap-1" role="group" aria-label="Portée du calage">
            <button type="button" className={`btn btn-sm ${contactClip ? 'btn-outline-light' : 'btn-light'}`}
              onClick={() => setContactClip(undefined)} aria-pressed={!contactClip}>Par meuble</button>
            <button type="button" className={`btn btn-sm ${contactClip ? 'btn-light' : 'btn-outline-light'}`}
              disabled={status === 'loading'} onClick={() => {
                const subject = cameraState.animalTarget;
                const clip = cameraState.positions[isSimsCameraSubject(subject) ? subject : 'simsa']?.anim;
                if (clip) setContactClip(clip);
              }}>Animation en cours</button>
          </div>
          {contactClip && <small className="text-break" aria-live="polite">{contactClip}</small>}
          <div className="row g-1">
            {['X', 'Y', 'Z'].map((axis, index) => <label key={axis} className="col-4">{axis} (cm)
              <input type="number" step="1" className="form-control form-control-sm"
                value={contactOffset[index]}
                onChange={event => {
                  const value = event.target.valueAsNumber;
                  if (!Number.isFinite(value)) return;
                  const offset = [...contactOffset] as [number, number, number];
                  offset[index] = value;
                  onFurnitureContacts(editFurnitureOffset(furnitureContacts, contactClip, offset));
                }} />
            </label>)}
          </div>
          <div className="d-flex flex-wrap gap-1">
            <button type="button" className="btn btn-sm btn-outline-info" aria-pressed={furnitureContacts.show}
              onClick={() => onFurnitureContacts({ ...furnitureContacts, show: !furnitureContacts.show })}>Repères des meubles</button>
            <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={furnitureContacts.ik}
              onClick={() => onFurnitureContacts({ ...furnitureContacts, ik: !furnitureContacts.ik })}>IK des membres</button>
            <button type="button" className="btn btn-sm btn-outline-light" aria-pressed={furnitureContacts.paused}
              onClick={() => onFurnitureContacts({ ...furnitureContacts, paused: !furnitureContacts.paused })}>
              {furnitureContacts.paused ? 'Reprendre' : 'Figer la pose'}
            </button>
            <button type="button" className="btn btn-sm btn-outline-light" onClick={() =>
              onFurnitureContacts(editFurnitureOffset(furnitureContacts, contactClip))}>Réinitialiser le calage</button>
          </div>
          {furnitureContacts.show && <small><span className="text-info">Contact du Sim</span> · <span className="text-warning">Cible</span></small>}
        </div>
      </details>
      <details className="border-top border-secondary pt-2">
        <summary className="text-light user-select-none">Actions à la demande</summary>
        <div className="d-grid gap-2 mt-2">
          <div className="row g-1">
            <label className="col-6">Initiateur
              <select className="form-select form-select-sm" value={initiator} onChange={event => {
                const id = event.target.value as StudioSimId;
                setInitiator(id);
                if (id === guest) setGuest(defaultSimsPartner[id]);
              }}>
                {SIMS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="col-6">Partenaire
              <select className="form-select form-select-sm" value={guest} onChange={event => setGuest(event.target.value as StudioSimId)}>
                {SIMS.filter(([id]) => id !== initiator).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="col">Scène duo
              <select className="form-select form-select-sm" value={duoKind} onChange={event => setDuoKind(event.target.value as SimsDuoKind)}>
                {(['table', 'hug', 'mealTogether'] as const).map(kind => <option key={kind} value={kind}>{SIMS_COMMANDS[kind]}</option>)}
              </select>
            </label>
            <div className="col-auto align-self-end">
              <button type="button" className="btn btn-sm btn-outline-light" disabled={status === 'loading'
                || ['running', 'cancelling'].includes(commands[initiator]?.phase ?? '')}
                onClick={() => onCommand(initiator, duoKind, guest)}>Lancer le duo</button>
            </div>
          </div>
          {SIMS.map(([id, label]) => (
            <div key={id} className="d-flex flex-wrap gap-1 align-items-center" role="group" aria-label={label}>
              <span className="me-auto">{label}</span>
              {(Object.entries(SIMS_COMMANDS) as [SimsCommand, string][]).filter(([command]) => !isSimsDuo(command)).map(([command, title]) => (
                <button key={command} type="button" className="btn btn-sm btn-outline-light"
                  aria-label={`${title} pour ${label}`} disabled={status === 'loading' || commands[id]?.phase === 'running' || commands[id]?.phase === 'cancelling'
                    || (commands[id]?.phase === 'waiting' && commands[id]?.command === command)}
                  onClick={() => onCommand(id, command)}>{title}</button>
              ))}
              {commands[id] && <div className="d-flex align-items-center gap-2 w-100">
                <small className="text-info" role="status">{SIMS_COMMANDS[commands[id].command]} · {commandLabels[commands[id].phase]}
                  {commands[id].partner && ` · ${SIMS.find(([sim]) => sim === commands[id]?.partner)?.[1]}`}
                </small>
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
          {SIMS.map(([id, label]) => (
            <div className="col-6" key={id}>
              <strong>{label}</strong>
              <div className="text-light opacity-75">Place {SIM_PROFILES[id].seat} · {DRINK_LABELS[SIM_PROFILES[id].drink]}</div>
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
