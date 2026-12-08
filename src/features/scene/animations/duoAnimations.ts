export interface DuoAnimationDef {
  id: string;
  label: string;
  icon: string;
  isCombat: boolean;
  animA: string;
  animB: string;
  rotB?: number;
  offsetB?: [number, number, number];
  duration: number;
  tags?: string[];
}

export const DUO_ANIMATIONS: DuoAnimationDef[] = [];

export function getAllDuoAnimationIds(): string[] { return []; }
export function getDuoAnimationDef(_id?: string): DuoAnimationDef | undefined { return undefined; }
export function getDuoAnimationForClip(_id?: string): DuoAnimationDef | undefined { return undefined; }

/** Dans l'appartement, Xbot participe uniquement aux duos de combat. */
export function canCharacterPerformDuo(characterId: string, def: DuoAnimationDef): boolean {
  return characterId !== 'xbot' || def.isCombat;
}

/** Participants réellement affichés dans un aperçu, sans modifier la fiche ouverte. */
export function resolveDuoPreviewParticipants(leaderId = 'native', partnerId?: string): { leaderId: string; partnerId: string } {
  const partner = partnerId && partnerId !== leaderId
    ? partnerId
    : leaderId === 'native' ? 'rosanna' : 'native';
  return { leaderId, partnerId: partner };
}
