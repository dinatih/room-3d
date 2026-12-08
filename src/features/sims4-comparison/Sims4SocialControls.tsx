import { useState } from 'react';
import { SIMS_LABELS, type StudioSimId } from '../scene/character/simsProfiles';
import { SIMS_HAIRSTYLES, type SimsDanceTempo, type SimsHairChoice, type SimsHairStyle, type SimsSocialDecision, type SimsSocialInteraction } from '../scene/character/simsSocial';
import { fetchSims4Look, SIMS4_LARA_DEFAULT_LOOK, sims4LaraLookPath, type Sims4LaraLook } from './sims4Lara';
import { SIMS4_CLOTHING_INDEX_PATH, type Sims4ClothingIndexJson } from './sims4Types';

export function Sims4SocialControls({ interaction, ready, disabled, recipient, favoriteHair, morph, label, onStyle, onDecision }: {
  interaction?: SimsSocialInteraction;
  ready: boolean;
  disabled: boolean;
  recipient: string;
  favoriteHair: readonly SimsHairStyle[];
  morph: Sims4LaraLook['morph'];
  label: (id: StudioSimId) => string;
  onStyle: (partner: StudioSimId, hair: SimsHairChoice) => void;
  onDecision: (decision: SimsSocialDecision) => void;
}) {
  const [partner, setPartner] = useState<StudioSimId>('sims-native');
  const [style, setStyle] = useState<SimsHairStyle>('braid');
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const reviewing = interaction?.kind === 'hairStyling' && interaction.reviewing;
  async function prepare(retouch: boolean) {
    setPreparing(true);
    setError('');
    try {
      const response = await fetch(SIMS4_CLOTHING_INDEX_PATH);
      if (!response.ok) throw new Error(`Catalogue de coiffures indisponible (${response.status}).`);
      const { categories } = await response.json() as Sims4ClothingIndexJson;
      const path = sims4LaraLookPath({ ...SIMS4_LARA_DEFAULT_LOOK, morph, hair: SIMS_HAIRSTYLES[style].part, glasses: false, gloves: false }, categories);
      await fetchSims4Look(path);
      const hair = { path, style };
      if (retouch) onDecision({ type: 'hair', action: 'retouch', hair });
      else onStyle(partner, hair);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setPreparing(false); }
  }
  return <>
    {interaction?.kind === 'mutualMassage' && <fieldset className="border border-secondary rounded p-2" disabled={disabled}>
      <legend className="small fw-semibold mb-1">Massage à tour de rôle</legend>
      <div role="status">{label(interaction.receiver)} reçoit le massage.</div>
      <div className="d-flex flex-wrap gap-1 mt-1">
        <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'massage', action: 'swap' })}>Échanger les rôles</button>
        <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'massage', action: 'extend' })}>Prolonger</button>
        <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'massage', action: 'finish' })}>Terminer le massage</button>
      </div>
    </fieldset>}
    {interaction?.kind === 'danceTogether' && <fieldset className="border border-secondary rounded p-2" disabled={disabled}>
      <legend className="small fw-semibold mb-1">{interaction.accepted ? 'Danse à deux' : 'Invitation à danser'}</legend>
      {interaction.accepted ? <label className="d-grid gap-1">Tempo
        <select className="form-select form-select-sm" value={interaction.tempo}
          onChange={event => onDecision({ type: 'dance', action: 'tempo', tempo: event.target.value as SimsDanceTempo })}>
          <option value="slow">Lent</option><option value="normal">Normal</option><option value="fast">Rapide</option>
        </select>
      </label> : <>
        <div>{label(interaction.host)} tend la main à {label(interaction.guest)}.</div>
        <div className="d-flex gap-1 mt-1">
          <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'dance', action: 'accept' })}>Accepter la danse</button>
          <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'dance', action: 'decline' })}>Décliner</button>
        </div>
      </>}
    </fieldset>}
    <details className="border border-secondary rounded p-2" open={reviewing || undefined}>
      <summary>Coiffer {recipient}</summary>
      <fieldset className="d-grid gap-1 mt-1" disabled={disabled || preparing || !ready && !reviewing}>
        {!reviewing && <label className="d-grid gap-1">Partenaire pour la coiffure
          <select className="form-select form-select-sm" value={partner} onChange={event => setPartner(event.target.value as StudioSimId)}>
            {(Object.keys(SIMS_LABELS) as StudioSimId[]).filter(id => id !== 'lara-sim').map(id => <option key={id} value={id}>{label(id)}</option>)}
          </select>
        </label>}
        {interaction?.kind === 'hairStyling' && <div role="status">
          {interaction.reviewing ? `Aperçu · ${SIMS_HAIRSTYLES[interaction.hair.style].label}` : `${label(interaction.guest)} coiffe ${recipient}.`}
        </div>}
        <label className="d-grid gap-1">Coiffure
          <select className="form-select form-select-sm" value={style} onChange={event => setStyle(event.target.value as SimsHairStyle)}>
            {(Object.keys(SIMS_HAIRSTYLES) as SimsHairStyle[]).map(id => (
              <option key={id} value={id}>{SIMS_HAIRSTYLES[id].label}{favoriteHair.includes(id) ? ' · Favori' : ''}</option>
            ))}
          </select>
        </label>
        <div className="d-flex flex-wrap gap-1">
          {reviewing ? <>
            <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'hair', action: 'keep' })}>Garder en favori</button>
            <button className="btn btn-sm btn-outline-light" disabled={interaction.hair.style === style} onClick={() => void prepare(true)}>Demander une retouche</button>
            <button className="btn btn-sm btn-outline-light" onClick={() => onDecision({ type: 'hair', action: 'discard' })}>Reprendre la coiffure précédente</button>
          </> : <button className="btn btn-sm btn-outline-light" onClick={() => void prepare(false)}>Ajouter la coiffure</button>}
        </div>
      </fieldset>
      {preparing && <div role="status">Préparation de la coiffure…</div>}
      {error && <div className="text-warning" role="alert">{error}</div>}
    </details>
  </>;
}
