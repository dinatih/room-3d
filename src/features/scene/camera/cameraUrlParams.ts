import type { ArrowControl, CameraMode, CameraMovement, CameraTarget, OrbitMouseMode } from './types';
import { CAMERA_SUBJECTS, isSimsCameraSubject, resolveCameraSubject } from './cameraSubjects';

export type CameraProjection = 'persp' | 'ortho';

export const CAMERA_POS_ALIASES: Record<string, string> = {
  north: 'north',
  'north-east': 'north-east',
  east: 'east',
  'south-east': 'south-east',
  south: 'south',
  'south-west': 'south-west',
  west: 'west',
  'north-west': 'north-west',
  top: 'top',
  bottom: 'bottom',
};

function readRawUrlParams(): URLSearchParams {
  let search = typeof window === 'undefined' ? '' : window.location.search;
  if (!search && typeof window !== 'undefined' && window.location.hash.includes('?')) {
    search = window.location.hash.substring(window.location.hash.indexOf('?'));
  }
  return new URLSearchParams(search);
}

export type RaytracingPreset = 'debug' | 'iso' | 'magazine';

export function getRaytracingPreset(params?: URLSearchParams): RaytracingPreset | null {
  const value = (params ?? readRawUrlParams()).get('raytracing')?.trim().toLowerCase();
  if (value === 'debug' || value === 'iso' || value === 'magazine') return value;
  return null;
}

export function isRaytracingUrl(params?: URLSearchParams): boolean {
  return getRaytracingPreset(params) !== null;
}

export function getDefaultRaytracingUrl(preset: RaytracingPreset = 'debug'): string {
  if (typeof window === 'undefined') return `?raytracing=${preset}`;
  return `${window.location.pathname}?raytracing=${preset}`;
}

const UI_VISIBILITY_PARAMS = ['ui', 'hideui', 'showui', 'show-ui', 'noui', 'cacherui', 'cacher-ui', 'hide-ui', 'no-ui'] as const;

export function isHaUrl(params?: URLSearchParams): boolean {
  return (params ?? readRawUrlParams()).get('ha') === '1';
}

export function getUrlParams(): URLSearchParams {
  const params = readRawUrlParams();
  const raytracingPreset = getRaytracingPreset(params);
  if (raytracingPreset === 'debug') {
    for (const key of ['fpv', 'follow', 'cameraPos']) params.delete(key);
    params.set('target', 'studio');
    params.set('projection', 'persp');
    params.set('cameraMovement', 'fix');
    params.set('skipIntro', '1');
  } else if (raytracingPreset === 'iso' || raytracingPreset === 'magazine') {
    for (const key of ['fpv', 'follow']) params.delete(key);
    params.set('target', 'studio');
    params.set('projection', 'ortho');
    if (!params.has('cameraPos')) params.set('cameraPos', 'north-west');
    params.set('cameraMovement', 'fix');
    params.set('skipIntro', '1');
  }
  if (params.get('ha') === '1') {
    if (!params.has('projection')) params.set('projection', 'ortho');
    if (!params.has('mouseMode')) params.set('mouseMode', 'rotate');
    if (!params.has('cameraPos')) params.set('cameraPos', 'north-west');
    if (!params.has('skipIntro')) params.set('skipIntro', '1');
    if (!params.has('characters')) params.set('characters', '0');
    if (!params.has('animals')) params.set('animals', '0');
    if (!params.has('robots')) params.set('robots', '0');
    if (!params.has('decor')) params.set('decor', '0');
    if (!params.has('mirrors')) params.set('mirrors', '0');
    if (!params.has('shadows')) params.set('shadows', '0');
    if (!params.has('moonShadows')) params.set('moonShadows', '0');
    if (!params.has('weather')) params.set('weather', '0');
    if (!UI_VISIBILITY_PARAMS.some(flag => params.has(flag))) params.set('ui', '0');
  }
  return params;
}

function writeUrl(update: (params: URLSearchParams) => void) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const hashOnly = !url.search;
  url.search = getUrlParams().toString();
  for (const key of ['mode', 'camera', 'cam']) url.searchParams.delete(key);
  const separator = url.hash.indexOf('?');
  if (separator >= 0) {
    const hashParams = new URLSearchParams(url.hash.slice(separator + 1));
    for (const key of ['mode', 'camera', 'cam']) hashParams.delete(key);
    const query = hashOnly ? '' : hashParams.toString();
    url.hash = url.hash.slice(0, separator) + (query ? `?${query}` : '');
  }
  update(url.searchParams);
  window.history.replaceState(null, '', url.toString());
}

export function parseUrlCameraProjection(): CameraProjection {
  if (typeof window === 'undefined') return 'persp';
  const params = getUrlParams();
  return params.get('projection')?.toLowerCase() === 'ortho' ? 'ortho' : 'persp';
}

export function parseUrlCameraElevation(): number {
  const raw = typeof window === 'undefined' ? null : getUrlParams().get('cameraElevation');
  if (raw === null) return 45;
  const elevation = Number(raw);
  if (!raw.trim() || !Number.isFinite(elevation) || elevation < -90 || elevation > 90) {
    throw new Error(`Élévation de caméra invalide : ${raw}`);
  }
  return elevation;
}

export function updateUrlCameraElevation(elevation: number) {
  writeUrl(params => params.set('cameraElevation', String(elevation)));
}

/** ?skipIntro=1 skips the launch countdown and camera flight after loading. */
export function parseUrlSkipIntro(): boolean {
  if (typeof window === 'undefined') return false;
  const value = getUrlParams().get('skipIntro')?.trim().toLowerCase();
  return value === '' || value === '1' || value === 'true' || value === 'on';
}

/** cameraPos describes the viewing angle; target identifies the observed subject. */
export function parseUrlCameraPos(): { type: 'angle'; posKey: string } | null {
  if (typeof window === 'undefined') return null;
  const value = getUrlParams().get('cameraPos')?.trim().toLowerCase();
  return value && CAMERA_POS_ALIASES[value] ? { type: 'angle', posKey: CAMERA_POS_ALIASES[value] } : null;
}

export function parseUrlActiveCameraPosKey(): string | null {
  const parsed = parseUrlCameraPos();
  return parsed?.type === 'angle' ? parsed.posKey : null;
}

export function updateUrlCameraPos(posKey: string | null) {
  writeUrl(params => {
    params.delete('cameraView');
    if (posKey && posKey !== 'front') {
      params.set('cameraPos', posKey);
    } else {
      params.delete('cameraPos');
      params.delete('cameraPosition');
      params.delete('camPos');
      params.delete('pos');
    }
  });
}

/** target is independent of mode and of the active human's character parameter. */
export function parseUrlCameraTarget(): CameraTarget | null {
  if (typeof window === 'undefined') return null;
  const params = getUrlParams();
  const shorthand = ['fpv', 'follow'].map(key => params.get(key)?.trim().toLowerCase())
    .find(value => value && !['0', '1', 'true', 'false', 'yes', 'no', 'on', 'off'].includes(value));
  const raw = (params.get('target') ?? params.get('cameraTarget') ?? shorthand)?.trim().toLowerCase();
  if (!raw) return null;
  const subject = resolveCameraSubject(raw);
  if (subject) return subject;
  if (raw === 'studio' || raw === 'plane') return raw;
  if (raw === 'inventoryobjectgrid') return 'inventoryObjectGrid';
  throw new Error(`Cible caméra inconnue : ${raw}`);
}

export function parseUrlCameraSubject() {
  const target = parseUrlCameraTarget();
  return target ? resolveCameraSubject(target) ?? null : null;
}

export function updateUrlCameraTarget(target: CameraTarget | null) {
  writeUrl(params => {
    params.delete('cameraTarget');
    const subject = target && resolveCameraSubject(target);
    const value = CAMERA_SUBJECTS.find(choice => choice.id === subject)?.target ?? target;
    if (value && !(value === 'character' && parseUrlCameraMode() === 'fpv')) params.set('target', value);
    else params.delete('target');
  });
}

/** Shared links distinguish camera orbit from PNJ movement in the same Follow view. */
export function parseUrlArrowControl(target: CameraTarget | null = parseUrlCameraTarget()): ArrowControl {
  const raw = typeof window === 'undefined' ? null : getUrlParams().get('arrowControl');
  if (raw !== null && raw !== 'camera' && raw !== 'character') throw new Error(`Contrôle des flèches inconnu : ${raw}`);
  if (isSimsCameraSubject(target)) return 'camera';
  return parseUrlCameraMode() === 'fpv' ? 'character' : raw ?? 'camera';
}

export function updateUrlArrowControl(control: ArrowControl, target: CameraTarget | null = parseUrlCameraTarget()) {
  const defaultControl = parseUrlCameraMode() === 'fpv' && !isSimsCameraSubject(target) ? 'character' : 'camera';
  writeUrl(params => {
    if (control === defaultControl) params.delete('arrowControl');
    else params.set('arrowControl', control);
  });
}

/**
 * Analyse l'URL pour le mouvement de la caméra : 'fix' | 'orbit' | 'follow'.
 */
export function parseUrlCameraMovement(): CameraMovement {
  if (typeof window === 'undefined') return 'fix';
  const raw = getUrlParams().get('cameraMovement')?.trim().toLowerCase();
  if (raw === 'orbit' || raw === 'follow') return raw;
  return 'fix';
}

export function updateUrlCameraMovement(movement: CameraMovement) {
  writeUrl(params => {
    if (movement !== 'fix') params.set('cameraMovement', movement);
    else params.delete('cameraMovement');
  });
}

/**
 * Analyse l'URL pour le mode souris (rotate vs translate).
 */
export function parseUrlMouseMode(): OrbitMouseMode | null {
  if (typeof window === 'undefined') return null;
  const raw = getUrlParams().get('mouseMode')?.trim().toLowerCase();
  if (raw === 'rotate' || raw === 'rot') return 'rotate';
  if (raw === 'translate' || raw === 'trans') return 'translate';
  return null;
}

export function updateUrlCameraProjection(projection: CameraProjection) {
  writeUrl(params => {
    if (projection === 'ortho') params.set('projection', projection);
    else params.delete('projection');
  });
}

/**
 * Indique si l'URL contient des paramètres explicites de caméra / mode d'affichage.
 */
export function hasExplicitCameraUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = getUrlParams();
  return (
    parseUrlCameraTarget() !== null ||
    params.has('fpv') ||
    params.has('follow') ||
    params.has('cameraPos') ||
    params.has('projection') ||
    params.has('cameraMovement') ||
    params.has('flight') ||
    isRaytracingUrl(params) ||
    isHaUrl(params)
  );
}

/**
 * Analyse l'URL pour détecter le mode caméra initial :
 *  - Mode FPV par défaut (entrée en scène dynamique FPV -> Follow -> Studio)
 *  - fpv=subject et follow=subject sélectionnent aussi la cible
 *  - Orbit pour une cible statique ou un angle de position
 */
export function parseUrlCameraMode(): CameraMode {
  if (typeof window === 'undefined') return 'orbit';
  const posParsed = parseUrlCameraPos();

  const params = getUrlParams();
  const target = parseUrlCameraTarget();

  if (params.has('fpv')) {
    const val = params.get('fpv')?.trim().toLowerCase();
    if (!['0', 'false', 'no', 'off'].includes(val ?? '')) return 'fpv';
  }

  if (params.has('follow')) {
    const val = params.get('follow')?.trim().toLowerCase();
    if (!['0', 'false', 'no', 'off'].includes(val ?? '')) return 'follow';
  }

  if (params.has('fpv')) return 'orbit';
  if (isSimsCameraSubject(target)) return 'follow';
  if ((target && !resolveCameraSubject(target)) || posParsed?.type === 'angle' || parseUrlCameraProjection() === 'ortho' || parseUrlCameraMovement() === 'orbit') return 'orbit';
  if (!target) return 'fpv';
  return 'fpv';
}

/**
 * Met à jour l'URL avec le mode caméra actif sans recharger la page
 */
export function updateUrlCameraMode(mode: CameraMode, target: CameraTarget | null = parseUrlCameraTarget()) {
  writeUrl(params => {
    for (const key of ['cameraTarget', 'orbit', 'fpv', 'follow']) params.delete(key);
    const subject = target && resolveCameraSubject(target);
    const value = CAMERA_SUBJECTS.find(choice => choice.id === subject)?.target ?? target;
    if (value && !(value === 'character' && mode === 'fpv')) params.set('target', value);
    else params.delete('target');
    if (mode === 'fpv') {
      for (const key of ['cameraPos', 'cameraElevation', 'projection', 'cameraMovement']) params.delete(key);
      if (!subject || isSimsCameraSubject(subject) || subject === 'character') params.set('fpv', '1');
    } else if (mode === 'follow') params.set('follow', '1');
    else {
      if (!value) params.set('target', 'studio');
      if (subject && !params.has('cameraPos')) params.set('cameraPos', 'north-west');
      if (mode === 'iso' || mode === 'top') params.set('projection', 'ortho');
      if (mode === 'top') {
        params.set('cameraPos', 'west');
        params.set('cameraElevation', '90');
      }
    }
  });
}

/**
 * Analyse l'URL pour déterminer si l'interface (UI) doit être masquée au chargement.
 * Supporte :
 *  - ?ui=0, ?ui=false, ?ui=hide, ?ui=hidden, ?ui=off, ?ui=cacher -> true (masquée)
 *  - ?ui=1, ?ui=true, ?ui=show, ?ui=visible, ?ui=on, ?ui=afficher -> false (affichée)
 *  - Drapeaux sans valeur : ?hideui, ?noui, ?cacherui, ?cacher-ui -> true (masquée)
 *  - Drapeaux sans valeur : ?showui, ?afficherui -> false (affichée)
 */
export function parseUrlHideUI(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = getUrlParams();

    // Drapeaux explicites pour masquer l'interface
    const hideFlags = ['hideui', 'noui', 'cacherui', 'cacher-ui', 'hide-ui', 'no-ui'];
    for (const flag of hideFlags) {
      if (params.has(flag)) {
        const val = params.get(flag)?.trim().toLowerCase();
        if (val === null || val === '' || val === '1' || val === 'true' || val === 'yes' || val === 'on') {
          return true;
        }
        if (val === '0' || val === 'false' || val === 'no' || val === 'off') {
          return false;
        }
      }
    }

    // Paramètre ?ui=...
    if (params.has('ui')) {
      const val = params.get('ui')?.trim().toLowerCase();
      if (val === '0' || val === 'false' || val === 'hide' || val === 'hidden' || val === 'off' || val === 'none' || val === 'cacher') {
        return true;
      }
      if (val === '1' || val === 'true' || val === 'show' || val === 'visible' || val === 'on' || val === 'afficher') {
        return false;
      }
    }

    // Paramètre ?showui=... ou ?show-ui=...
    if (params.has('showui') || params.has('show-ui')) {
      const val = (params.get('showui') ?? params.get('show-ui'))?.trim().toLowerCase();
      if (val === '0' || val === 'false' || val === 'no' || val === 'off') {
        return true;
      }
      if (val === null || val === '' || val === '1' || val === 'true' || val === 'yes' || val === 'on') {
        return false;
      }
    }
  } catch {}
  return false;
}

/**
 * Met à jour le paramètre d'URL pour l'état d'affichage de l'interface
 */
export function updateUrlHideUI(hidden: boolean) {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const hadParam = UI_VISIBILITY_PARAMS.some(p => url.searchParams.has(p));

    for (const p of UI_VISIBILITY_PARAMS) {
      url.searchParams.delete(p);
    }

    if (isHaUrl(url.searchParams)) {
      if (!hidden) url.searchParams.set('ui', '1');
      else if (!hadParam) return;
    } else if (hidden) {
      url.searchParams.set('ui', '0');
    } else if (!hadParam) {
      return; // Valeur par défaut, rien à nettoyer
    }

    window.history.replaceState(null, '', url.toString());
  } catch {}
}

/** ?flight, ?flight=1 ou ?flight=true ouvre le mode avion au chargement. */
export function parseUrlFlightMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = getUrlParams();
  if (!params.has('flight')) return false;
  const value = params.get('flight')?.trim().toLowerCase();
  return value === '' || value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

export function updateUrlFlightMode(active: boolean) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (active) url.searchParams.set('flight', '1');
  else url.searchParams.delete('flight');
  // Nettoyer aussi le flag historique dans une route hash, sans perdre ses autres paramètres.
  const separator = url.hash.indexOf('?');
  if (separator >= 0) {
    const params = new URLSearchParams(url.hash.slice(separator + 1));
    params.delete('flight');
    const query = params.toString();
    url.hash = url.hash.slice(0, separator) + (query ? `?${query}` : '');
  }
  window.history.replaceState(null, '', url.toString());
}
