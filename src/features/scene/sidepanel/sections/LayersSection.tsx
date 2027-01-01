import { selectCharacterCount, useSceneStore } from '../../store/useSceneStore';
import type { ScreenVideoQuality } from '../../screenVideoConfig';
import { dispatchKey, type LayerState, type LidarMode } from '../types';
import { RoutingDebugLegend } from '../../sims4/routing/RoutingDebugHelper';
import { LAYER_SHORTCUT_BY_LAYER } from '../../layerShortcuts';
import { DEBUG_PRESETS } from '../../store/debugPresets';
import { LAYER_DEFAULTS } from '../../store/layerUrlParams';
import { BASE_SIM_IDS, EXTRA_SIM_IDS } from '../../sims4/autonomy/simInfo';

const CHARACTER_COUNT_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 8, BASE_SIM_IDS.length];

export interface LayersSectionProps {
  layers: LayerState;
  onToggleLayer: (key: keyof LayerState) => void;
  isMobile: boolean;
  lidarMode: LidarMode;
  onCycleLidar: () => void;
  lidarOpacity: number;
  onToggleLidarOpacity: () => void;
}

export function LayersSection({
  layers,
  onToggleLayer,
  isMobile: _isMobile,
  lidarMode,
  onCycleLidar,
  lidarOpacity,
  onToggleLidarOpacity,
}: LayersSectionProps) {
  const mirrorResolution = useSceneStore(state => state.mirrorResolution);
  const setMirrorResolution = useSceneStore(state => state.setMirrorResolution);
  const mirrorAutoResolution = useSceneStore(state => state.mirrorAutoResolution);
  const setMirrorAutoResolution = useSceneStore(state => state.setMirrorAutoResolution);
  const mirrorDistanceCulling = useSceneStore(state => state.mirrorDistanceCulling);
  const setMirrorDistanceCulling = useSceneStore(state => state.setMirrorDistanceCulling);
  const fpvDisableMirrors = useSceneStore(state => state.fpvDisableMirrors);
  const setFpvDisableMirrors = useSceneStore(state => state.setFpvDisableMirrors);
  const currentHdri = useSceneStore(state => state.currentHdri);
  const screenVideosEnabled = useSceneStore(state => state.screenVideosEnabled);
  const screenVideoQuality = useSceneStore(state => state.screenVideoQuality);
  const setScreenVideosEnabled = useSceneStore(state => state.setScreenVideosEnabled);
  const setScreenVideoQuality = useSceneStore(state => state.setScreenVideoQuality);
  const characterCount = useSceneStore(selectCharacterCount);
  const setCharacterCount = useSceneStore(state => state.setCharacterCount);

  function applyDebugPreset(name: string) {
    const preset = DEBUG_PRESETS[name];
    const url = new URL(window.location.href);
    url.searchParams.set('debug', name);
    window.history.replaceState(window.history.state, '', url);
    const keys = new Set(Object.values(DEBUG_PRESETS).flatMap(value => Object.keys(value.layers))) as Set<keyof LayerState>;
    for (const key of keys) {
      const enabled = preset.layers[key] ?? LAYER_DEFAULTS[key] ?? true;
      if (Boolean(layers[key]) !== enabled) onToggleLayer(key);
    }
    if (!['1', 'true'].includes(url.searchParams.get('perfGraph') ?? '')) {
      document.dispatchEvent(new CustomEvent('toggle-perf'));
    }
  }

  const iconLabel = (icon: string, label: string) => (
    <span className="d-inline-flex align-items-center gap-1"><i className={`bi ${icon}`} aria-hidden="true" />{label}</span>
  );

  const b0 = (label: string, onClick: () => void) => {
    return (
      <button 
        className="btn btn-sm btn-light w-100 text-start rounded-0 border-0 border-bottom py-2 px-3 text-dark bg-transparent small"
        onClick={onClick}
      >
        {label}
      </button>
    );
  };

  const layerBtn = (
    label: React.ReactNode,
    key: keyof LayerState,
    wireframeKey?: keyof LayerState,
    extraAction?: React.ReactNode,
  ) => {
    const on = layers[key];
    const wfOn = wireframeKey ? !!layers[wireframeKey] : false;
    const shortcut = LAYER_SHORTCUT_BY_LAYER[key];
    return (
      <div 
        className="w-100 border-0 border-bottom py-1 px-3 d-flex align-items-center justify-content-between gap-2"
        style={{ 
          background: 'transparent',
          opacity: on ? 1 : 0.55,
        }}
      >
        <button
          type="button"
          className="btn btn-sm btn-link p-0 text-start text-dark text-decoration-none flex-grow-1 text-truncate small"
          onClick={() => onToggleLayer(key)}
        >
          {label}{shortcut ? ` (${shortcut})` : ''}
        </button>
        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          {extraAction}
          <button
            type="button"
            className={`btn btn-sm py-0 px-2 rounded-pill small ${on ? 'btn-danger' : 'btn-secondary'}`}
            style={{ fontSize: '0.75rem', lineHeight: '1.4' }}
            onClick={() => onToggleLayer(key)}
          >
            {on ? 'ON' : 'OFF'}
          </button>
          {wireframeKey && (
            <button
              type="button"
              className={`btn btn-sm py-0 px-1 rounded border-0 ${wfOn ? 'btn-info text-white shadow-sm' : 'btn-outline-secondary text-muted'}`}
              style={{ fontSize: '0.85rem', lineHeight: '1.4', background: wfOn ? undefined : 'transparent' }}
              onClick={(e) => {
                e.stopPropagation();
                onToggleLayer(wireframeKey);
              }}
              title="Activer ou désactiver le wireframe"
            >
              <i className="bi bi-grid-3x3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="d-flex flex-column bg-transparent">
      <div className="d-flex flex-wrap gap-2 px-3 py-2 border-bottom" role="group" aria-label="Modes de diagnostic">
        {([['characters-only', 'Personnages seuls'], ['studio-only', 'Studio seul']] as const).map(([name, label]) => (
          <button key={name} type="button" className="btn btn-sm btn-outline-secondary" onClick={() => applyDebugPreset(name)}>{label}</button>
        ))}
      </div>
      {layerBtn(iconLabel('bi-thermometer-half', 'Heatmap animations au sol (Alt+H)'), 'debugAnimationHeatmap')}
      {layerBtn(iconLabel('bi-box', 'Heatmap animations en volume (Alt+H)'), 'debugAnimationHeatmap3D')}
      {(layers.debugAnimationHeatmap || layers.debugAnimationHeatmap3D) && (
        <div className="small px-3 py-1">Plus la couleur est chaude, plus la zone est occupée. Rose vif pour les obstacles.</div>
      )}
      {layerBtn(iconLabel('bi-people-fill', 'Personnages 3D'), 'character', 'characterWireframe')}
      <div className="d-flex align-items-center justify-content-between gap-2 px-3 py-1 border-bottom">
        <label htmlFor="scene-character-count" className="small">Nombre de personnages</label>
        <select
          id="scene-character-count"
          className="form-select form-select-sm w-auto"
          value={characterCount}
          onKeyDown={event => event.stopPropagation()}
          onChange={event => setCharacterCount(Number(event.target.value))}
        >
          {!CHARACTER_COUNT_OPTIONS.includes(characterCount) && <option value={characterCount}>{characterCount}</option>}
          {CHARACTER_COUNT_OPTIONS.map(count => (
            <option key={count} value={count}>{count === BASE_SIM_IDS.length ? `All (${count})` : count}</option>
          ))}
        </select>
      </div>
      {layerBtn(iconLabel('bi-person-plus', `Personnages Extra (${EXTRA_SIM_IDS.length})`), 'extraCharacters')}
      {layerBtn(iconLabel('bi-stars', 'Lumières HD'), 'lightsHD')}
      <div className="px-3 py-2 border-bottom d-flex flex-column gap-2">
        <div className="form-check form-switch small mb-0">
          <input
            id="screen-videos-enabled"
            type="checkbox"
            role="switch"
            className="form-check-input"
            checked={screenVideosEnabled}
            onChange={(e) => setScreenVideosEnabled(e.target.checked)}
          />
          <label htmlFor="screen-videos-enabled" className="form-check-label">
            Vidéos sur les écrans
          </label>
        </div>
        <div className="d-flex align-items-center gap-2">
          <label htmlFor="screen-video-quality" className="text-muted small text-nowrap">Qualité vidéo</label>
          <select
            id="screen-video-quality"
            className="form-select form-select-sm bg-transparent text-dark border-secondary"
            value={screenVideoQuality}
            disabled={!screenVideosEnabled}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => setScreenVideoQuality(e.target.value as ScreenVideoQuality)}
          >
            <option value="ld">LD — 640 × 428 · 15 i/s</option>
            <option value="hd">HD — 1280 × 854 · 30 i/s</option>
          </select>
        </div>
      </div>
      {layerBtn(iconLabel('bi-bricks', 'Structure murale'), 'wallStructure', 'wireframeWallStructure')}
      {layerBtn(iconLabel('bi-layers', 'Revêtements sol (+ plinthes)'), 'floorCoverings')}
      {layerBtn(iconLabel('bi-building', 'Dalle et plafond'), 'structure', 'wireframeStructure')}
      {layerBtn(iconLabel('bi-door-open', 'Portes'), 'doors', 'wireframeDoors')}
      {layerBtn(iconLabel('bi-scissors', 'Murs coupés à 1,35 m (Magazine)'), 'cutWalls')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-geo-alt', 'Repère BNF (Domicile)'), 'bnfMarker')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-stars', 'Scintillement Tour Eiffel ✨'), 'eiffelSparkle')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-building', 'Lumières Tour Montparnasse'), 'montparnasseLights')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-buildings', 'Lumières BnF'), 'bnfLights')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-bank', 'Lumières Arc de Triomphe'), 'arcLights')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-water', 'Lumières des ponts'), 'bridgeLights')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-lightbulb', 'Lampadaires des berges'), 'bankLights')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-tree', 'Lisières du bois de Boulogne'), 'boisLights')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-water', 'Péniches Seine (Nuit) 🚢'), 'seineBoats')}
      {currentHdri === 'default' && layerBtn(iconLabel('bi-bezier2', 'Tracé Seine (Debug) 🌊'), 'seineDebugPath')}
      {layerBtn('Piliers seuls',     'pillarsOnly')}
      {layerBtn('Équipements',             'equipment')}
      {layerBtn('Mobilier (Furniture)',    'furniture')}
      {layerBtn('Habillage (Furnishings)', 'furnishings')}
      {layerBtn('Décoration (Decor)',      'decor')}
      {layerBtn(iconLabel('bi-heart-pulse', 'Animaux'), 'animals')}
      {layerBtn(iconLabel('bi-robot', 'Robots'), 'robots')}
      {layerBtn('Surfaces des miroirs',           'mirrorSurfaces')}
      {layerBtn('Reflets des miroirs',              'mirrors')}
      <div className="px-3 py-2 border-bottom d-flex flex-column gap-2">
        <div className="d-flex align-items-center gap-2">
          <label htmlFor="mirror-resolution" className="small text-nowrap">Résolution des miroirs</label>
          <select
            id="mirror-resolution"
            className="form-select form-select-sm bg-transparent text-dark border-secondary"
            value={mirrorResolution}
            disabled={mirrorAutoResolution}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => setMirrorResolution(Number(e.target.value))}
          >
            {[256, 512, 1024, 2048].map(resolution => (
              <option key={resolution} value={resolution}>{resolution} × {resolution}</option>
            ))}
          </select>
        </div>
        <div className="form-check form-switch small mb-0">
          <input
            id="mirror-auto-resolution"
            type="checkbox"
            role="switch"
            className="form-check-input"
            checked={mirrorAutoResolution}
            onChange={(e) => setMirrorAutoResolution(e.target.checked)}
          />
          <label htmlFor="mirror-auto-resolution" className="form-check-label" title="2048 à moins de 50 cm, 1024 à moins de 1 m, sinon 512.">
            Résolution automatique selon la distance
          </label>
        </div>
        <div className="form-check form-switch small mb-0">
          <input
            id="mirror-distance-culling"
            type="checkbox"
            role="switch"
            className="form-check-input"
            checked={mirrorDistanceCulling}
            onChange={(e) => setMirrorDistanceCulling(e.target.checked)}
          />
          <label htmlFor="mirror-distance-culling" className="form-check-label" title="Remplace les miroirs par une surface passive à distance. Désactiver pour afficher les reflets (512 × 512) même de loin.">
            Désactiver les reflets à distance
          </label>
        </div>
        <div className="form-check form-switch small mb-0">
          <input
            id="fpv-disable-mirrors"
            type="checkbox"
            role="switch"
            className="form-check-input"
            checked={fpvDisableMirrors}
            onChange={(e) => setFpvDisableMirrors(e.target.checked)}
          />
          <label htmlFor="fpv-disable-mirrors" className="form-check-label" title="Remplace les reflets temps réel par une surface passive en mode FPV (personnages, animaux et robots).">
            Désactiver les reflets en FPV
          </label>
        </div>
      </div>
      {layerBtn(iconLabel('bi-magic', 'Caméra intelligente (Follow)'), 'smartFollowCamera')}
      {layerBtn(iconLabel('bi-robot', 'Zones IA'), 'aiZones')}
      {layerBtn(iconLabel('bi-people', 'Collisions inter-PNJ'), 'npcCollisions')}
      {layerBtn(iconLabel('bi-circle', 'Debug gabarits PNJ'), 'debugNpcCollisions')}
      {layerBtn(iconLabel('bi-rulers', 'Debug trajets et obstacles'), 'debugFurnitureCollisions')}
      {layerBtn(iconLabel('bi-arrow-bar-up', 'Marche fenêtre agents (Y)'), 'windowStepElevation')}
      {(layers.debugFurnitureCollisions || layers.debugNpcCollisions) && <div className="px-3 py-1">
        <RoutingDebugLegend furniture={layers.debugFurnitureCollisions} actors={layers.debugNpcCollisions} npcCollisions={layers.npcCollisions} />
      </div>}
      {layerBtn('Ombres',        'shadows')}
      {layerBtn(iconLabel('bi-moon', 'Ombres de la lune'), 'moonShadows')}
      {layerBtn(iconLabel('bi-person-fill', 'Ombres personnage'), 'characterShadows')}
      {layerBtn(iconLabel('bi-bullseye', 'Repères au sol (root)'), 'groundPoint')}
      {layerBtn('Voisins',       'neighbors')}
      {layers.neighbors && layerBtn(iconLabel('bi-rulers', 'Plan de Damien'), 'damienFloorPlan', undefined, (
        <a
          href={`${import.meta.env.BASE_URL}plan-damien.html`}
          target="_blank"
          rel="noopener"
          className="btn btn-sm btn-outline-secondary py-0 px-1"
          title="Ouvrir le plan A4 au 1:50 pour imprimer ou enregistrer en PDF"
        >
          PDF
        </a>
      ))}

      {layerBtn(iconLabel('bi-rulers', 'Mesures réelles'), 'measuredDimensions')}
      {layerBtn('Aff. arêtes murs', 'wallEdges')}
      {layerBtn(iconLabel('bi-grid-3x3', 'Wireframe coloré'), 'wireframe')}
      {layerBtn(iconLabel('bi-lightbulb', 'Lumières'), 'lights')}
      {layerBtn(iconLabel('bi-broadcast', 'LiDAR scan'), 'lidar')}
      {layers.lidar && b0(['Photo', 'Filaire', 'Points', 'Hauteur'][lidarMode] + ' →', onCycleLidar)}
      {layers.lidar && b0(`Opacité ${Math.round(lidarOpacity * 100)}%`, onToggleLidarOpacity)}
      <button 
        className="btn btn-sm btn-light w-100 text-start rounded-0 border-0 border-bottom py-2 px-3 text-dark d-flex align-items-center justify-content-between small"
        onClick={() => { if (!layers.plan) dispatchKey('t'); onToggleLayer('plan'); }}
        style={{ background: 'transparent', opacity: layers.plan ? 1 : 0.55 }}
      >
        <span>Plan</span>
        <span className={`badge ${layers.plan ? 'bg-danger' : 'bg-secondary'}`}>
          {layers.plan ? 'ON' : 'OFF'}
        </span>
      </button>
    </div>
  );
}
