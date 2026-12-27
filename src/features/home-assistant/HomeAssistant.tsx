import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { entityAvailable } from './appliances';
import { ApplianceControls } from './ApplianceControls';
import { NameComparison } from './NameComparison';
import { cameraState } from '../scene/cameraState';
import { getRaytracingPreset } from '../scene/camera/cameraUrlParams';
import { useSceneStore } from '../scene/store/useSceneStore';
import { connectHomeAssistant, disconnectHomeAssistant, isEmbeddedFrame, setHomeAssistantLinked, resumeHomeAssistant, stopHomeAssistant, useHomeAssistant, LIGHTS, LIGHT_KEYS } from './connection';

export function HomeAssistantSync() {
  useEffect(() => {
    const unsubscribe = useHomeAssistant.subscribe(({ enabled, linked, status, lights, entities }) => {
      if (!enabled || !linked || status !== 'connected') return;
      const furniture = { ...useSceneStore.getState().furniture };
      let changed = false;
      const preset = getRaytracingPreset();
      if (preset !== 'iso' && preset !== 'magazine') {
        for (const key of LIGHT_KEYS) {
          const on = lights[key].on;
          if (on !== null && furniture[key] !== on) { furniture[key] = on; changed = true; }
        }
      }
      const cover = entities['cover.volet'];
      if (entityAvailable(cover) && typeof cover.attributes.current_position === 'number') {
        const closed = 100 - cover.attributes.current_position;
        if (furniture.glassDoorV2ShutterPos !== closed) { furniture.glassDoorV2ShutterPos = closed; changed = true; }
      }
      const tv = entities['media_player.tele'];
      if (entityAvailable(tv)) {
        const on = tv.state !== 'off' && tv.state !== 'standby';
        if (furniture.tvOn !== on) { furniture.tvOn = on; changed = true; }
      }
      if (changed) {
        useSceneStore.setState({ furniture });
        cameraState.invalidate?.();
      }
    });
    resumeHomeAssistant();
    return () => { unsubscribe(); stopHomeAssistant(); };
  }, []);
  return null;
}

export function HomeAssistantPanel() {
  const inputId = useId();
  const { enabled, linked, status, lights, error } = useHomeAssistant();
  const [url, setUrl] = useState('https://ha.dinatih.org');
  return (
    <div className="p-2 border-bottom small">
      <div className="fw-bold mb-1">Home Assistant</div>
      {enabled ? <>
        <div role="status" className="mb-1">
          {status === 'connected' ? 'Connecté' : status === 'connecting' ? 'Connexion en cours…' : status === 'reconnecting' ? 'Reconnexion en cours…' : 'Connexion en erreur'}
        </div>
        <div className="form-check form-switch mb-2">
          <input id={`${inputId}-linked`} className="form-check-input" type="checkbox" role="switch"
            checked={linked} onChange={event => setHomeAssistantLinked(event.target.checked)} />
          <label className="form-check-label" htmlFor={`${inputId}-linked`}>Lier les appareils réels</label>
        </div>
        {!linked && <div role="status" className="text-muted mb-2">Simulation locale · liaison suspendue, connexion HA conservée.</div>}
        {linked && <>
          {LIGHT_KEYS.map(key => <div key={key} className="mb-1">
            {lights[key].name ?? LIGHTS[key].label} · {status !== 'connected' ? 'État périmé' : !lights[key].available ? 'Indisponible' : lights[key].on ? 'Allumée' : 'Éteinte'}
            {lights[key].pending && ' · Commande en cours…'}
            {lights[key].error && <div role="alert" className="text-danger">{lights[key].error}</div>}
          </div>)}
          <ApplianceControls />
        </>}
        {status === 'connecting' && isEmbeddedFrame() && (
          <div className="text-muted mb-2">
            Si l’authentification s’ouvre dans un navigateur externe (ex. Chrome sur mobile) sans revenir ici, mets à jour la carte <code>room3d-keepalive-card.js</code> côté Home Assistant pour utiliser la session active sans popup.
          </div>
        )}
        <NameComparison />
        <button className="btn btn-sm btn-outline-secondary" onClick={disconnectHomeAssistant}>
          {status === 'connecting' ? 'Annuler la connexion' : 'Déconnecter Home Assistant'}
        </button>
      </> : <form onSubmit={event => { event.preventDefault(); void connectHomeAssistant(url); }}>
        <label className="form-label mb-1" htmlFor={inputId}>Adresse de Home Assistant</label>
        <input id={inputId} className="form-control form-control-sm mb-2" type="url" required value={url} onChange={event => setUrl(event.target.value)} />
        <button className="btn btn-sm btn-primary" type="submit">Connecter Home Assistant</button>
        <div className="text-muted mt-1">Sans connexion : simulation. La connexion permet de commander les équipements réels associés.</div>
      </form>}
      {error && <div role="alert" className="text-danger mt-2">{error}</div>}
    </div>
  );
}

/** Bouton flottant discret pour rouvrir la fenêtre Home Assistant en mode ?ha=1. */
export function HomeAssistantModalButton({ onClick }: { onClick: () => void }) {
  const { enabled, linked, status } = useHomeAssistant();
  const badgeClass = !enabled || status === 'disconnected'
    ? 'bg-secondary'
    : status === 'connected'
      ? (linked ? 'bg-success' : 'bg-info text-dark')
      : status === 'error'
        ? 'bg-danger'
        : 'bg-warning text-dark';
  const statusLabel = !enabled || status === 'disconnected'
    ? 'Déconnecté'
    : status === 'connected'
      ? (linked ? 'Connecté' : 'Simulation')
      : status === 'error'
        ? 'Erreur'
        : 'Connexion…';

  return (
    <button
      type="button"
      onClick={onClick}
      className="btn btn-dark btn-sm opacity-75 hover-opacity-100 shadow-sm d-flex align-items-center gap-1"
      title="Ouvrir la connexion et les contrôles Home Assistant"
      aria-label="Ouvrir Home Assistant"
    >
      <i className="bi bi-house-gear-fill" aria-hidden="true" />
      <span>HA</span>
      <span className={`badge ${badgeClass}`}>{statusLabel}</span>
    </button>
  );
}

/** Modal affichant le panneau Home Assistant dans la vue épurée ?ha=1. */
export function HomeAssistantModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, [onClose]);

  return createPortal(
    <div
      className="modal show d-block bg-dark bg-opacity-50"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ha-modal-title"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onWheel={event => event.stopPropagation()}
    >
      <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div className="modal-content bg-body text-body shadow">
          <div className="modal-header py-2">
            <h5 id="ha-modal-title" className="modal-title fs-6 fw-bold d-flex align-items-center gap-2">
              <i className="bi bi-house-gear-fill" aria-hidden="true" />
              <span>Home Assistant</span>
            </h5>
            <button type="button" className="btn-close" aria-label="Fermer" onClick={onClose} />
          </div>
          <div className="modal-body p-0">
            <HomeAssistantPanel />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
