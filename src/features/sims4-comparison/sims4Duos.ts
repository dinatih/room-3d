import type { LocalDuoScene } from './wickedWhimsScenes';
import { resolveSims4DuoPartnerClip, type Sims4CatalogClip } from './sims4Types';

export interface Sims4DuoLoop {
  x: Sims4CatalogClip;
  y?: Sims4CatalogClip;
  label: string;
  scene?: LocalDuoScene;
}

export function listSims4DuoLoops(clips: Sims4CatalogClip[], duoPairs?: Record<string, string>): Sims4DuoLoop[] {
  const names = new Map(clips.filter(clip => clip.prefix === 'a2a').map(clip => [clip.name, clip]));
  const loops: Sims4DuoLoop[] = [];
  for (const x of names.values()) {
    const match = /^a2a_(.+)_loop(\d*)_x$/i.exec(x.name);
    if (!match) continue;
    const partnerName = resolveSims4DuoPartnerClip(x.name, name => names.has(name), duoPairs);
    const y = partnerName ? names.get(partnerName) : undefined;
    if (!y) continue;
    const [, interaction, number] = match;
    const title = interaction.replace(/_/g, ' ');
    loops.push({ x, y, label: `${title} · Loop${number ? ' ' + Number(number) : ''}` });
  }
  return loops.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
}
