import type { LocalMultiActorScene } from './wickedWhimsScenes';
import { resolveSims4PartnerClip, type Sims4CatalogClip } from './sims4Types';

export interface Sims4MultiActorLoop {
  x: Sims4CatalogClip;
  y?: Sims4CatalogClip;
  label: string;
  scene?: LocalMultiActorScene;
}

export function groupSims4CatalogClips(
  allClips: readonly Sims4CatalogClip[],
  clipNames: ReadonlySet<string>,
  multiActorPairs: Record<string, string>,
): { clips: Sims4CatalogClip[]; partnerByLead: Map<string, string> } {
  const seenNames = new Set<string>();
  const grouped: Sims4CatalogClip[] = [];
  const partners = new Map<string, string>();
  for (const clip of allClips) {
    if (clip.sceneId || (clip.actorClipNames && clip.actorClipNames.length >= 2)) {
      grouped.push(clip);
      continue;
    }
    if (seenNames.has(clip.name)) continue;
    const partnerName = resolveSims4PartnerClip(clip.name, (n) => clipNames.has(n), multiActorPairs);
    if (partnerName && partnerName !== clip.name) {
      const isSecondarySuffix = /_(y|b|1)$/i.test(clip.name) && /_(x|a|0)$/i.test(partnerName);
      if (isSecondarySuffix) continue;
      const isPrimarySuffix = /_(x|a|0)$/i.test(clip.name) && /_(y|b|1)$/i.test(partnerName);
      if (!isPrimarySuffix && clip.name.localeCompare(partnerName) > 0) continue;
      seenNames.add(partnerName);
      partners.set(clip.name, partnerName);
    }
    seenNames.add(clip.name);
    grouped.push(clip);
  }
  return { clips: grouped, partnerByLead: partners };
}

export type Sims4MultiActorScene = Sims4MultiActorLoop & { y: Sims4CatalogClip };

export function isSims4MultiActorScene(loop: Sims4MultiActorLoop): loop is Sims4MultiActorScene {
  return loop.y !== undefined;
}

/** All paired native clips shown in the comparison catalogue, including transitions and poses. */
export function listSims4MultiActorScenes(
  clips: readonly Sims4CatalogClip[],
  clipNames: ReadonlySet<string>,
  multiActorPairs: Record<string, string>,
): Sims4MultiActorScene[] {
  const { clips: grouped, partnerByLead } = groupSims4CatalogClips(clips, clipNames, multiActorPairs);
  const byName = new Map(clips.map(clip => [clip.name, clip]));
  return grouped.flatMap(x => {
    const partner = partnerByLead.get(x.name);
    const y = partner ? byName.get(partner) : undefined;
    if (!y) return [];
    const label = x.displayName ?? x.name.replace(/^a2a_/, '').replace(/_(x|y|a|b|0|1)$/i, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
    return [{ x, y, label }];
  });
}

export function listSims4MultiActorLoops(clips: Sims4CatalogClip[], multiActorPairs?: Record<string, string>): Sims4MultiActorLoop[] {
  const names = new Map(clips.filter(clip => clip.prefix === 'a2a').map(clip => [clip.name, clip]));
  const loops: Sims4MultiActorLoop[] = [];
  for (const x of names.values()) {
    const match = /^a2a_(.+)_loop(\d*)_x$/i.exec(x.name);
    if (!match) continue;
    const partnerName = resolveSims4PartnerClip(x.name, name => names.has(name), multiActorPairs);
    const y = partnerName ? names.get(partnerName) : undefined;
    if (!y) continue;
    const [, interaction, number] = match;
    const title = interaction.replace(/_/g, ' ');
    loops.push({ x, y, label: `${title} · Loop${number ? ' ' + Number(number) : ''}` });
  }
  return loops.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}
