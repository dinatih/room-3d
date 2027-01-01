import { Quaternion, Vector3 } from 'three';
import { computeSims4ObjectPlacement, loadSims4ClipPlacement } from '../../../sims4-comparison/sims4ObjectPlacement';
import { SIMS4_CATALOG_PATH, type Sims4CatalogJson, type Sims4ClipPlacement, type Sims4ObjectMeta } from '../../../sims4-comparison/sims4Types';
import { disposeObjectMeshes, loadAurigGlb } from '../aurigRuntime';

const SWEDISH_START = 'swedish_upperBody_start';
const SWEDISH_STOP = 'swedish_upperBody_stop';
export const SPA_MASSAGES = {
  swedish: { label: 'Massage suédois', stages: [SWEDISH_START, 'swedish_upperBodyKnead', 'swedish_upperBodyRub', 'swedish_upperBodyKnead_2', SWEDISH_STOP] },
  deepTissue: { label: 'Massage des tissus profonds', stages: [SWEDISH_START, 'deepTissue_upperBody_1', 'deepTissue_upperBody_2', SWEDISH_STOP] },
  aromatherapy: { label: 'Massage d’aromathérapie', stages: ['aromaTherapy_oilPour', 'swedish_upperBodyKnead', 'aromaTherapy_oilPour_loop', 'swedish_upperBodyRub', SWEDISH_STOP] },
  stone: { label: 'Massage aux pierres chaudes', stages: ['stone_start', 'stone_rub1', 'stone_rub2', 'stone_stop'] },
} as const;
export type SpaMassageStyle = keyof typeof SPA_MASSAGES;

const poseName = (stage: string, role: 'x' | 'y') => `a2a_massageTable_${stage}_${role}`;
const CUSTOMER_IN = 'a2o_massageTable_customer_getIn_x';
const CUSTOMER_OUT = 'a2o_massageTable_customer_getOut_x';
const THERAPIST_IDLE = poseName('massage_loop', 'x');
const SPA_ASSETS = '/animations/sims4/spa';
export const spaMassageAssetPath = (clip: string) => `${SPA_ASSETS.slice(1)}/${clip}.aurig.glb`;

type Mark = { position: [number, number, number]; yaw: number; pelvis: [number, number, number] };
export type SpaMassageStage = {
  customer: string;
  therapist: string;
  duration: number;
  marks: [Mark, Mark];
  attachment: Sims4ClipPlacement['propAttachment'];
  customerTransition: boolean;
};
export type SpaMassagePlan = { label: string; sourceHeight: number; sourceBounds: NonNullable<Sims4ObjectMeta['bbox']>; stages: SpaMassageStage[] };

export function buildSpaMassages(meta: Sims4ObjectMeta, placements: Map<string, Sims4ClipPlacement>, durations: Map<string, number>) {
  if (!meta.bbox || !meta.rigAnchors?.b__ROOT__) throw new Error('Repères de la table de massage du Spa indisponibles.');
  const sourceBounds = meta.bbox;
  const sourceHeight = sourceBounds.max[1] * 100;
  const placement = (name: string) => {
    const clip = placements.get(name);
    if (!clip) throw new Error(`Repère de massage introuvable : ${name}`);
    return clip;
  };
  const duration = (name: string) => {
    const value = durations.get(name);
    if (!value) throw new Error(`Durée de massage introuvable : ${name}`);
    return value;
  };
  function stage(therapist: string, customer: string, customerTransition = false): SpaMassageStage {
    const giver = placement(therapist);
    const receiver = placement(customer);
    // The standing role is anchored using the native table subroot. A customer
    // transition keeps its own reference frame while getting onto or off the table.
    const pair = computeSims4ObjectPlacement(giver, meta, 'massagetable',
      [customerTransition ? placement(poseName(SWEDISH_START, 'y')) : receiver]);
    const entry = customerTransition ? computeSims4ObjectPlacement(receiver, meta, 'massagetable') : pair;
    const mark = (p: typeof pair, clip: Sims4ClipPlacement, partner = false): Mark => {
      if (p.unresolvedRootIk || p.missingObjectReference) throw new Error(`Ancrage de massage non résolu : ${clip.clip}`);
      const pose = partner ? p.partners[0] : { position: p.leadPosition, yaw: p.leadYaw, quaternion: p.leadQuaternion };
      const inverse = new Quaternion(...p.objectQuaternion).invert();
      const rot = pose.quaternion ? new Quaternion(...pose.quaternion) : new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), pose.yaw);
      rot.premultiply(inverse);
      const forward = new Vector3(0, 0, 1).applyQuaternion(rot);
      const position = new Vector3(...pose.position).sub(new Vector3(...p.objectPosition)).applyQuaternion(inverse);
      const pelvis = new Vector3(...clip.rootBindStartPos).multiplyScalar(100).applyQuaternion(rot).add(position);
      return { position: position.toArray(), yaw: Math.atan2(forward.x, forward.z), pelvis: pelvis.toArray() };
    };
    return {
      therapist, customer, customerTransition,
      duration: customerTransition ? duration(customer) : Math.max(duration(therapist), duration(customer)),
      marks: [mark(entry, receiver, !customerTransition), mark(pair, giver)],
      attachment: giver.propAttachment,
    };
  }
  const getIn = stage(THERAPIST_IDLE, CUSTOMER_IN, true);
  const getOut = stage(THERAPIST_IDLE, CUSTOMER_OUT, true);
  return new Map((Object.keys(SPA_MASSAGES) as SpaMassageStyle[]).map(style => {
    const spec = SPA_MASSAGES[style];
    const stages = spec.stages.map(name => stage(poseName(name, 'x'), poseName(name, 'y')));
    return [style, { label: spec.label, sourceHeight, sourceBounds, stages: [getIn, ...stages, getOut] } satisfies SpaMassagePlan];
  }));
}

let pending: Promise<ReturnType<typeof buildSpaMassages>> | undefined;
export function loadSpaMassages() {
  pending ??= (async () => {
    const signal = new AbortController().signal;
    const stems = new Set(Object.values(SPA_MASSAGES).flatMap(style => [...style.stages]));
    const names = [CUSTOMER_IN, CUSTOMER_OUT, THERAPIST_IDLE, ...[...stems].flatMap(stem => [poseName(stem, 'x'), poseName(stem, 'y')])];
    const [response, meta, ...clips] = await Promise.all([
      fetch(SIMS4_CATALOG_PATH),
      loadAurigGlb(`${SPA_ASSETS}/obj_massagetable.glb`).then(({ scene }) => {
        const meta = scene.userData as Sims4ObjectMeta;
        disposeObjectMeshes(scene, { disposeSkeleton: true });
        return meta;
      }),
      ...names.map(name => loadSims4ClipPlacement(name, signal, `${SPA_ASSETS}/${name}.placement.json`)),
    ]);
    if (!response.ok) throw new Error(`Catalogue du Spa : HTTP ${response.status}`);
    const catalog: Sims4CatalogJson = await response.json();
    return buildSpaMassages(meta, new Map(clips.map(clip => [clip.clip, clip])),
      new Map(catalog.clips.map(row => [row[0], row[4]])));
  })().catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}
