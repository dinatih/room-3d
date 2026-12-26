import type * as THREE from 'three';
import type { LaraVariant } from '../LaraVariants';
import type { CharacterConfig } from '../characterConfig';
import type { MultiActorAnimationDef } from '../animations/multiActorAnimations';

export interface PreviewPlayback {
  sceneDuration?: number;
  externalDuration?: boolean;
  loop?: boolean;
  time: number;
  duration: number;
  ready: boolean;
  playing: boolean;
}

export type PreviewOutfit = Partial<Pick<import('../sidepanel/types').LayerState,
  'laraTop' | 'laraBottom' | 'laraHoodieZip' | 'laraSocks' | 'laraSneakers' |
  'laraNeckBandana' | 'laraWristBandana' | 'accessories' | 'characterWireframe'>>;

export interface CharacterGroupProps {
  previewOutfit?: PreviewOutfit;
  previewPlayback?: PreviewPlayback;
  previewRig?: (rig: THREE.Object3D | null) => void;
  previewMorph?: { name: string; value: number };
  isPreview?: boolean;
  previewCharacterId?: string;
  previewHaircut?: string;
  previewHairColor?: string;
  useNativeHead?: boolean;
  characterIndex?: number;
  characterAnim?: string;
  isPaused?: boolean;
  previewPosition?: [number, number, number];
  previewRotationY?: number;
  multiActorAnimDef?: MultiActorAnimationDef;
  multiActorPartnerId?: string;
  isMultiActorRoleB?: boolean;
  instanceId?: string;
  isGridPartner?: boolean;
  isAnimationMaster?: boolean;
}

export interface CharacterProps extends CharacterGroupProps {
  externallyPosed?: boolean;
  isRobot?: boolean;
  resolveClipUrl?: (clipName: string) => string;
  breastPhysics?: boolean;
  breastIntensity?: number;
  gridPosition?: { x: number; y: number; z: number };
  id: string;
  name: string;
  modelPath: string;
  isLara: boolean;
  targetHeight: number;
  isActive: boolean;
  animations?: THREE.AnimationClip[];

  variant?: LaraVariant;
  isNPC?: boolean;
  npcPosition?: [number, number, number];
  npcRotationY?: number;
  sittingScene?: THREE.Group;
}

export type { CharacterConfig, LaraVariant };
