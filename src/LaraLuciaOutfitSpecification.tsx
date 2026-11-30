import { useState } from 'react';

export const parameterLabels = {
  neckline: 'Encolure',
  sleeveLength: 'Manches',
  length: 'Longueur',
  fit: 'Ajustement',
} as const;

export type Parameter = keyof typeof parameterLabels;
export type OutfitParameters = Partial<Record<Parameter, string>>;

export const parameterKeys = Object.keys(parameterLabels) as Parameter[];

export const parameterValues: Record<Parameter, Record<string, string>> = {
  neckline: {
    round: 'Col rond', scoop: 'Col U', v_neck: 'Col V', turtleneck: 'Col roulé',
    stand_collar: 'Col montant', point_collar: 'Col chemise', collar_only: 'Col seul',
    cuban_collar: 'Col cubain', lapel: 'Col à revers', hood: 'Capuche',
    halter: 'Col américain', keyhole_halter: 'Col américain à ouverture',
    asymmetric: 'Encolure asymétrique', strapless: 'Bandeau', sweetheart: 'Encolure cœur',
  },
  sleeveLength: {
    sleeveless: 'Sans manches', short: 'Manches courtes',
    three_quarter: 'Manches trois-quarts', long: 'Manches longues',
  },
  length: {
    cropped: 'Court au-dessus de la taille', waist: 'Taille', hip: 'Hanches',
    brief: 'Bassin', thigh: 'Mi-cuisse', knee: 'Genou', midi: 'Midi',
    maxi: 'Maxi', ankle: 'Cheville', full_length: 'Longueur entière',
  },
  fit: {
    fitted: 'Ajustée', skinny: 'Moulante', straight: 'Droite', loose: 'Ample', flared: 'Évasée',
  },
};

const categories: Record<string, string> = {
  'Brassière': 'bra',
  'Maillot de bain': 'swimwear',
  'Débardeur': 'tank_top',
  'T-shirt': 't_shirt',
  'Chemise': 'shirt',
  'Haut': 'top',
  'Haut de sport': 'sports_top',
  'Sweat et hoodie': 'sweatshirt',
  'Veste': 'jacket',
  'Robe': 'dress',
  'Combinaison': 'jumpsuit',
  'Salopette': 'overalls',
  'Body': 'bodysuit',
  'Pantalon': 'trousers',
  'Jean': 'jeans',
  'Short': 'shorts',
  'Jupe': 'skirt',
  'Paréo': 'sarong',
  'Ensemble': 'outfit',
  'Bijou': 'jewelry',
  'Montre': 'watch',
  'Lunettes': 'eyewear',
  'Couvre-chef': 'headwear',
  'Masque': 'facewear',
};

type Outfit = {
  id: string;
  title: string;
  type: string;
  board: string;
  material: string;
  options: string[];
  parameters?: OutfitParameters;
};

type Layering = { layer: number; slots: string[] };
const baseTop: Layering = { layer: 2, slots: ['top'] };
const baseBottom: Layering = { layer: 2, slots: ['bottom'] };
const baseOnePiece: Layering = { layer: 2, slots: ['top', 'bottom'] };
const proposedLayers: Record<string, Layering> = {
  bra: { layer: 1, slots: ['underwear_top'] },
  bodysuit: { layer: 1, slots: ['underwear_top', 'underwear_bottom'] },
  tank_top: baseTop,
  t_shirt: baseTop,
  shirt: baseTop,
  top: baseTop,
  sports_top: baseTop,
  sweatshirt: baseTop,
  jacket: { layer: 3, slots: ['outerwear_top'] },
  dress: baseOnePiece,
  jumpsuit: baseOnePiece,
  overalls: baseOnePiece,
  trousers: baseBottom,
  jeans: baseBottom,
  shorts: baseBottom,
  skirt: baseBottom,
  sarong: { layer: 3, slots: ['outerwear_bottom'] },
  watch: { layer: 4, slots: ['wrist_accessory'] },
  eyewear: { layer: 4, slots: ['eyewear'] },
  headwear: { layer: 4, slots: ['headwear'] },
  facewear: { layer: 4, slots: ['facewear'] },
};

const accessoryCategories = new Set(['jewelry', 'watch', 'eyewear', 'headwear', 'facewear']);
const referenceRed = '#b80f20';

function getLayering(item: Outfit, category: string) {
  if (category === 'swimwear') {
    const slots = /^Bas\b/i.test(item.title) ? ['underwear_bottom']
      : /^(Haut|Bandeau)\b/i.test(item.title) ? ['underwear_top']
        : ['underwear_top', 'underwear_bottom'];
    return { layer: 1, slots };
  }
  if (category === 'jewelry') {
    const slots = /^(Boucles|Créoles)/i.test(item.title) ? ['ear_accessory']
      : /^(Bracelet|Joncs|Duo de joncs|Trio de joncs)/i.test(item.title) ? ['wrist_accessory']
        : /^Chaînes de corps/i.test(item.title) ? ['body_accessory'] : ['neck_accessory'];
    return { layer: 4, slots };
  }
  return proposedLayers[category];
}

export function LaraLuciaOutfitSpecification({ item }: { item: Outfit }) {
  const category = categories[item.type];
  if (!category) throw new Error(`Catégorie de vêtement inconnue pour ${item.id}`);
  const layering = getLayering(item, category);
  const [parameters, setParameters] = useState<OutfitParameters>(item.parameters ?? {});
  const [color, setColor] = useState(referenceRed);
  const [copyStatus, setCopyStatus] = useState('');

  const json = JSON.stringify({
    id: item.id,
    name: item.title,
    category,
    ...parameters,
    color,
    ...(item.material && { material: item.material }),
    ...(item.options.length > 0 && { options: item.options }),
    ...(layering && { proposedLayering: layering }),
    source: { kind: 'reference_board', board: item.board },
    targetCharacter: 'lara',
    validationStatus: 'unverified',
  }, null, 2);

  return (
    <section className="p-3 p-md-4 border-top" aria-labelledby="outfit-spec-title">
      <h3 id="outfit-spec-title" className="h5">Configuration pour Lara</h3>
      <p className="small text-body-secondary">Modifie les paramètres avant de transmettre la fiche à Blender.</p>
      <div className="row g-2">
        {!accessoryCategories.has(category) && parameterKeys.map(key => (
          <div className="col-6 col-lg-3" key={key}>
            <label htmlFor={`outfit-config-${key}`} className="form-label small mb-1">{parameterLabels[key]}</label>
            <select id={`outfit-config-${key}`} className="form-select form-select-sm" value={parameters[key] ?? ''}
              onChange={event => {
                const value = event.target.value;
                setParameters(previous => ({ ...previous, [key]: value || undefined }));
                setCopyStatus('');
              }}>
              <option value="">Non renseigné</option>
              {Object.entries(parameterValues[key]).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </div>
        ))}
        <div className="col-auto">
          <label htmlFor="outfit-config-color" className="form-label small mb-1">Couleur cible</label>
          <input id="outfit-config-color" type="color" className="form-control form-control-color"
            value={color} onChange={event => { setColor(event.target.value); setCopyStatus(''); }} />
        </div>
      </div>
      {layering && (
        <p className="small mt-3 mb-2">
          Couche proposée {layering.layer} · <code>{layering.slots.join(', ')}</code>
        </p>
      )}
      <div className="d-flex flex-wrap align-items-center gap-2 mt-3 mb-2">
        <label htmlFor="outfit-config-json" className="fw-semibold">Configuration JSON</label>
        <button type="button" className="btn btn-sm btn-dark" onClick={async () => {
          try {
            await navigator.clipboard.writeText(json);
            setCopyStatus('JSON copié.');
          } catch {
            setCopyStatus('Sélectionne le JSON ci-dessous pour le copier.');
          }
        }}>Copier le JSON</button>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => {
          setParameters(item.parameters ?? {});
          setColor(referenceRed);
          setCopyStatus('');
        }}>Rétablir la référence</button>
        <small role="status">{copyStatus}</small>
      </div>
      <textarea id="outfit-config-json" className="form-control font-monospace small" rows={7} value={json} readOnly />
    </section>
  );
}
