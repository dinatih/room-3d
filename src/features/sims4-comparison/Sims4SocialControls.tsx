import type { SimId } from '../scene/sims4/autonomy/simInfo';
import type { SimsActivity } from '../scene/sims4/autonomy/activity';
import type { SimsDanceTempo, SimsSocialDecision, SimsSocialInteraction } from '../scene/sims4/interactions/social';

export function Sims4KissNGrindDanceControls({ dance, disabled, label, onDecision }: {
  dance: NonNullable<SimsActivity['kissNGrindDance']>;
  disabled: boolean;
  label: (id: SimId) => string;
  onDecision: (decision: SimsSocialDecision) => void;
}) {
  const decide = (action: 'accept' | 'decline' | 'finish') => onDecision({ type: 'kissNGrind', host: dance.host, action });
  return <fieldset className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2" disabled={disabled}>
    <legend className="small fw-semibold mb-1">Danse en duo</legend>
    {dance.phase === 'invited' ? <>
      <div>{label(dance.host)} invite {label(dance.guest)} à danser.</div>
      <div className="d-flex flex-wrap gap-1 mt-1">
        <button className="btn btn-sm btn-outline-secondary" onClick={() => decide('accept')}>Accepter la danse</button>
        <button className="btn btn-sm btn-outline-secondary" onClick={() => decide('decline')}>Décliner</button>
      </div>
    </> : dance.phase === 'finishing' ? <div role="status">La danse se termine.</div>
      : <button className="btn btn-sm btn-outline-secondary" onClick={() => decide('finish')}>Terminer la danse</button>}
  </fieldset>;
}

export function Sims4SocialControls({ interaction, disabled, label, onDecision }: {
  interaction?: SimsSocialInteraction;
  disabled: boolean;
  label: (id: SimId) => string;
  onDecision: (decision: SimsSocialDecision) => void;
}) {
  return <>
    {interaction?.kind === 'mutualMassage' && <fieldset className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2" disabled={disabled}>
      <legend className="small fw-semibold mb-1">Massage à tour de rôle</legend>
      <div role="status">{label(interaction.receiver)} reçoit le massage.</div>
      <div className="d-flex flex-wrap gap-1 mt-1">
        <button className="btn btn-sm btn-outline-secondary" onClick={() => onDecision({ type: 'massage', action: 'swap' })}>Échanger les rôles</button>
        <button className="btn btn-sm btn-outline-secondary" onClick={() => onDecision({ type: 'massage', action: 'extend' })}>Prolonger</button>
        <button className="btn btn-sm btn-outline-secondary" onClick={() => onDecision({ type: 'massage', action: 'finish' })}>Terminer le massage</button>
      </div>
    </fieldset>}
    {interaction?.kind === 'danceTogether' && <fieldset className="border border-secondary-subtle bg-white bg-opacity-25 rounded p-2" disabled={disabled}>
      <legend className="small fw-semibold mb-1">{interaction.accepted ? 'Danse à deux' : 'Invitation à danser'}</legend>
      {interaction.accepted ? <label className="d-grid gap-1">Tempo
        <select className="form-select form-select-sm" value={interaction.tempo}
          onChange={event => onDecision({ type: 'dance', action: 'tempo', tempo: event.target.value as SimsDanceTempo })}>
          <option value="slow">Lent</option><option value="normal">Normal</option><option value="fast">Rapide</option>
        </select>
      </label> : <>
        <div>{label(interaction.host)} tend la main à {label(interaction.guest)}.</div>
        <div className="d-flex gap-1 mt-1">
          <button className="btn btn-sm btn-outline-secondary" onClick={() => onDecision({ type: 'dance', action: 'accept' })}>Accepter la danse</button>
          <button className="btn btn-sm btn-outline-secondary" onClick={() => onDecision({ type: 'dance', action: 'decline' })}>Décliner</button>
        </div>
      </>}
    </fieldset>}
  </>;
}
