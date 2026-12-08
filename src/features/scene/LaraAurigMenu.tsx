import { ALL_LARA_CHARACTERS, isMakeHumanLaraId } from './characterConfig';
import { LARA_BOTTOM_SPECS, LARA_HOODIE_ZIP_OPTIONS, LARA_TOP_SPECS, isHoodieTop, type LaraClothing, type LaraHoodieZip } from './character/laraOutfits';
import { getActionDef } from './objectActionRegistry';
import { PanelPopover } from './sidepanel/PanelPopover';
import { ALL_HAIR_COLORS, type LayerState } from './sidepanel/types';
import { useSceneStore } from './store/useSceneStore';

const HAIRCUTS = getActionDef('lara-haircut')!.options!;

const EMBEDDED_ACCESSORIES = [
  ['laraShoes', 'Bottes'],
  ['laraGlasses', 'Lunettes'],
  ['accessories', 'Accessoires intégrés'],
  ['laraPistols', 'Pistolets de la tenue'],
] as const;

const CLOTHING_ACCESSORIES = [
  ['laraSocks', 'Chaussettes rouges'],
  ['laraSneakers', 'Baskets rouges'],
  ['laraNeckBandana', 'Bandana de cou'],
  ['laraWristBandana', 'Bandana de poignet'],
] as const;

const RENDER_OPTIONS = [
  ['laraRealisticTextures', 'Peau et tissus mats'],
  ['characterWireframe', 'Fil de fer'],
  ['characterShadows', 'Ombres du personnage'],
  ['skeleton', 'Squelettes'],
  ['wallhack', 'Silhouette à travers les murs'],
  ['hairPhysics', 'Physique des cheveux'],
  ['breastPhysics', 'Physique du buste'],
] as const;

const WIG_SETTINGS = [
  ['wigStiffness', 'Rigidité', 1, 0.1, 3, 0.1],
  ['wigDamping', 'Amortissement', 0.8, 0.5, 0.98, 0.02],
  ['wigTipWeight', 'Poids aux pointes', 1.2, 0, 3, 0.1],
  ['wigMaxAngle', 'Angle maximal (°)', 15, 5, 45, 1],
  ['wigGravity', 'Gravité', 1, 0, 3, 0.1],
  ['wigInertia', 'Inertie', 1, 0, 3, 0.1],
  ['wigWind', 'Vent', 0, 0, 2, 0.1],
  ['wigHeadCollisionRadius', 'Rayon de collision (cm)', 13, 8, 20, 0.5],
] as const;

const BREAST_SETTINGS = [
  ['breastIntensity', 'Intensité', 1, 0, 10, 0.2],
  ['breastMass', 'Masse', 1, 0.1, 4, 0.1],
  ['breastFirmness', 'Fermeté', 1, 0.1, 3, 0.1],
  ['braElasticity', 'Élasticité verticale', 1, 0.2, 4, 0.1],
  ['braElasticityXZ', 'Élasticité horizontale', 1, 0.2, 5, 0.1],
  ['breastLagDelay', 'Retard inertiel', 1, 0, 3, 0.1],
  ['maxBreastAngle', 'Angle vertical (°)', 25, 5, 60, 1],
  ['maxBreastAngleXZ', 'Angle horizontal (°)', 35, 5, 120, 1],
  ['breastTranslation', 'Rebond', 0.15, 0, 4, 0.05],
  ['breastMaxTravel', 'Course maximale (cm)', 0.5, 0.1, 10, 0.1],
  ['breastSquash', 'Aplatissement', 0.25, 0, 4, 0.05],
  ['breastGravity', 'Gravité', 1, 0, 3, 0.05],
] as const;

function chooseOther(items: readonly string[], current: string | undefined) {
  const available = items.filter(item => item !== current);
  return available[Math.floor(Math.random() * available.length)];
}

export function LaraAurigMenu({ modelId, onModelChange, modelLocked, hideUI }: {
  modelId: string;
  onModelChange: (id: string) => void;
  modelLocked: boolean;
  hideUI: boolean;
}) {
  const layers = useSceneStore(state => state.layers);
  const setLayers = useSceneStore(state => state.setLayers);
  const setLaraClothing = useSceneStore(state => state.setLaraClothing);
  const randomizeLaraOutfit = useSceneStore(state => state.randomizeLaraOutfit);
  const makeHuman = isMakeHumanLaraId(modelId);

  const renderSwitch = ([key, label]: readonly [keyof LayerState, string]) => (
    <label key={key} className="form-check form-switch mb-0">
      <input className="form-check-input" type="checkbox" role="switch"
        checked={key === 'characterShadows' ? layers[key] ?? true : Boolean(layers[key])}
        onChange={event => setLayers({ [key]: event.currentTarget.checked })} />
      {label}
    </label>
  );

  const renderRange = ([key, label, initial, min, max, step]: typeof WIG_SETTINGS[number] | typeof BREAST_SETTINGS[number]) => (
    <label key={key} className="d-grid">
      <span className="d-flex justify-content-between">{label}<span>{layers[key] ?? initial}</span></span>
      <input className="form-range" type="range" min={min} max={max} step={step} value={layers[key] ?? initial}
        onChange={event => setLayers({ [key]: event.currentTarget.valueAsNumber })} />
    </label>
  );

  return (
    <PanelPopover icon="bi-person-gear" title="Personnage · Lara auRig" hideUI={hideUI}>
      <div className="d-grid gap-2 p-2 small">
        <label className="d-grid gap-1">
          Variante Lara auRig
          <select className="form-select form-select-sm" value={modelId} disabled={modelLocked}
            onChange={event => onModelChange(event.currentTarget.value)}>
            {ALL_LARA_CHARACTERS.map(model => <option key={model.id} value={model.id}>{model.emoji} {model.name}</option>)}
          </select>
        </label>
        <div className="d-grid gap-2 border-top pt-2">
          <div className="d-flex align-items-center gap-2">
            <label className="d-grid gap-1 flex-grow-1 overflow-hidden">
              Coupe de cheveux
              <select className="form-select form-select-sm" value={layers.laraHaircut ?? ''}
                onChange={event => setLayers({ laraHaircut: event.currentTarget.value || undefined })}>
                <option value="">Coupe de la variante</option>
                {HAIRCUTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-sm btn-outline-secondary align-self-end"
              aria-label="Coupe aléatoire" title="Coupe aléatoire"
              onClick={() => setLayers({ laraHaircut: chooseOther(HAIRCUTS.map(option => option.value), layers.laraHaircut) })}>
              <i className="bi bi-shuffle" aria-hidden="true" />
            </button>
          </div>
          <div className="d-flex align-items-center gap-2">
            <label className="d-grid gap-1 flex-grow-1">
              Couleur des cheveux
              <select className="form-select form-select-sm" value={layers.laraHairColor ?? ''}
                onChange={event => setLayers({ laraHairColor: event.currentTarget.value || undefined })}>
                <option value="">Couleur d’origine</option>
                {ALL_HAIR_COLORS.map(color => <option key={color} value={color}>{color}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-sm btn-outline-secondary align-self-end"
              aria-label="Couleur aléatoire" title="Couleur aléatoire"
              onClick={() => setLayers({ laraHairColor: chooseOther(ALL_HAIR_COLORS, layers.laraHairColor) })}>
              <i className="bi bi-shuffle" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="d-grid gap-2 border-top pt-2">
          <div className="d-flex align-items-center justify-content-between gap-2">
            <strong>Tenue</strong>
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={randomizeLaraOutfit}>
              <i className="bi bi-shuffle me-1" aria-hidden="true" />Tenue aléatoire
            </button>
          </div>
          {(['laraTop', 'laraBottom'] as const).map(key => (
            <label key={key} className="d-grid gap-1">
              {key === 'laraTop' ? 'Haut' : 'Bas'}
              <select className="form-select form-select-sm" value={layers[key]}
                onChange={event => setLaraClothing(key, event.currentTarget.value as LaraClothing)}>
                {(key === 'laraTop' ? LARA_TOP_SPECS : LARA_BOTTOM_SPECS).map(({ id, label }) => (
                  <option key={id} value={id}>
                    {makeHuman && id === 'native' ? 'Tenue de la variante' : makeHuman && id === 'bikini' ? 'Bikini rouge' : label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {isHoodieTop(layers.laraTop) && (
            <label className="d-grid gap-1">
              Ouverture du zip
              <select className="form-select form-select-sm" value={layers.laraHoodieZip ?? 'closed'}
                onChange={event => setLaraClothing('laraHoodieZip', event.currentTarget.value as LaraHoodieZip)}>
                {LARA_HOODIE_ZIP_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          )}
          <details>
            <summary>Chaussures et accessoires</summary>
            <div className="d-grid gap-1 mt-2">
              {!makeHuman && EMBEDDED_ACCESSORIES.map(renderSwitch)}
              {CLOTHING_ACCESSORIES.map(renderSwitch)}
            </div>
          </details>
        </div>
        <details className="border-top pt-2">
          <summary>Rendu et physique</summary>
          <div className="d-grid gap-1 mt-2">
            {RENDER_OPTIONS.filter(([key]) => !makeHuman || (key !== 'laraRealisticTextures' && key !== 'breastPhysics')).map(renderSwitch)}
            {layers.hairPhysics && <details>
              <summary>Réglages des perruques</summary>
              <div className="d-grid gap-1 mt-2">{WIG_SETTINGS.map(renderRange)}</div>
            </details>}
            {!makeHuman && layers.breastPhysics && <details>
              <summary>Réglages du buste</summary>
              <div className="d-grid gap-1 mt-2">{BREAST_SETTINGS.map(renderRange)}</div>
            </details>}
          </div>
        </details>
      </div>
    </PanelPopover>
  );
}
