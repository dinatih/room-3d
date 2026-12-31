import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LAYER_SHORTCUTS } from '../../layerShortcuts';

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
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

  const kbd = (label: string, i = 0) => (
    <kbd key={i} className="bg-dark text-white px-2 py-1 rounded text-nowrap">{label}</kbd>
  );

  const R = ({ label, keys }: { label: ReactNode; keys: string[] }) => (
    <div className="d-flex justify-content-between align-items-center gap-3 py-2 border-bottom">
      <span className="text-body">{label}</span>
      <span className="d-flex gap-1 flex-wrap justify-content-end">{keys.map(kbd)}</span>
    </div>
  );

  const Section = ({ title }: { title: string }) => (
    <h6 className="text-primary fw-bold text-uppercase mt-3 mb-1">{title}</h6>
  );

  return createPortal(
    <div className="modal show d-block bg-dark bg-opacity-50" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="shortcuts-title"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onWheel={event => event.stopPropagation()}
    >
      <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
        <div className="modal-content bg-body text-body shadow">
          <div className="modal-header border-bottom-0">
            <h5 id="shortcuts-title" className="modal-title fs-6 fw-bold"><i className="bi bi-keyboard me-1" aria-hidden="true" />Raccourcis clavier</h5>
            <button type="button" className="btn-close" aria-label="Fermer" autoFocus onClick={onClose}></button>
          </div>
          <div className="modal-body py-1">
            <div>
              <Section title="Global" />
              <R label={<><i className="bi bi-thermometer-half me-1" aria-hidden="true" />Heatmap animations (2D → 3D → Off)</>} keys={['Alt+H']} />
              <R label={<>Sujet aléatoire (personnages, robots, animaux) <i className="bi bi-shuffle" aria-hidden="true" /></>} keys={['S']} />
              <R label="Personnage humain précédent / suivant (sans robots, animaux)" keys={['K', 'L']} />
              <R label={<><i className="bi bi-camera me-1" aria-hidden="true" />Photo Raytracing HD</>} keys={['F10']} />
              <R label="Inventaire (toggle)"        keys={['I']} />
              <R label="Inventaire Animations (direct)" keys={['Shift+I']} />
              <R label="Basculer Ortho / Perspective" keys={['O', 'P']} />
              <R label="Inventaire Personnages (direct)" keys={['Alt+P']} />
              <R label="Sélecteur d'animations (toggle)" keys={['A']} />
              <R label="Debug gabarits PNJ + trajets et obstacles (toggle)" keys={['J']} />
              <R label="Basculer Rotation / Translation" keys={['R', 'T']} />
              <R label="Vue Orbit perspective par défaut (Nord-Ouest)" keys={['Alt+O', '[', '{']} />
              <R label="Follow / FPV (alterner)" keys={['F', 'V']} />
              <R label="Vue 3ème personne directe"  keys={['3']} />
              <R label={<>Ambiance HDRI aléatoire <i className="bi bi-shuffle" aria-hidden="true" /></>} keys={['5']} />
              <R label={<><i className="bi bi-chat-dots me-1" aria-hidden="true" />Bulle de pensées (toggle)</>} keys={['6']} />
              <R label="Minimap 2D (toggle)"        keys={['M', '9']} />
              <R label={<><i className="bi bi-heart-pulse-fill me-1 text-danger" aria-hidden="true" />Foyer Sims 4 (ouvrir → info → fermer)</>} keys={['N']} />
              <R label="Performances & Stats (toggle)" keys={['H']} />
              <R label="Masquer toute l'UI (Vue clean)" keys={['0']} />
              <R label="Console de logs (toggle)"   keys={['B']} />
              <R label="Vue du dessus"               keys={['Alt+T']} />
              <R label="Vue top-down suivi perso (toggle)" keys={['Alt+Y']} />
              <R label="Avion en papier (toggle)"   keys={['Alt+V']} />
              <R label="Miroirs HD (toggle)"        keys={['Alt+G']} />
              {LAYER_SHORTCUTS.map(entry => (
                <R
                  key={entry.layerKey}
                  label={entry.modalIcon
                    ? <><i className={`bi ${entry.modalIcon} me-1`} aria-hidden="true" />{entry.modalLabel} (toggle)</>
                    : `${entry.modalLabel} (toggle)`}
                  keys={[entry.shortcut]}
                />
              ))}
              <R label="Quitter follow / top-down / ortho" keys={['Échap']} />
            </div>

            <div>
              <Section title="Vues de la barre de contrôle" />
              <R label="Face / Dos / Gauche / Droite" keys={['Alt+1', 'Alt+2', 'Alt+3', 'Alt+4']} />
              <R label="Dessus / Dessous"         keys={['Alt+5', 'Alt+6']} />
              <R label="ISO Sud-Est / Sud-Ouest"  keys={['Alt+7', 'Alt+8']} />
              <Section title="Avion en papier (jeu)" />
              <R label="Viser (angle / hauteur)"    keys={['←→', '↑↓']} />
              <R label="Lancer / Relancer"          keys={['Espace', 'Entrée']} />
              <R label="Piquer / cabrer (vol)"      keys={['W/S', '↑/↓']} />
              <R label="Virage / roulis (vol)"      keys={['A/D', '←/→']} />
              <R label="Changer de vue"             keys={['C']} />
              <R label="Changer de circuit"         keys={['Tab']} />
              <R label="Recommencer la manche"      keys={['R']} />
              <R label="Couper / activer le son"    keys={['M']} />
              <R label="Quitter"                    keys={['Échap']} />
            </div>

            <div>
              <Section title="Flèches — choix près de la croix" />
              <p className="small text-body-secondary mb-1">Chaque croix contrôle son sujet. Le bouton au-dessus choisit à quelle croix sont associées les flèches du clavier.</p>
              <R label="Personnage : avancer, reculer et pivoter" keys={['↑↓←→']} />
              <R label="Basculer le contrôle des flèches clavier : sujet / caméra" keys={['Shift', '/']} />
              <R label="Caméra · Studio / Caméra · PNJ : tourner et incliner" keys={['↑↓←→']} />
              <Section title="Vue libre — commandes supplémentaires" />
              <R label="Orbiter autour"             keys={['Shift + ↑↓←→']} />
              <R label="Zoomer / dézoomer"          keys={['Ctrl + ↑↓', 'PageUp/Down']} />
              <R label="Translation"                keys={['Alt + ↑↓←→', 'Ctrl + ←→']} />
              <R label="Translation diagonale"       keys={['Shift+Ctrl + ↑↓←→']} />
            </div>

            <div>
              <Section title="Suivi PNJ / FPV" />
              <R label="Zoomer / dézoomer"          keys={['Ctrl + ↑↓']} />
              <R label="FPV : incliner le regard"   keys={['Alt + ↑↓']} />
              <R label="Follow : monter / descendre" keys={['Alt + ↑↓']} />
              <R label="Regarder librement"         keys={['Clic + glisser']} />
            </div>
          </div>
          <div className="modal-footer border-top-0 p-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Fermer</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
