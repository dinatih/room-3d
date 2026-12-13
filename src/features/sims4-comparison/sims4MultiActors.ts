import type { LocalDuoScene } from './wickedWhimsScenes';
import { resolveSims4PartnerClip, type Sims4CatalogClip } from './sims4Types';

export interface Sims4MultiActorLoop {
  x: Sims4CatalogClip;
  y?: Sims4CatalogClip;
  label: string;
  scene?: LocalDuoScene;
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
