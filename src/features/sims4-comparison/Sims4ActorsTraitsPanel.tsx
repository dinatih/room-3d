import { useEffect, useState } from 'react';
import type { SIMS4_REAL_VARIANTS } from './sims4Variants';
import {
  pickRandomSims4Outfit,
  type Sims4ClothingIndexJson,
  type Sims4OutfitSelection,
} from './sims4Types';

export interface ResolvedSims4Actor {
  actorIndex: number;
  label: string;
  roleLabel: string;
  variant: (typeof SIMS4_REAL_VARIANTS)[number];
  heightCm: number;
  outfit: Sims4OutfitSelection | null;
  sourceKind: 'default' | 'random' | 'nude';
  glbPath: string;
  clipName: string | null;
}

const DEFAULT_REAL_SIM_OUTFIT = {
  top: 'yfTop_TshirtRolled_WhiteNavy',
  bottom: 'yfBottom_SkinnyLeather_Black',
  shoes: 'yfShoes_AnklePixie_Black',
  hair: 'yfHair_PonyMidBraid_Brown',
} as const;

export function buildExtraPartnerOutfits(
  clothingIndex: Sims4ClothingIndexJson,
  fittedShortOnly: boolean,
  count = 8,
): Sims4OutfitSelection[] {
  const outfits: Sims4OutfitSelection[] = [];
  for (let i = 0; i < count; i++) {
    const outfit = pickRandomSims4Outfit(clothingIndex, fittedShortOnly);
    if (!outfit) return [];
    outfits.push(outfit);
  }
  return outfits;
}

export function formatSims4OutfitSpec(
  morphId: ResolvedSims4Actor['variant']['id'],
  outfit: Sims4OutfitSelection,
): string {
  const mainToken = outfit.mainType === 'n' ? 'n' : `${outfit.mainType}${outfit.mainIdx}`;
  return `${morphId}_${mainToken}_${outfit.bottomIdx}_${outfit.shoesIdx}_${outfit.hairIdx}`;
}

export function buildSims4ActorPresetPayload(actor: ResolvedSims4Actor) {
  const base = {
    actor: `${actor.label} (${actor.roleLabel})`,
    morph: actor.variant.id,
    morphLabel: actor.variant.badge,
    heightCm: Number(actor.heightCm.toFixed(1)),
    breastIntensity: actor.variant.breastIntensity,
  };

  if (!actor.outfit) {
    return {
      ...base,
      ...DEFAULT_REAL_SIM_OUTFIT,
      glbPath: actor.glbPath,
      ...(actor.clipName ? { clip: actor.clipName } : {}),
    };
  }

  const outfitSpec = formatSims4OutfitSpec(actor.variant.id, actor.outfit);
  const indices = {
    mainType: actor.outfit.mainType,
    mainIdx: actor.outfit.mainIdx,
    bottomIdx: actor.outfit.bottomIdx,
    shoesIdx: actor.outfit.shoesIdx,
    hairIdx: actor.outfit.hairIdx,
  };

  if (actor.outfit.mainType === 'n') {
    return {
      ...base,
      nude: true,
      hair: actor.outfit.hairName,
      outfitSpec,
      indices,
      glbPath: actor.glbPath,
      ...(actor.clipName ? { clip: actor.clipName } : {}),
    };
  }

  if (actor.outfit.mainType === 'f') {
    return {
      ...base,
      fullBody: actor.outfit.mainName,
      shoes: actor.outfit.shoesName,
      hair: actor.outfit.hairName,
      outfitSpec,
      indices,
      glbPath: actor.glbPath,
      ...(actor.clipName ? { clip: actor.clipName } : {}),
    };
  }

  return {
    ...base,
    top: actor.outfit.mainName,
    bottom: actor.outfit.bottomName,
    shoes: actor.outfit.shoesName,
    hair: actor.outfit.hairName,
    outfitSpec,
    indices,
    glbPath: actor.glbPath,
    ...(actor.clipName ? { clip: actor.clipName } : {}),
  };
}

function OutfitSlotRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="d-flex flex-wrap align-items-baseline gap-1">
      <span className="text-secondary">{label} :</span>
      <span className="font-monospace text-body text-break">{value}</span>
    </div>
  );
}

export function Sims4ActorsTraitsPanel({
  actors,
  canRandomize,
  duoPage,
  onRandomizeActor,
}: {
  actors: ResolvedSims4Actor[];
  canRandomize: boolean;
  duoPage: boolean;
  onRandomizeActor: (actorIndex: number) => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [manualCopyJson, setManualCopyJson] = useState<string | null>(null);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  const copyPayload = async (key: string, payload: unknown) => {
    const json = JSON.stringify(payload, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setCopiedKey(key);
      setManualCopyJson(null);
    } catch {
      setManualCopyJson(json);
    }
  };

  if (actors.length === 0) return null;

  return (
    <div className="pt-2 border-top d-flex flex-column gap-2" aria-label="Paramètres des Sims actifs">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <span className="small fw-semibold">
          Paramètres des Sims ({actors.length})
        </span>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary py-0 px-2"
          onClick={() => void copyPayload('all', actors.map(buildSims4ActorPresetPayload))}
          title="Copier les paramètres JSON de tous les Sims affichés"
        >
          <i className="bi bi-clipboard me-1" aria-hidden="true" />
          {copiedKey === 'all' ? 'Tout copié' : actors.length > 1 ? 'Copier tout (JSON)' : 'Copier JSON'}
        </button>
      </div>

      <div className="d-flex flex-column gap-2">
        {actors.map((actor) => {
          const copyKey = `actor-${actor.actorIndex}`;
          const outfit = actor.outfit;
          const outfitSpec = outfit ? formatSims4OutfitSpec(actor.variant.id, outfit) : null;
          const badgeClass =
            actor.sourceKind === 'random'
              ? 'text-bg-success'
              : actor.sourceKind === 'nude'
                ? 'text-bg-dark'
                : 'text-bg-secondary';
          const badgeText =
            actor.sourceKind === 'random'
              ? 'Aléatoire'
              : actor.sourceKind === 'nude'
                ? 'Nu'
                : 'Défaut';

          return (
            <div key={actor.actorIndex} className="border rounded p-2 bg-body-tertiary d-flex flex-column gap-1 small">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-1">
                <div className="d-flex flex-wrap align-items-center gap-1">
                  <strong>{actor.label}</strong>
                  <span className="text-secondary">{actor.roleLabel}</span>
                  <span className="badge text-bg-light text-dark border font-monospace">
                    {actor.variant.id} · {actor.heightCm.toFixed(1)} cm
                  </span>
                  <span className={`badge ${badgeClass}`}>{badgeText}</span>
                </div>
                <div className="d-flex align-items-center gap-1">
                  {canRandomize && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success py-0 px-1"
                      onClick={() => onRandomizeActor(actor.actorIndex)}
                      title={`Re-tirer aléatoirement ${actor.label}`}
                      aria-label={`Re-tirer aléatoirement ${actor.label}`}
                    >
                      <i className="bi bi-shuffle" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary py-0 px-2"
                    onClick={() => void copyPayload(copyKey, buildSims4ActorPresetPayload(actor))}
                    title={`Copier les paramètres JSON de ${actor.label}`}
                  >
                    {copiedKey === copyKey ? 'Copié' : 'Copier JSON'}
                  </button>
                </div>
              </div>

              {actor.actorIndex === 0 && (
                <div className="text-secondary">
                  {duoPage
                    ? 'Carte « Vrai Sim Texturé » (Dinatih sur la première carte).'
                    : 'Carte « Vrai Sim Texturé » (Dinatih / Lara / Lucia sur leurs cartes dédiées).'}
                </div>
              )}

              <div className="d-flex flex-column gap-1">
                {!outfit ? (
                  <>
                    <OutfitSlotRow label="Haut (top)" value={DEFAULT_REAL_SIM_OUTFIT.top} />
                    <OutfitSlotRow label="Bas (bottom)" value={DEFAULT_REAL_SIM_OUTFIT.bottom} />
                    <OutfitSlotRow label="Chaussures" value={DEFAULT_REAL_SIM_OUTFIT.shoes} />
                    <OutfitSlotRow label="Coiffure (hair)" value={DEFAULT_REAL_SIM_OUTFIT.hair} />
                  </>
                ) : outfit.mainType === 'n' ? (
                  <>
                    <OutfitSlotRow label="Tenue" value="Nu" />
                    <OutfitSlotRow label="Coiffure (hair)" value={outfit.hairName} />
                  </>
                ) : outfit.mainType === 'f' ? (
                  <>
                    <OutfitSlotRow label="Tenue (fullBody)" value={outfit.mainName} />
                    <OutfitSlotRow label="Chaussures" value={outfit.shoesName} />
                    <OutfitSlotRow label="Coiffure (hair)" value={outfit.hairName} />
                  </>
                ) : (
                  <>
                    <OutfitSlotRow label="Haut (top)" value={outfit.mainName} />
                    <OutfitSlotRow label="Bas (bottom)" value={outfit.bottomName ?? ''} />
                    <OutfitSlotRow label="Chaussures" value={outfit.shoesName} />
                    <OutfitSlotRow label="Coiffure (hair)" value={outfit.hairName} />
                  </>
                )}
                {outfitSpec && <OutfitSlotRow label="Spec" value={outfitSpec} />}
              </div>
            </div>
          );
        })}
      </div>

      {manualCopyJson && (
        <div className="d-flex flex-column gap-1">
          <div className="d-flex justify-content-between align-items-center">
            <span className="text-danger">Copie automatique bloquée — sélectionnez le JSON :</span>
            <button type="button" className="btn btn-sm btn-link p-0" onClick={() => setManualCopyJson(null)}>
              Fermer
            </button>
          </div>
          <textarea
            className="form-control form-control-sm font-monospace"
            rows={5}
            readOnly
            value={manualCopyJson}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </div>
  );
}
