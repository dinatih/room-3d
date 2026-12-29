import { AnimationVariantLinks, AnimationVariantSave } from './AnimationVariantSave';
import { useShallow } from 'zustand/react/shallow';
import { AnimationTimeline, AnimationFrameReadout } from './AnimationPlaybackReadout';
import { AnimationSelect } from './AnimationSelect';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { useAnimPreviewStore } from './useAnimPreviewStore';
import {
  getAnimationDef,
  resolveAnimationId,
  subscribeAnimationOverrides,
  getAnimationTransformOverride,
  setAnimationTransformOverride,
  getMultiActorAnimationTransformOverride,
  setMultiActorAnimationTransformOverride,
  getAnimationSegmentsOverride,
  setAnimationSegmentsOverride,
} from '@features/scene/animations/animationResolver';
import { ANIMATION_DEFINITIONS, type AnimationDefinition } from '@features/scene/animations/animationRegistry';
import { CharacterAnimSelector, ANIM_CATEGORIES, getAnimCategory, getFilteredAnimOptions } from '@features/scene/CharacterAnimSelector';
import { findAppAnimation } from './appAnimationsCatalog';
import { MultiActorAnimSelector } from '@features/scene/MultiActorAnimSelector';
import { MultiActorPartnerSelector } from '@features/scene/MultiActorPartnerSelector';
import { MULTI_ACTOR_ANIMATIONS, type MultiActorAnimation } from '@features/scene/animations/multiActorAnimations';
import { CHARACTERS } from '@features/scene/characterConfig';
import { openInventoryTarget } from '@features/ui/AppConsole';

const SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2];

function transformSnippet(offset: readonly [number, number, number], rotation: number, multiActor: boolean): string {
  const lines: string[] = [];
  if (offset.some(value => value !== 0)) lines.push(`${multiActor ? 'offsetB' : 'defaultOffset'}: [${offset.join(', ')}],`);
  if (rotation !== 0) {
    const angle = Math.abs(rotation - Math.PI) < 0.001 ? 'Math.PI'
      : Math.abs(rotation - Math.PI / 2) < 0.001 ? 'Math.PI / 2'
      : Math.abs(rotation + Math.PI / 2) < 0.001 ? '-Math.PI / 2'
      : rotation.toFixed(3);
    lines.push(`${multiActor ? 'rotB' : 'defaultRotYOffset'}: ${angle},`);
  }
  return lines.join('\n') || (multiActor ? '// Aucun offset B (0, 0, 0 / 0°)' : '// Aucun offset (0, 0, 0 / 0°)');
}

interface PopoverPos {
  left: number;
  bottom: number;
  maxHeight?: string;
}

function usePopoverAlign(
  open: boolean,
  controllerRef: React.RefObject<HTMLDivElement | null>,
  selectorRef: React.RefObject<HTMLDivElement | null>,
  badgeRef: React.RefObject<HTMLButtonElement | null>,
  maxHeightMode: 'pane' | 'viewport' | 'none',
): PopoverPos {
  const [pos, setPos] = useState<PopoverPos>(
    maxHeightMode === 'none' ? { left: 0, bottom: 0 } : { left: 0, bottom: 0, maxHeight: '70vh' },
  );

  useLayoutEffect(() => {
    if (!open) return;
    const controller = controllerRef.current;
    const selector = selectorRef.current;
    const badge = badgeRef.current;
    if (!controller || !selector || !badge) return;
    const align = () => {
      const buttonRect = badge.getBoundingClientRect();
      const controllerRect = controller.getBoundingClientRect();
      const buttonLeft = buttonRect.left - controllerRect.left - controller.clientLeft;
      const next: PopoverPos = {
        left: Math.max(0, Math.min(buttonLeft, controller.clientWidth - selector.offsetWidth)),
        bottom: controller.clientHeight - (buttonRect.top - controllerRect.top - controller.clientTop),
      };
      if (maxHeightMode === 'pane') {
        const paneTop = badge.closest('.inventory-pane-detail')?.getBoundingClientRect().top ?? 12;
        next.maxHeight = `min(65vh, ${Math.round(Math.max(180, buttonRect.top - paneTop - 8))}px)`;
      } else if (maxHeightMode === 'viewport') {
        next.maxHeight = `min(70vh, ${Math.max(0, buttonRect.top)}px)`;
      }
      setPos(next);
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(controller);
    observer.observe(badge);
    if (maxHeightMode !== 'none') window.addEventListener('resize', align);
    return () => {
      observer.disconnect();
      if (maxHeightMode !== 'none') window.removeEventListener('resize', align);
    };
  }, [open, controllerRef, selectorRef, badgeRef, maxHeightMode]);

  return pos;
}

interface TrimPanelProps {
  def: AnimationDefinition;
  duration: number;
  fps: number;
  totalFrames: number;
  hasSegmentsOverride: boolean;
  effectiveSegments: Array<[number, number]>;
  effectiveSoloOffset: [number, number, number];
  effectiveSoloRotYRad: number;
  copiedTrimTs: boolean;
  onCopyTrimTs: () => void;
  onResetSegments: () => void;
  onUpdateSegments: (next: Array<[number, number]> | null) => void;
  seekToFrame: (frame: number) => void;
  transformEditor: React.ReactNode;
}

function TrimPanel({
  def,
  duration,
  fps,
  totalFrames,
  hasSegmentsOverride,
  effectiveSegments,
  effectiveSoloOffset,
  effectiveSoloRotYRad,
  copiedTrimTs,
  onCopyTrimTs,
  onResetSegments,
  onUpdateSegments,
  seekToFrame,
  transformEditor,
}: TrimPanelProps) {
  const currentTime = useAnimPreviewStore(state => state.currentTime);
  const currentFrame = duration > 0 ? Math.min(totalFrames, Math.round(currentTime * fps)) : 0;

  return (
    <div className="card bg-white bg-opacity-90 border shadow-sm p-2 mt-2 text-dark user-select-text small" style={{ cursor: 'text' }}>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom pb-2 mb-2">
        <div className="d-flex align-items-center gap-2">
          <i className="bi bi-scissors text-danger fs-5" aria-hidden="true" />
          <div>
            <strong className="text-dark fs-6">Édition de l’animation</strong>
            <span className="ms-2 badge bg-light text-secondary border font-monospace">{def.id}</span>
            {hasSegmentsOverride && (
              <span className="ms-1 badge bg-primary text-white" style={{ fontSize: '10px' }}>Modifié en direct</span>
            )}
          </div>
        </div>

        <div className="d-flex align-items-center gap-1">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm py-0 px-2"
            style={{ fontSize: '11px' }}
            onClick={onCopyTrimTs}
            title="Copier au format TypeScript pour animationRegistry.ts"
          >
            <i className={`bi ${copiedTrimTs ? 'bi-check-lg text-success' : 'bi-clipboard'}`} aria-hidden="true" />
            <span className="ms-1">{copiedTrimTs ? 'Copié !' : 'Copier TS'}</span>
          </button>
          {effectiveSegments.length > 0 && (
            <button
              type="button"
              className="btn btn-outline-danger btn-sm py-0 px-2"
              style={{ fontSize: '11px' }}
              onClick={onResetSegments}
              title="Réinitialiser tous les trims et restaurer l'animation complète"
            >
              <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
              <span className="ms-1">Reset (Tout garder)</span>
            </button>
          )}
        </div>
      </div>

      {transformEditor}
      <div className="mb-2">
        <AnimationVariantSave key={def.id} animation={def} segments={effectiveSegments} duration={duration}
          alignment={{ offset: effectiveSoloOffset, rotY: effectiveSoloRotYRad }}
          hasAlignmentChange={effectiveSoloOffset.some((value, axis) => value !== (def.defaultOffset?.[axis] ?? 0))
            || effectiveSoloRotYRad !== (def.defaultRotYOffset ?? 0)} />
      </div>

      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2 p-2 bg-light rounded border">
        <div className="d-flex align-items-center gap-1.5" style={{ minWidth: '175px' }}>
          <span className="fw-semibold text-muted small">Tête de lecture :</span>
          <strong className="text-dark font-monospace small" style={{ display: 'inline-block', width: '38px', textAlign: 'right' }}>
            {currentFrame}f
          </strong>
          <span className="text-muted font-monospace small" style={{ display: 'inline-block', width: '48px', textAlign: 'left' }}>
            ({currentTime.toFixed(2)}s)
          </span>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-1.5">
          <button
            type="button"
            className="btn btn-sm btn-outline-primary py-0 px-2"
            onClick={() => {
              const nowSec = currentTime;
              if (nowSec <= 0.05) return;
              if (effectiveSegments.length === 0) {
                onUpdateSegments([[nowSec, duration]]);
              } else {
                const next: Array<[number, number]> = [];
                for (const [s, e] of effectiveSegments) {
                  if (e <= nowSec) continue;
                  next.push([s < nowSec ? nowSec : s, e]);
                }
                onUpdateSegments(next.length > 0 ? next : [[nowSec, duration]]);
              }
            }}
            disabled={currentFrame <= 0}
            title={`Supprime tout ce qui précède la frame courante (${currentFrame}f)`}
          >
            <i className="bi bi-box-arrow-in-right me-1" />
            Couper Début (avant ici)
          </button>

          <button
            type="button"
            className="btn btn-sm btn-outline-primary py-0 px-2"
            onClick={() => {
              const nowSec = currentTime;
              if (nowSec >= duration - 0.05) return;
              if (effectiveSegments.length === 0) {
                onUpdateSegments([[0, nowSec]]);
              } else {
                const next: Array<[number, number]> = [];
                for (const [s, e] of effectiveSegments) {
                  if (s >= nowSec) continue;
                  next.push([s, e > nowSec ? nowSec : e]);
                }
                onUpdateSegments(next.length > 0 ? next : [[0, nowSec]]);
              }
            }}
            disabled={currentFrame >= totalFrames}
            title={`Supprime tout ce qui suit la frame courante (${currentFrame}f)`}
          >
            <i className="bi bi-box-arrow-in-left me-1" />
            Couper Fin (après ici)
          </button>

          <button
            type="button"
            className="btn btn-sm btn-outline-warning text-dark fw-semibold py-0 px-2"
            onClick={() => {
              const nowSec = currentTime;
              const cutEnd = Math.min(duration, nowSec + Math.min(1.0, duration * 0.2));
              if (effectiveSegments.length === 0) {
                const res: Array<[number, number]> = [];
                if (nowSec > 0.05) res.push([0, nowSec]);
                if (duration > cutEnd + 0.05) res.push([cutEnd, duration]);
                onUpdateSegments(res);
              } else {
                const next: Array<[number, number]> = [];
                for (const [s, e] of effectiveSegments) {
                  if (nowSec >= s && nowSec < e) {
                    if (nowSec > s + 0.05) next.push([s, nowSec]);
                    if (e > cutEnd + 0.05) next.push([cutEnd, e]);
                  } else {
                    next.push([s, e]);
                  }
                }
                onUpdateSegments(next);
              }
            }}
            title="Insère une coupure (trou) à partir de la frame courante"
          >
            <i className="bi bi-scissors me-1" />
            Couper au milieu (Trou ✂️)
          </button>
        </div>
      </div>

      <div className="mb-2">
        <div className="d-flex align-items-center justify-content-between mb-1">
          <span className="small fw-semibold text-muted">Aperçu visuel de la timeline :</span>
          <span className="small text-muted font-monospace">
            Total conservé : <strong className="text-success">{
              (effectiveSegments.length > 0
                ? effectiveSegments.reduce((acc, [s, e]) => acc + Math.max(0, e - s), 0)
                : duration
              ).toFixed(2)
            }s</strong> / {duration.toFixed(2)}s
          </span>
        </div>
        <div
          className="position-relative w-100 rounded overflow-hidden border"
          style={{ height: '14px', background: effectiveSegments.length > 0 ? '#ffcccc' : '#c8e6c9' }}
          title={effectiveSegments.length > 0 ? 'Vert = conservé / Rouge = coupé' : 'Animation intégrale lue'}
        >
          {effectiveSegments.length > 0 && duration > 0 && effectiveSegments.map(([s, e], i) => (
            <div
              key={i}
              className="position-absolute h-100 bg-success"
              style={{ left: `${(s / duration) * 100}%`, width: `${Math.max(0, ((e - s) / duration) * 100)}%` }}
              title={`Segment #${i + 1} conservé : de ${Math.round(s * fps)}f (${s.toFixed(2)}s) à ${Math.round(e * fps)}f (${e.toFixed(2)}s)`}
            />
          ))}
          {duration > 0 && (
            <div
              className="position-absolute top-0 bottom-0 bg-danger"
              style={{
                left: `${Math.min(100, Math.max(0, (currentTime / duration) * 100))}%`,
                width: '3px',
                transform: 'translateX(-50%)',
                zIndex: 2,
              }}
            />
          )}
        </div>
        <div className="d-flex justify-content-between mt-0.5 text-muted font-monospace" style={{ fontSize: '10px' }}>
          <span>0f (0.0s)</span>
          <span>{totalFrames}f ({duration.toFixed(2)}s)</span>
        </div>
      </div>

      <div className="d-flex flex-column gap-1.5">
        <div className="d-flex align-items-center justify-content-between">
          <span className="fw-bold small text-dark">
            Segments conservés ({effectiveSegments.length || '1 segment plein — Animation complète'}):
          </span>
          <button
            type="button"
            className="btn btn-outline-success btn-sm py-0 px-2"
            style={{ fontSize: '11px' }}
            onClick={() => {
              if (effectiveSegments.length === 0) {
                onUpdateSegments([[0, duration]]);
              } else {
                const segs: Array<[number, number]> = [...effectiveSegments];
                const newStart = Math.min(duration - 0.2, segs[segs.length - 1][1] + 0.1);
                if (duration > newStart) {
                  segs.push([newStart, duration]);
                  onUpdateSegments(segs);
                }
              }
            }}
          >
            <i className="bi bi-plus-lg me-1" />
            Ajouter un segment
          </button>
        </div>

        {effectiveSegments.length === 0 ? (
          <div className="text-muted p-2 bg-light rounded text-center small fst-italic">
            L'animation entière est conservée (de la frame 0 à {totalFrames}). Utilisez les boutons ci-dessus pour couper le début, la fin ou découper au milieu.
          </div>
        ) : (
          <div className="d-flex flex-column gap-1">
            {effectiveSegments.map(([startSec, endSec], idx) => {
              const startF = Math.round(startSec * fps);
              const endF = Math.round(endSec * fps);
              const segDur = Math.max(0, endSec - startSec);
              const updateBound = (isStart: boolean, sec: number) => {
                const next: Array<[number, number]> = [...effectiveSegments];
                next[idx] = isStart ? [sec, Math.max(sec, next[idx][1])] : [Math.min(sec, next[idx][0]), sec];
                next.sort((a, b) => a[0] - b[0]);
                onUpdateSegments(next);
              };

              return (
                <div key={idx} className="d-flex flex-wrap align-items-center justify-content-between gap-2 p-1.5 bg-light rounded border">
                  <div className="d-flex align-items-center gap-2">
                    <span className="badge bg-success text-white">Segment #{idx + 1}</span>
                    <span className="font-monospace small text-muted">
                      Durée : <strong className="text-dark">{segDur.toFixed(2)}s</strong> ({Math.round(segDur * fps)}f)
                    </span>
                  </div>

                  <div className="d-flex align-items-center gap-2">
                    {([['Début', startF, true, 'Frame de début'], ['Fin', endF, false, 'Frame de fin']] as const).map(([label, val, isStart, title]) => (
                      <div key={label} className="input-group input-group-sm w-auto">
                        <span className="input-group-text py-0 px-1 bg-white small text-muted">{label}</span>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          max={totalFrames}
                          className="form-control form-control-sm font-monospace text-end py-0 px-1"
                          style={{ width: '60px' }}
                          value={val}
                          onChange={e => updateBound(isStart, Math.max(0, Math.min(totalFrames, parseInt(e.target.value, 10) || 0)) / fps)}
                          title={title}
                        />
                        <span className="input-group-text py-0 px-1 bg-white small text-muted">f</span>
                      </div>
                    ))}
                    <button type="button" className="btn btn-outline-primary btn-sm py-0 px-1.5" onClick={() => updateBound(true, currentTime)} title={`Caler le début de ce segment à la frame courante (${currentFrame}f)`}>
                      Début=ici
                    </button>
                    <button type="button" className="btn btn-outline-primary btn-sm py-0 px-1.5" onClick={() => updateBound(false, currentTime)} title={`Caler la fin de ce segment à la frame courante (${currentFrame}f)`}>
                      Fin=ici
                    </button>
                    <button type="button" className="btn btn-outline-secondary btn-sm py-0 px-1.5" onClick={() => seekToFrame(startF)} title="Aller au début de ce segment">
                      <i className="bi bi-play-circle" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline-danger btn-sm py-0 px-1.5"
                      onClick={() => {
                        const next = effectiveSegments.filter((_, i) => i !== idx);
                        onUpdateSegments(next.length > 0 ? next : null);
                      }}
                      title="Supprimer ce segment"
                    >
                      <i className="bi bi-trash" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export interface AnimFrameControllerProps {
  animName?: string;
  animKey?: string;
  animDef?: AnimationDefinition;
  onSelectAnim?: (animValue: string) => void;
  bottom?: number | string;
  className?: string;
  compact?: boolean;
  style?: React.CSSProperties;

  // Support Animations MultiActor
  keyboardEnabled?: boolean;
  allowSamePartner?: boolean;
  isHumanCharacter?: boolean;
  characterId?: string;
  multiActorAnimDef?: MultiActorAnimation;
  multiActorPartnerId?: string;
  onSelectMultiActorAnim?: (def: MultiActorAnimation | undefined) => void;
  onSelectMultiActorPartner?: (partnerId: string) => void;
  showAnimationSelectors?: boolean;
  alignmentActions?: React.ReactNode;
  animalAnimOptions?: { value: string; label: string }[];
}

export function AnimFrameController({
  animName,
  animKey,
  animDef,
  onSelectAnim,
  bottom = 8,
  className = '',
  compact = false,
  style = {},
  keyboardEnabled = true,
  allowSamePartner = false,
  isHumanCharacter = false,
  characterId,
  multiActorAnimDef,
  multiActorPartnerId,
  onSelectMultiActorAnim,
  onSelectMultiActorPartner,
  animalAnimOptions,
  showAnimationSelectors = true,
  alignmentActions,
}: AnimFrameControllerProps) {
  const [showTrimPanel, setShowTrimPanel] = useState(false);
  const {
    isPlaying,
    duration,
    fps,
    speed,
    isTPose,
    clipName,
    animSearch,
    selectedCategories,
    sortByDuration,
    lockHipsXZ,
    isLooping,
    setLooping,
    togglePlay,
    toggleLockHipsXZ,
    setSpeed,
    seekToFrame,
    stepFrame,
  } = useAnimPreviewStore(useShallow(state => {
    const { currentTime: _, ...controls } = state;
    return controls;
  }));

  const [showMeta, setShowMeta] = useState<boolean>(false);
  const [showAnimSelector, setShowAnimSelector] = useState<boolean>(false);
  const [showMultiActorSelector, setShowMultiActorSelector] = useState<boolean>(false);
  const [showPartnerSelector, setShowPartnerSelector] = useState<boolean>(false);
  const controllerRef = useRef<HTMLDivElement>(null);
  const selectorRef = useRef<HTMLDivElement>(null);
  const badgeRef = useRef<HTMLButtonElement>(null);
  const multiActorBadgeRef = useRef<HTMLButtonElement>(null);
  const multiActorSelectorRef = useRef<HTMLDivElement>(null);
  const partnerBadgeRef = useRef<HTMLButtonElement>(null);
  const partnerSelectorRef = useRef<HTMLDivElement>(null);

  const selectorPosition = usePopoverAlign(showAnimSelector, controllerRef, selectorRef, badgeRef, 'pane');
  const multiActorSelectorPosition = usePopoverAlign(showMultiActorSelector, controllerRef, multiActorSelectorRef, multiActorBadgeRef, 'viewport');
  const partnerSelectorPosition = usePopoverAlign(showPartnerSelector, controllerRef, partnerSelectorRef, partnerBadgeRef, 'none');

  const totalFrames = duration > 0 ? Math.max(1, Math.round(duration * fps)) : 0;

  // Résolution de la définition complète de l'animation
  const targetKey = animKey || animName || clipName;
  const def = useMemo(() => {
    if (animDef) return animDef;
    if (!targetKey) return undefined;
    const direct = getAnimationDef(targetKey);
    if (direct) return direct;
    const clean = targetKey.trim().toLowerCase();
    return ANIMATION_DEFINITIONS.find(
      d =>
        d.id.toLowerCase() === clean ||
        d.label?.toLowerCase() === clean ||
        d.path.toLowerCase().includes(clean) ||
        d.aliases?.some(a => a.toLowerCase() === clean)
    );
  }, [animDef, animKey, animName, clipName, targetKey]);

  const canEditSolo = import.meta.env.DEV && isHumanCharacter && !multiActorAnimDef && !isTPose;
  const catKey = def?.path ? getAnimCategory(def.path) : undefined;
  const catObj = catKey ? ANIM_CATEGORIES.find(c => c.key === catKey) : undefined;

  const availablePartners = useMemo(() => {
    return CHARACTERS.filter(c => allowSamePartner || c.id !== characterId);
  }, [characterId, allowSamePartner]);

  const defA = useMemo(() => {
    if (!multiActorAnimDef) return undefined;
    return getAnimationDef(multiActorAnimDef.animA);
  }, [multiActorAnimDef]);

  const defB = useMemo(() => {
    if (!multiActorAnimDef) return undefined;
    return getAnimationDef(multiActorAnimDef.animB);
  }, [multiActorAnimDef]);

  const charAName = useMemo(() => {
    return CHARACTERS.find(c => c.id === characterId)?.name || characterId || 'Personnage A';
  }, [characterId]);

  const charBName = useMemo(() => {
    const pId = multiActorPartnerId || availablePartners[0]?.id;
    return CHARACTERS.find(c => c.id === pId)?.name || pId || 'Personnage B';
  }, [multiActorPartnerId, availablePartners]);

  const displayName = useMemo(() => {
    if (multiActorAnimDef) {
      return multiActorAnimDef.label;
    }
    if (animName && !animName.includes('/') && !animName.endsWith('.glb')) {
      return animName;
    }
    return def?.label || animName || clipName || def?.id || 'Animation';
  }, [multiActorAnimDef, animName, def, clipName]);

  const hasMeta = Boolean(def || isTPose || multiActorAnimDef);
  const activeAnimValue = animKey || animalAnimOptions?.[0]?.value || def?.id || 'idle';

  // State local d'invalidation pour refléter immédiatement les modifications d'offset
  const [, setOverrideTick] = useState(0);
  const [copiedSoloTs, setCopiedSoloTs] = useState(false);
  const [copiedMultiActorTs, setCopiedMultiActorTs] = useState(false);
  const [copiedTrimTs, setCopiedTrimTs] = useState<boolean>(false);

  useEffect(() => {
    return subscribeAnimationOverrides(() => {
      setOverrideTick(t => t + 1);
    });
  }, []);

  // Découpes / segments effectifs (registre + overrides live)
  const segmentsOverride = def ? getAnimationSegmentsOverride(def.id) : undefined;
  const hasSegmentsOverride = segmentsOverride !== undefined;
  const effectiveSegments = useMemo<Array<[number, number]>>(() => {
    if (segmentsOverride !== undefined) return segmentsOverride;
    if (def?.segments && def.segments.length > 0) return def.segments;
    return [];
  }, [segmentsOverride, def]);

  // Synchronisation des segments actifs dans le store pour la lecture
  const setActiveSegments = useAnimPreviewStore(state => state.setActiveSegments);
  useEffect(() => {
    setActiveSegments(effectiveSegments);
  }, [effectiveSegments, setActiveSegments]);

  const handleUpdateSegments = useCallback((nextSegs: Array<[number, number]> | null) => {
    if (!def) return;
    setAnimationSegmentsOverride(def.id, nextSegs);
  }, [def]);

  const handleResetSegments = useCallback(() => {
    if (!def) return;
    setAnimationSegmentsOverride(def.id, null);
  }, [def]);

  const handleCopyTrimTs = useCallback(() => {
    if (!def) return;
    if (!effectiveSegments || effectiveSegments.length === 0) {
      navigator.clipboard.writeText('// Aucun segment / trim (animation entière)');
    } else {
      const formatted = effectiveSegments
        .map(([s, e]) => `    [${s.toFixed(2)}, ${e.toFixed(2)}],`)
        .join('\n');
      const snippet = `  segments: [\n${formatted}\n  ],`;
      navigator.clipboard.writeText(snippet);
    }
    setCopiedTrimTs(true);
    setTimeout(() => setCopiedTrimTs(false), 2000);
  }, [def, effectiveSegments]);

  // Décalages effectifs (registre + overrides live)
  const soloOverride = def ? getAnimationTransformOverride(def.id) : undefined;
  const hasSoloOverride = Boolean(soloOverride && (soloOverride.offset !== undefined || soloOverride.rotY !== undefined));
  const effectiveSoloOffset = useMemo<[number, number, number]>(() => {
    if (soloOverride?.offset) return soloOverride.offset;
    if (def?.defaultOffset) return [def.defaultOffset[0], def.defaultOffset[1], def.defaultOffset[2]];
    return [0, 0, 0];
  }, [soloOverride, def]);

  const effectiveSoloRotYRad = soloOverride?.rotY !== undefined ? soloOverride.rotY : (def?.defaultRotYOffset ?? 0);
  const effectiveSoloRotYDeg = (effectiveSoloRotYRad * 180) / Math.PI;

  const handleUpdateSoloOffset = useCallback((axis: 0 | 1 | 2, val: number) => {
    if (!def) return;
    const nextOffset: [number, number, number] = [...effectiveSoloOffset];
    nextOffset[axis] = val;
    setAnimationTransformOverride(def.id, { offset: nextOffset });
  }, [def, effectiveSoloOffset]);

  const handleUpdateSoloRotDeg = useCallback((deg: number) => {
    if (!def) return;
    const rad = (deg * Math.PI) / 180;
    setAnimationTransformOverride(def.id, { rotY: rad });
  }, [def]);

  const handleResetSoloTransform = useCallback(() => {
    if (!def) return;
    setAnimationTransformOverride(def.id, null);
  }, [def]);

  const handleCopySoloTs = useCallback(() => {
    if (!def) return;
    navigator.clipboard.writeText(transformSnippet(effectiveSoloOffset, effectiveSoloRotYRad, false));
    setCopiedSoloTs(true);
    setTimeout(() => setCopiedSoloTs(false), 2000);
  }, [def, effectiveSoloOffset, effectiveSoloRotYRad]);

  // MultiActor transforms
  const multiActorOverride = multiActorAnimDef ? getMultiActorAnimationTransformOverride(multiActorAnimDef.id) : undefined;
  const hasMultiActorOverride = Boolean(multiActorOverride && (multiActorOverride.offsetB !== undefined || multiActorOverride.rotB !== undefined));
  const effectiveOffsetB = useMemo<[number, number, number]>(() => {
    if (multiActorOverride?.offsetB) return multiActorOverride.offsetB;
    if (multiActorAnimDef?.offsetB) return [multiActorAnimDef.offsetB[0], multiActorAnimDef.offsetB[1], multiActorAnimDef.offsetB[2]];
    return [0, 0, 0];
  }, [multiActorOverride, multiActorAnimDef]);

  const effectiveRotBRad = multiActorOverride?.rotB !== undefined ? multiActorOverride.rotB : (multiActorAnimDef?.rotB ?? 0);
  const effectiveRotBDeg = (effectiveRotBRad * 180) / Math.PI;

  const handleUpdateMultiActorOffset = useCallback((axis: 0 | 1 | 2, val: number) => {
    if (!multiActorAnimDef) return;
    const nextOffset: [number, number, number] = [...effectiveOffsetB];
    nextOffset[axis] = val;
    setMultiActorAnimationTransformOverride(multiActorAnimDef.id, { offsetB: nextOffset });
  }, [multiActorAnimDef, effectiveOffsetB]);

  const handleUpdateMultiActorRotDeg = useCallback((deg: number) => {
    if (!multiActorAnimDef) return;
    const rad = (deg * Math.PI) / 180;
    setMultiActorAnimationTransformOverride(multiActorAnimDef.id, { rotB: rad });
  }, [multiActorAnimDef]);

  const handleResetMultiActorTransform = useCallback(() => {
    if (!multiActorAnimDef) return;
    setMultiActorAnimationTransformOverride(multiActorAnimDef.id, null);
  }, [multiActorAnimDef]);

  const handleCopyMultiActorTs = useCallback(() => {
    if (!multiActorAnimDef) return;
    navigator.clipboard.writeText(transformSnippet(effectiveOffsetB, effectiveRotBRad, true));
    setCopiedMultiActorTs(true);
    setTimeout(() => setCopiedMultiActorTs(false), 2000);
  }, [multiActorAnimDef, effectiveOffsetB, effectiveRotBRad]);

  const handleSelectAnim = useCallback((val: string, keepOpen = false) => {
    const multiActor = isHumanCharacter && onSelectMultiActorAnim ? findAppAnimation(val)?.multiActor : undefined;
    if (multiActor && onSelectMultiActorAnim) {
      onSelectMultiActorAnim(multiActor);
      useAnimPreviewStore.getState().seekToTime(0);
    } else if (onSelectAnim) {
      onSelectAnim(val);
    } else {
      document.dispatchEvent(new CustomEvent('furniture-toggle', { detail: { key: 'character-anim-lara', value: val } }));
      useAnimPreviewStore.getState().play();
    }
    if (!keepOpen) setShowAnimSelector(false);
  }, [isHumanCharacter, onSelectAnim, onSelectMultiActorAnim]);

  const currentPartnerId = multiActorPartnerId || availablePartners[0]?.id;
  const currentPartnerObj = useMemo(() => {
    return CHARACTERS.find(c => c.id === currentPartnerId);
  }, [currentPartnerId]);

  const handleSelectMultiActorAnim = useCallback((selectedDef: MultiActorAnimation | undefined, keepOpen = false) => {
    if (onSelectMultiActorAnim) {
      onSelectMultiActorAnim(selectedDef);
    }
    if (selectedDef) {
      useAnimPreviewStore.getState().seekToTime(0);
      useAnimPreviewStore.getState().play();
    }
    if (!keepOpen) setShowMultiActorSelector(false);
  }, [onSelectMultiActorAnim]);

  const handleRandomPartner = useCallback(() => {
    if (!availablePartners.length) return;
    const currentPartner = multiActorPartnerId || availablePartners[0]?.id;
    const pool = availablePartners.filter(p => p.id !== currentPartner);
    const list = pool.length > 0 ? pool : availablePartners;
    const rand = list[Math.floor(Math.random() * list.length)];
    if (rand) {
      onSelectMultiActorPartner?.(rand.id);
    }
  }, [availablePartners, multiActorPartnerId, onSelectMultiActorPartner]);

  const handleRandomMultiActorAnim = useCallback(() => {
    if (!onSelectMultiActorAnim || !availablePartners.length) return;
    const pool = MULTI_ACTOR_ANIMATIONS.filter(anim => anim.id !== multiActorAnimDef?.id);
    const choices = pool.length ? pool : MULTI_ACTOR_ANIMATIONS;
    const randomAnim = choices[Math.floor(Math.random() * choices.length)];
    if (!randomAnim) return;
    onSelectMultiActorAnim(randomAnim);
    const partner = availablePartners[Math.floor(Math.random() * availablePartners.length)];
    if (partner) onSelectMultiActorPartner?.(partner.id);
    useAnimPreviewStore.getState().seekToTime(0);
    useAnimPreviewStore.getState().play();
  }, [onSelectMultiActorAnim, availablePartners, multiActorAnimDef, onSelectMultiActorPartner]);

  // Animations filtrées selon la recherche et catégories de CharacterAnimSelector
  const filteredAnims = useMemo(() => {
    return animalAnimOptions ?? getFilteredAnimOptions(animSearch, selectedCategories, sortByDuration);
  }, [animSearch, selectedCategories, sortByDuration, animalAnimOptions]);

  // Navigation précédente / suivante limitée strictement aux résultats filtrés
  const cycleFilteredAnim = useCallback((direction: 'next' | 'prev') => {
    if (!filteredAnims.length) return;
    const currentVal = activeAnimValue;
    const targetId = findAppAnimation(currentVal)?.clipId ?? resolveAnimationId(currentVal);
    const currIdx = filteredAnims.findIndex(a => a.value === targetId || a.value === currentVal);
    let nextIdx = 0;
    if (currIdx === -1) {
      nextIdx = direction === 'next' ? 0 : filteredAnims.length - 1;
    } else {
      nextIdx = direction === 'next'
        ? (currIdx + 1) % filteredAnims.length
        : (currIdx - 1 + filteredAnims.length) % filteredAnims.length;
    }
    const nextVal = filteredAnims[nextIdx].value;
    handleSelectAnim(nextVal);
  }, [filteredAnims, activeAnimValue, handleSelectAnim]);

  // Navigation précédente / suivante pour les animations multiActor
  const cycleFilteredMultiActorAnim = useCallback((direction: 'next' | 'prev') => {
    if (!onSelectMultiActorAnim || !MULTI_ACTOR_ANIMATIONS.length) return;
    const currentId = multiActorAnimDef?.id;
    const currIdx = MULTI_ACTOR_ANIMATIONS.findIndex(a => a.id === currentId);
    let nextIdx = 0;
    if (currIdx === -1) {
      nextIdx = direction === 'next' ? 0 : MULTI_ACTOR_ANIMATIONS.length - 1;
    } else {
      nextIdx = direction === 'next'
        ? (currIdx + 1) % MULTI_ACTOR_ANIMATIONS.length
        : (currIdx - 1 + MULTI_ACTOR_ANIMATIONS.length) % MULTI_ACTOR_ANIMATIONS.length;
    }
    const nextAnim = MULTI_ACTOR_ANIMATIONS[nextIdx];
    handleSelectMultiActorAnim(nextAnim, showMultiActorSelector);
    if (nextAnim && characterId) {
      if (availablePartners.length > 0 && !multiActorPartnerId) {
        onSelectMultiActorPartner?.(availablePartners[0].id);
      }
    }
  }, [onSelectMultiActorAnim, multiActorAnimDef, showMultiActorSelector, characterId, multiActorPartnerId, availablePartners, handleSelectMultiActorAnim, onSelectMultiActorPartner]);

  // Sélection aléatoire d'une animation parmi la liste filtrée
  const handleRandomAnim = useCallback(() => {
    if (!filteredAnims.length) return;
    const currentVal = activeAnimValue;
    const targetId = findAppAnimation(currentVal)?.clipId ?? resolveAnimationId(currentVal);
    let pool = filteredAnims.filter(a => a.value !== targetId && a.value !== currentVal);
    if (!pool.length) pool = filteredAnims;
    const randomIndex = Math.floor(Math.random() * pool.length);
    handleSelectAnim(pool[randomIndex].value);
    useAnimPreviewStore.getState().seekToTime(0);
    useAnimPreviewStore.getState().play();
  }, [filteredAnims, activeAnimValue, handleSelectAnim]);

  // Raccourcis clavier : Espace (Play/Pause), Flèches Gauche/Droite (Anim précédente/suivante), Début (Frame 0), Flèches Haut/Bas (Cycle Anim filtré)
  useEffect(() => {
    if (!keyboardEnabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.tagName === 'SELECT' ||
          targetEl.isContentEditable)
      ) {
        return;
      }

      if (e.key.toLowerCase() === 'a' || e.key.toLowerCase() === 'z') {
        if (e.defaultPrevented) return;
        if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !isHumanCharacter) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key.toLowerCase() === 'a') {
          setShowAnimSelector(v => !v);
          setShowMultiActorSelector(false);
          setShowPartnerSelector(false);
        } else if (e.key.toLowerCase() === 'z' && onSelectMultiActorAnim) {
          setShowMultiActorSelector(v => !v);
          setShowAnimSelector(false);
          setShowPartnerSelector(false);
        }
        return;
      }

      if (e.key.toLowerCase() === 'd' || e.key.toLowerCase() === 'c') {
        if (e.defaultPrevented) return;
        if (e.repeat || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || !isHumanCharacter) return;
        if (e.key.toLowerCase() === 'c' && !onSelectMultiActorAnim) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key.toLowerCase() === 'd') handleRandomAnim();
        else handleRandomMultiActorAnim();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (targetEl?.tagName === 'CANVAS' || targetEl?.closest('canvas')) return;
        if (!isHumanCharacter) return;
        e.preventDefault();
        e.stopPropagation();
        const direction = e.key === 'ArrowLeft' ? 'prev' : 'next';
        (multiActorAnimDef && onSelectMultiActorAnim ? cycleFilteredMultiActorAnim : cycleFilteredAnim)(direction);
        return;
      }

      if (e.key === 'Home' || e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        seekToFrame(0);
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const group = targetEl?.closest('.btn-group');
        const isMultiActor = Boolean(group && multiActorBadgeRef.current && group.contains(multiActorBadgeRef.current));
        const isSolo = Boolean(group && badgeRef.current && group.contains(badgeRef.current));
        if (!isMultiActor && !isSolo) return;
        e.preventDefault();
        e.stopPropagation();
        (isMultiActor ? cycleFilteredMultiActorAnim : cycleFilteredAnim)(e.key === 'ArrowUp' ? 'prev' : 'next');
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [keyboardEnabled, isHumanCharacter, multiActorAnimDef, onSelectMultiActorAnim, togglePlay, seekToFrame, cycleFilteredAnim, cycleFilteredMultiActorAnim, handleRandomAnim, handleRandomMultiActorAnim]);

  // Fermer les sélecteurs d'animation lors d'un clic extérieur
  useEffect(() => {
    if (!showAnimSelector && !showMultiActorSelector && !showPartnerSelector) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        showAnimSelector &&
        selectorRef.current &&
        !selectorRef.current.contains(target) &&
        badgeRef.current &&
        !badgeRef.current.contains(target)
      ) {
        setShowAnimSelector(false);
      }
      if (
        showMultiActorSelector &&
        multiActorSelectorRef.current &&
        !multiActorSelectorRef.current.contains(target) &&
        multiActorBadgeRef.current &&
        !multiActorBadgeRef.current.contains(target)
      ) {
        setShowMultiActorSelector(false);
      }
      if (
        showPartnerSelector &&
        partnerSelectorRef.current &&
        !partnerSelectorRef.current.contains(target) &&
        partnerBadgeRef.current &&
        !partnerBadgeRef.current.contains(target)
      ) {
        setShowPartnerSelector(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showAnimSelector, showMultiActorSelector, showPartnerSelector]);

  const transformEditor = (multiActor: boolean) => {
    const offset = multiActor ? effectiveOffsetB : effectiveSoloOffset;
    const updateOffset = multiActor ? handleUpdateMultiActorOffset : handleUpdateSoloOffset;
    const updateRotation = multiActor ? handleUpdateMultiActorRotDeg : handleUpdateSoloRotDeg;
    const modified = multiActor ? hasMultiActorOverride : hasSoloOverride;
    const copied = multiActor ? copiedMultiActorTs : copiedSoloTs;
    const copy = multiActor ? handleCopyMultiActorTs : handleCopySoloTs;
    const reset = multiActor ? handleResetMultiActorTransform : handleResetSoloTransform;
    return (
      <div className="card bg-white border p-2 mt-1">
        <div className="d-flex align-items-center justify-content-between mb-2">
          <div className="d-flex align-items-center gap-1.5 fw-bold text-dark small">
            <i className="bi bi-sliders text-primary" aria-hidden="true" />
            <span>{multiActor ? 'Ajustement live Offset & Rotation B' : 'Ajustement live Offset Pos & Rot Y'}</span>
            {modified && (
              <span className="badge bg-primary text-white" style={{ fontSize: '10px' }}>Modifié</span>
            )}
          </div>
          <div className="d-flex align-items-center gap-1">
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm py-0 px-2"
              style={{ fontSize: '11px' }}
              onClick={copy}
              title={multiActor ? 'Copier au format TypeScript pour multiActorAnimations.ts' : 'Copier au format TypeScript pour animationRegistry.ts'}
            >
              <i className={`bi ${copied ? 'bi-check-lg text-success' : 'bi-clipboard'}`} aria-hidden="true" />
              <span className="ms-1">{copied ? 'Copié !' : 'Copier TS'}</span>
            </button>
            {modified && (
              <button
                type="button"
                className="btn btn-outline-danger btn-sm py-0 px-2"
                style={{ fontSize: '11px' }}
                onClick={reset}
                title="Réinitialiser aux valeurs d'origine"
              >
                <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
                <span className="ms-1">Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="row g-2 align-items-center">
          {([[0, 'X', 'danger'], [1, 'Y', 'success'], [2, 'Z', 'primary']] as const).map(([axis, label, color]) => (
            <div key={axis} className="col-6 col-md-3">
              <div className="input-group input-group-sm">
                <span className={`input-group-text font-monospace fw-bold text-${color} bg-light py-0 px-1.5`}>{multiActor ? label : `Offset ${label}`}</span>
                <input type="number" step="1" className="form-control form-control-sm text-end font-monospace py-0 px-1"
                  value={offset[axis]} onChange={event => updateOffset(axis, parseFloat(event.target.value) || 0)} title={`Décalage ${label} en cm`} />
                <span className="input-group-text small bg-light py-0 px-1 text-muted">cm</span>
              </div>
            </div>
          ))}
          <div className="col-6 col-md-3">
            <div className="input-group input-group-sm">
              <span className="input-group-text font-monospace fw-bold text-warning bg-light py-0 px-1.5">{multiActor ? 'Rot' : 'Rot Y'}</span>
              <input type="number" step="5" className="form-control form-control-sm text-end font-monospace py-0 px-1"
                value={multiActor ? Math.round(effectiveRotBDeg) : Math.round(effectiveSoloRotYDeg * 10) / 10}
                onChange={event => updateRotation(parseFloat(event.target.value) || 0)} title="Rotation Y en degrés" />
              <span className="input-group-text small bg-light py-0 px-1 text-muted">°</span>
            </div>
          </div>
        </div>
        {alignmentActions}
      </div>
    );
  };

  return (
    <div
      ref={controllerRef}
      className={`card glass-card rounded-3 shadow-sm ${compact ? 'p-1 small' : 'p-2'} text-dark user-select-none ${className}`}
      onClick={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()}
      style={{
        position: 'absolute',
        bottom,
        left: 10,
        right: 10,
        zIndex: 90,
        ...style,
        ...(style?.position && style.position !== 'absolute' ? { bottom: undefined, left: undefined, right: undefined } : {}),
      }}
    >
      {/* Popover Sélecteur d'animation CharacterAnimSelector */}
      {showAnimSelector && (
        <div
          ref={selectorRef}
          className="view-control-bar__character-popover view-control-bar__animation-popover bg-white rounded-2 border shadow-lg d-flex flex-column"
          style={{
            position: 'absolute',
            ...selectorPosition,
            maxWidth: '100%',
            zIndex: 1000,
          }}
          onClick={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
        >
          <CharacterAnimSelector
            activeAnimValue={activeAnimValue}
            maxHeight={selectorPosition.maxHeight}
            onSelectAnim={handleSelectAnim}
            onClose={() => setShowAnimSelector(false)}
            title="Animations Personnage"
            autoFocus={true}
          />
        </div>
      )}

      {/* Popover Sélecteur d'animation MultiActor MultiActorAnimSelector */}
      {showMultiActorSelector && (
        <div
          ref={multiActorSelectorRef}
          className="view-control-bar__character-popover view-control-bar__animation-popover glass-card rounded-2 border shadow-lg d-flex flex-column"
          style={{
            position: 'absolute',
            ...multiActorSelectorPosition,
            maxWidth: '100%',
            zIndex: 1000,
          }}
          onClick={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
        >
          <MultiActorAnimSelector
            activeMultiActorId={multiActorAnimDef?.id}
            maxHeight={multiActorSelectorPosition.maxHeight}
            onSelectMultiActorAnim={handleSelectMultiActorAnim}
            onClose={() => setShowMultiActorSelector(false)}
            title="Animations MultiActor"
            autoFocus={true}
          />
        </div>
      )}

      {/* Popover Sélecteur de partenaire MultiActor MultiActorPartnerSelector */}
      {showPartnerSelector && (
        <div
          ref={partnerSelectorRef}
          className="view-control-bar__character-popover glass-card rounded-2 border shadow-lg d-flex flex-column"
          style={{
            position: 'absolute',
            ...partnerSelectorPosition,
            maxWidth: '100%',
            zIndex: 1000,
          }}
          onClick={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
        >
          <MultiActorPartnerSelector
            availablePartners={availablePartners}
            activePartnerId={currentPartnerId}
            onSelectPartner={(pId) => {
              onSelectMultiActorPartner?.(pId);
              setShowPartnerSelector(false);
            }}
            onClose={() => setShowPartnerSelector(false)}
            title="Partenaire multi-acteurs (Rôle B)"
            autoFocus={true}
          />
        </div>
      )}

      <AnimationTimeline duration={duration} fps={fps} isTPose={isTPose} />

      {/* ── Ligne 2 : Transport, Compteurs, Sélecteur & Actions ── */}
      <div className="anim-frame-controller__controls align-items-center justify-content-between flex-wrap gap-1">
        {/* Gauche : Transport, Vitesse et Compteurs groupés ensemble */}
        <div className="d-flex align-items-center flex-wrap gap-1">
          {/* Groupe boutons de lecture */}
          <div className="btn-group btn-group-sm" role="group">
            <button
              type="button"
              className="btn py-0 px-2 btn-outline-secondary text-dark"
              onClick={() => seekToFrame(0)}
              disabled={isTPose}
              title="Début (Frame 0 — Début / 0)"
            >
              <i className="bi bi-skip-backward-fill" />
            </button>
            <button
              type="button"
              className="btn py-0 px-2 btn-outline-secondary text-dark"
              onClick={() => stepFrame(-1)}
              disabled={isTPose}
              title="Frame précédente (-1f)"
            >
              <i className="bi bi-caret-left-fill" />
            </button>
            <button
              type="button"
              className={`btn py-0 px-2 d-inline-flex align-items-center ${
                isPlaying ? 'btn-danger text-white shadow-sm' : 'btn-warning text-dark shadow-sm'
              }`}
              onClick={togglePlay}
              disabled={isTPose}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause (Espace)' : 'Play (Espace)'}
            >
              <i className={isPlaying ? 'bi bi-pause-fill' : 'bi bi-play-fill'} />
            </button>
            <button
              type="button"
              className="btn py-0 px-2 btn-outline-secondary text-dark"
              onClick={() => stepFrame(1)}
              disabled={isTPose}
              title="Frame suivante (+1f)"
            >
              <i className="bi bi-caret-right-fill" />
            </button>
          </div>

          {/* Vitesse de lecture */}
          <div className="d-flex align-items-center gap-1">
            <i className="bi bi-lightning-charge text-muted small" aria-hidden="true" />
            <select
              className="form-select form-select-sm py-0 ps-1.5 pe-4 bg-transparent text-dark w-auto"
              value={speed}
              onChange={e => setSpeed(parseFloat(e.target.value))}
              title="Vitesse de lecture"
            >
              {SPEED_OPTIONS.map(s => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>
          </div>

          {/* Toggle Lock Hips XZ (Sur place / In-place vs Déplacement réel) */}
          <button
            type="button"
            className={`btn btn-sm py-0 px-2 d-inline-flex align-items-center gap-1 ${
              lockHipsXZ
                ? 'btn-danger text-white shadow-sm'
                : 'btn-outline-secondary text-dark'
            }`}
            onClick={toggleLockHipsXZ}
            title={
              lockHipsXZ
                ? 'Hips-Lock ACTIF : Déplacement horizontal X/Z bloqué au centre (cliquer pour libérer)'
                : 'Hips-Lock INACTIF : Déplacement horizontal X/Z libre dans l\'espace (cliquer pour verrouiller sur place)'
            }
          >
            <i className={`bi ${lockHipsXZ ? 'bi-pin-fill' : 'bi-arrows-move'}`} aria-hidden="true" />
            <span className="small">{lockHipsXZ ? 'Hips-Lock (Fixe)' : 'Traj libre'}</span>
          </button>

          <AnimationFrameReadout duration={duration} fps={fps} isTPose={isTPose} />
        </div>

        {/* Droite : Sélecteurs d'animation (Solo & MultiActor), Vitesse & Meta */}
        <div className="d-flex align-items-center flex-wrap gap-1">
          {showAnimationSelectors && <>
          {/* Groupe Solo Anim (ou select pour quadrupèdes/oiseaux) */}
          {animalAnimOptions && animalAnimOptions.length > 0 ? (
            <AnimationSelect options={animalAnimOptions} value={activeAnimValue} onChange={handleSelectAnim} />
          ) : (
            <div className="btn-group btn-group-sm" role="group">
              <button
                type="button"
                className="btn py-0 px-2 btn-outline-secondary text-dark"
                onClick={() => cycleFilteredAnim('prev')}
                disabled={filteredAnims.length <= 1 || !!multiActorAnimDef}
                title={`Animation précédente (${filteredAnims.length} dans le filtre / Flèche Gauche ou Haut)`}
              >
                <i className="bi bi-chevron-up" />
              </button>

              <button
                ref={badgeRef}
                type="button"
                className={`btn py-0 px-2 d-inline-flex align-items-center gap-1 text-truncate ${
                  multiActorAnimDef
                    ? 'btn-primary text-white shadow-sm'
                    : showAnimSelector
                    ? 'btn-danger text-white shadow-sm'
                    : 'btn-outline-secondary text-dark'
                }`}
                style={{ maxWidth: '360px' }}
                onClick={() => {
                  setShowAnimSelector(v => !v);
                  setShowMultiActorSelector(false);
                  setShowPartnerSelector(false);
                }}
                title={
                  multiActorAnimDef
                    ? `MultiActor : ${multiActorAnimDef.label} (Cliquer ou A pour changer d'animation solo)`
                    : showAnimSelector
                    ? "Fermer le sélecteur d'animations (A)"
                    : `Animation : ${displayName} (${filteredAnims.length} filtrée(s) — A pour ouvrir)`
                }
              >
                <i className={`bi ${multiActorAnimDef ? 'bi-people-fill' : 'bi-film'}`} aria-hidden="true" />
                <span className="text-truncate">{displayName}</span>
                <i className={`bi ${showAnimSelector ? 'bi-chevron-up' : 'bi-chevron-down'} opacity-75 small`} aria-hidden="true" />
              </button>

              <button
                type="button"
                className="btn py-0 px-2 btn-outline-secondary text-dark"
                onClick={() => cycleFilteredAnim('next')}
                disabled={filteredAnims.length <= 1 || !!multiActorAnimDef}
                title={`Animation suivante (${filteredAnims.length} dans le filtre / Flèche Droite ou Bas)`}
              >
                <i className="bi bi-chevron-down" />
              </button>

              <button
                type="button"
                className="btn py-0 px-2 btn-warning text-dark fw-bold"
                onClick={handleRandomAnim}
                disabled={!filteredAnims.length}
                title="Animation solo aléatoire (D)"
              >
                <i className="bi bi-shuffle" aria-hidden="true" />
              </button>

              {isHumanCharacter && !isTPose && (multiActorAnimDef?.id || activeAnimValue) && (
                <button
                  type="button"
                  className="btn py-0 px-1 btn-outline-danger lh-1"
                  onClick={() => {
                    const targetId = multiActorAnimDef ? multiActorAnimDef.id : activeAnimValue;
                    openInventoryTarget({
                      type: 'animation',
                      animation: {
                        id: targetId,
                        mode: multiActorAnimDef ? 'multi-actor' : 'solo',
                        label: displayName,
                        actorId: characterId,
                        partnerId: multiActorPartnerId,
                      },
                    });
                  }}
                  title={`Ouvrir l'animation "${displayName}" dans Inventaire > Animations`}
                  aria-label={`Ouvrir l'animation ${displayName} dans Inventaire > Animations`}
                >
                  <i className="bi bi-film" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Contrôles Animations MultiActor (humains uniquement) */}
          {isHumanCharacter && (
            <div className="d-flex align-items-center flex-wrap gap-1">
              {/* Sélecteur MultiActor + Précédent / Suivant + Dé */}
              <div className="btn-group btn-group-sm" role="group">
                <button
                  type="button"
                  className="btn py-0 px-2 btn-outline-secondary text-dark"
                  onClick={() => cycleFilteredMultiActorAnim('prev')}
                  disabled={!onSelectMultiActorAnim}
                  title="Animation multi-acteurs précédente (Flèche Gauche ou Haut quand multi-acteurs actif)"
                >
                  <i className="bi bi-chevron-up" />
                </button>

                <button
                  ref={multiActorBadgeRef}
                  type="button"
                  className={`btn py-0 px-2 d-inline-flex align-items-center gap-1 text-truncate ${
                    multiActorAnimDef
                      ? 'btn-primary text-white shadow-sm'
                      : showMultiActorSelector
                      ? 'btn-danger text-white shadow-sm'
                      : 'btn-outline-secondary text-dark'
                  }`}
                  style={{ maxWidth: '280px' }}
                  onClick={() => {
                    setShowMultiActorSelector(v => !v);
                    setShowAnimSelector(false);
                    setShowPartnerSelector(false);
                  }}
                  title={
                    multiActorAnimDef
                      ? `MultiActor : ${multiActorAnimDef.label} (Cliquer ou Z pour changer)`
                      : "Choisir une animation multi-acteurs (Z)"
                  }
                >
                  <i className={`bi ${multiActorAnimDef ? 'bi-people-fill' : 'bi-people'}`} aria-hidden="true" />
                  <span className="text-truncate">
                    {multiActorAnimDef ? `${multiActorAnimDef.icon} ${multiActorAnimDef.label}` : 'Mode Multi-acteurs...'}
                  </span>
                  <i className={`bi ${showMultiActorSelector ? 'bi-chevron-up' : 'bi-chevron-down'} opacity-75 small`} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  className="btn py-0 px-2 btn-outline-secondary text-dark"
                  onClick={() => cycleFilteredMultiActorAnim('next')}
                  disabled={!onSelectMultiActorAnim}
                  title="Animation multi-acteurs suivante (Flèche Droite ou Bas quand multi-acteurs actif)"
                >
                  <i className="bi bi-chevron-down" />
                </button>

                <button
                  type="button"
                  className="btn py-0 px-2 btn-warning text-dark fw-bold"
                  onClick={handleRandomMultiActorAnim}
                  title="Animation multi-acteurs et partenaire aléatoires (C)"
                >
                  <i className="bi bi-shuffle" aria-hidden="true" />
                </button>
              </div>

              {/* Contrôles Partenaire B si MultiActor actif */}
              {multiActorAnimDef && (
                <div className="btn-group btn-group-sm" role="group">
                  <button
                    ref={partnerBadgeRef}
                    type="button"
                    className={`btn py-0 px-2 d-inline-flex align-items-center gap-1 text-truncate ${
                      showPartnerSelector
                        ? 'btn-danger text-white shadow-sm'
                        : 'btn-outline-primary text-primary fw-semibold'
                    }`}
                    style={{ maxWidth: '165px' }}
                    onClick={() => {
                      setShowPartnerSelector(v => !v);
                      setShowMultiActorSelector(false);
                      setShowAnimSelector(false);
                    }}
                    title="Changer le partenaire (Rôle B)"
                  >
                    <i className="bi bi-person-badge" aria-hidden="true" />
                    <span className="text-truncate">
                      {currentPartnerObj ? `${currentPartnerObj.emoji} B: ${currentPartnerObj.name}` : `B: ${charBName}`}
                    </span>
                    <i className={`bi ${showPartnerSelector ? 'bi-chevron-up' : 'bi-chevron-down'} opacity-75 small`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn py-0 px-2 btn-outline-secondary text-dark"
                    onClick={handleRandomPartner}
                    title="Changer de partenaire au hasard"
                  >
                    <i className="bi bi-person-fill" aria-hidden="true" /><i className="bi bi-shuffle" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn py-0 px-2 btn-secondary text-white"
                    onClick={() => {
                      onSelectMultiActorAnim?.(undefined);
                      setShowMultiActorSelector(false);
                      setShowPartnerSelector(false);
                    }}
                    title="Quitter le mode multi-acteurs"
                  >
                    <i className="bi bi-x-lg" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}

          </>}
          <button type="button" className={`btn btn-sm py-0 px-2 ${isLooping ? 'btn-secondary' : 'btn-outline-secondary'}`}
            aria-label="Lecture en boucle" aria-pressed={isLooping} onClick={() => setLooping(!isLooping)} title="Lecture en boucle">
            <i className="bi bi-repeat" aria-hidden="true" />
          </button>
          {/* Bouton Toggle Outil de Coupe / Trimming (Dev Only) */}
          {canEditSolo && def && (
            <button
              type="button"
              className={`btn py-0 px-2 btn-sm d-inline-flex align-items-center justify-content-center ${
                showTrimPanel
                  ? 'btn-danger text-white shadow-sm'
                  : effectiveSegments.length > 0
                  ? 'btn-warning text-dark border-warning'
                  : 'btn-outline-secondary text-dark'
              }`}
              onClick={() => {
                setShowTrimPanel(v => !v);
              }}
              title={
                showTrimPanel
                  ? 'Fermer l’éditeur d’animation'
                  : effectiveSegments.length > 0
                  ? `Outil de découpe (${effectiveSegments.length} segment(s) actif(s))`
                  : 'Éditer l’animation'
              }
              aria-label="Éditer l’animation" aria-expanded={showTrimPanel}
            >
              <i className="bi bi-scissors" aria-hidden="true" />
              {effectiveSegments.length > 0 && (
                <span className="badge bg-dark text-white rounded-pill ms-1 py-0 px-1" style={{ fontSize: '9px' }}>
                  {effectiveSegments.length}
                </span>
              )}
            </button>
          )}

          {/* Bouton Toggle Métadonnées */}
          {hasMeta && (
            <button
              type="button"
              className={`btn py-0 px-2 btn-sm d-inline-flex align-items-center justify-content-center ${
                showMeta
                  ? 'btn-secondary text-white shadow-sm'
                  : 'btn-outline-secondary text-dark'
              }`}
              onClick={() => setShowMeta(v => !v)}
              title={showMeta ? 'Masquer le volet métadonnées' : 'Afficher le volet métadonnées'}
              aria-label={showMeta ? 'Masquer le volet métadonnées' : 'Afficher le volet métadonnées'}
            >
              <i className="bi bi-info-circle" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* ── Ligne 3 : Métadonnées (Solo ou MultiActor) ── */}
      {showMeta && hasMeta && (
        <div className="card bg-white bg-opacity-75 border-0 shadow-sm p-2 mt-2 text-dark user-select-text small" style={{ cursor: 'text', contain: 'inline-size' }}>
          {multiActorAnimDef ? (
            <div className="d-flex flex-column gap-2">
              {/* Entête MultiActor */}
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom pb-2">
                <div className="d-flex align-items-center gap-2">
                  <i className="bi bi-people-fill fs-5" aria-hidden="true" />
                  <div>
                    <strong className="text-primary fs-6">{multiActorAnimDef.label}</strong>
                    <code className="ms-2 text-dark bg-light px-1.5 py-0.5 rounded border small user-select-all" title="Double-cliquer pour tout sélectionner">{multiActorAnimDef.id}</code>
                  </div>
                </div>
                <div className="d-flex flex-wrap align-items-center gap-2 font-monospace small">
                  <span className="badge bg-success-subtle text-success border border-success-subtle">
                    <i className="bi bi-stopwatch" aria-hidden="true" /> {(multiActorAnimDef.duration ?? duration).toFixed(2)}s ({totalFrames}f @ {fps}fps)
                  </span>
                  {multiActorAnimDef.offsetB && (
                    <span className="badge bg-warning-subtle text-dark border border-warning-subtle">
                      <i className="bi bi-geo-alt" aria-hidden="true" /> Offset B: [{multiActorAnimDef.offsetB.map(v => `${v}cm`).join(', ')}]
                    </span>
                  )}
                  {multiActorAnimDef.rotB !== undefined && (
                    <span className="badge bg-warning-subtle text-dark border border-warning-subtle">
                      <i className="bi bi-arrow-repeat" aria-hidden="true" /> Rot B: {(multiActorAnimDef.rotB * 180 / Math.PI).toFixed(0)}°
                    </span>
                  )}
                </div>
              </div>

              {/* Cartes détaillées des deux animations : Rôle A et Rôle B */}
              <div className="row g-2">
                {/* Rôle A */}
                <div className="col-12 col-md-6">
                  <div className="card bg-light border p-2 h-100">
                    <div className="d-flex align-items-center justify-content-between mb-1">
                      <span className="badge bg-primary text-white">Rôle A : {charAName}</span>
                      <span className="text-muted font-monospace small">
                        {defA?.duration ? `${defA.duration.toFixed(2)}s` : ''}
                      </span>
                    </div>
                    <div className="fw-semibold text-truncate small">{defA?.label || multiActorAnimDef.animA}</div>
                    <div className="text-muted small mt-1 d-flex flex-column gap-0.5 font-monospace">
                      <div><strong className="text-secondary">ID:</strong> <code className="user-select-all" title="Double-cliquer pour tout sélectionner">{multiActorAnimDef.animA}</code></div>
                      {defA?.path && (
                        <div className="text-truncate" title={defA.path}>
                          <strong className="text-secondary">Fichier:</strong> <span className="user-select-all"><i className="bi bi-folder" aria-hidden="true" /> {defA.path.split('/').pop()}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Rôle B */}
                <div className="col-12 col-md-6">
                  <div className="card bg-light border p-2 h-100">
                    <div className="d-flex align-items-center justify-content-between mb-1">
                      <span className="badge bg-info text-dark">Rôle B : {charBName}</span>
                      <span className="text-muted font-monospace small">
                        {defB?.duration ? `${defB.duration.toFixed(2)}s` : ''}
                      </span>
                    </div>
                    <div className="fw-semibold text-truncate small">{defB?.label || multiActorAnimDef.animB}</div>
                    <div className="text-muted small mt-1 d-flex flex-column gap-0.5 font-monospace">
                      <div><strong className="text-secondary">ID:</strong> <code className="user-select-all" title="Double-cliquer pour tout sélectionner">{multiActorAnimDef.animB}</code></div>
                      {defB?.path && (
                        <div className="text-truncate" title={defB.path}>
                          <strong className="text-secondary">Fichier:</strong> <span className="user-select-all"><i className="bi bi-folder" aria-hidden="true" /> {defB.path.split('/').pop()}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Editeur en direct Offset Pos & Rot (MultiActor B) */}
              {transformEditor(true)}
            </div>
          ) : (
            <div className="d-flex flex-column gap-2">
              <div className="d-flex flex-wrap align-items-center gap-2">
                <div>
                  <strong className="text-muted text-uppercase me-1 small">ID:</strong>
                  <code className="text-dark bg-light px-1.5 py-0.5 rounded border user-select-all" title="Double-cliquer pour tout sélectionner">
                    {def?.id || (isTPose ? 't-pose' : displayName)}
                  </code>
                </div>
                {catObj && (
                  <div>
                    <strong className="text-muted text-uppercase me-1 small">Catégorie:</strong>
                    <span className="badge bg-light text-dark border">
                      <i className={`bi ${catObj.icon}`} aria-hidden="true" /> {catObj.label}
                    </span>
                  </div>
                )}
                {def?.path && (
                  <div>
                    <strong className="text-muted text-uppercase me-1 small">Fichier:</strong>
                    <code className="text-muted bg-light px-1.5 py-0.5 rounded border text-truncate d-inline-block align-middle user-select-all" style={{ maxWidth: '240px' }} title={def.path}>
                      <i className="bi bi-folder" aria-hidden="true" /> {def.path.split('/').pop()}
                    </code>
                  </div>
                )}
                <div>
                  <strong className="text-muted text-uppercase me-1 small">Durée:</strong>
                  <span className="text-success fw-bold font-monospace">
                    {(def?.duration ?? duration).toFixed(2)}s ({totalFrames}f @ {fps}fps)
                  </span>
                </div>
                {def?.aliases && def.aliases.length > 0 && (
                  <div className="d-flex flex-wrap align-items-center gap-1 w-100 mt-1">
                    <strong className="text-muted text-uppercase me-1 small"><i className="bi bi-tag" aria-hidden="true" /> Aliases ({def.aliases.length}):</strong>
                    {def.aliases.map(alias => (
                      <span key={alias} className="badge bg-light text-secondary border font-monospace user-select-all">
                        {alias}
                      </span>
                    ))}
                  </div>
                )}
                {def?.tags && def.tags.length > 0 && (
                  <div className="d-flex flex-wrap align-items-center gap-1 w-100 mt-1">
                    <strong className="text-muted text-uppercase me-1 small"><i className="bi bi-bookmark" aria-hidden="true" /> Tags ({def.tags.length}):</strong>
                    {def.tags.map(tag => (
                      <span key={tag} className="badge bg-primary-subtle text-primary border border-primary-subtle user-select-all">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {def && <AnimationVariantLinks animation={def} />}
            </div>
          )}
        </div>
      )}

      {/* Édition des variantes solo */}
      {showTrimPanel && canEditSolo && def && (
        <TrimPanel
          def={def}
          duration={duration}
          fps={fps}
          totalFrames={totalFrames}
          hasSegmentsOverride={hasSegmentsOverride}
          effectiveSegments={effectiveSegments}
          effectiveSoloOffset={effectiveSoloOffset}
          effectiveSoloRotYRad={effectiveSoloRotYRad}
          copiedTrimTs={copiedTrimTs}
          onCopyTrimTs={handleCopyTrimTs}
          onResetSegments={handleResetSegments}
          onUpdateSegments={handleUpdateSegments}
          seekToFrame={seekToFrame}
          transformEditor={transformEditor(false)}
        />
      )}
    </div>
  );
}
