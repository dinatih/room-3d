

/**
 * CharacterGroup.tsx — Orchestrateur multi-personnages (Characters & NPCs).
 * Filtre, distribue les props et gère le montage de chaque Character.
 */
import { Suspense, useMemo, useState, useEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import { configureSceneDraco } from '../utils/sceneDracoLoader';
import { preloadSceneGLTF } from '../useGLTFClone';
import { useSceneStore } from '@features/scene/store/useSceneStore';
import { Character } from './Character';
import { cacheDynamicGLTF } from './useCharacterAnimations';
import { CHARACTERS, UNITREE_H2, isCharacterVisibleInMode } from '../characterConfig';
import type { CharacterGroupProps } from './characterTypes';
import { canCharacterPerformDuo, resolveDuoPreviewParticipants } from '../animations/duoAnimations';
import { getDuoAnimationTransformOverride, subscribeAnimationOverrides } from '../animations/animationResolver';
import { getCharacterGridPosition, getCharacterGridCenterIndex } from './characterGridUtils';
import { CharacterRuntimeProvider } from './CharacterRuntimeProvider';

function InternalCharacterGroup(props: CharacterGroupProps) {
  const [, setOverrideTick] = useState(0);
  useEffect(() => {
    return subscribeAnimationOverrides(() => {
      setOverrideTick(t => t + 1);
    });
  }, []);
  const characterGrid = useSceneStore(state => state.layers.characterGrid);
  const activeCharacterId = useSceneStore(state => state.activeCharacterId);
  const laraCount = useSceneStore(state => state.layers.laraCount);
  const showAllLaraStyles = useSceneStore(state => state.layers.showAllLaraStyles);
  const extraCharacters = useSceneStore(state => state.layers.extraCharacters ?? false);
  const activeExtraIds = useSceneStore(state => state.activeExtraIds);
  const activeMainIds = useSceneStore(state => state.activeMainIds);

  const characters = useMemo(() => {
    return [...CHARACTERS, UNITREE_H2].map(char => ({
      ...char,
      isLara: char.isLara !== false,
    }));
  }, []);

  const mountedCharacters = useMemo(() => {
    if (props.isPreview) {
      if (props.duoAnimDef) {
        const { leaderId, partnerId } = resolveDuoPreviewParticipants(props.previewCharacterId, props.duoPartnerId);
        const leader = characters.find(char => char.id === leaderId);
        const partner = characters.find(char => char.id === partnerId);
        if (!leader || !partner) throw new Error(`Participants duo inconnus : ${leaderId}, ${partnerId}`);
        return [
          { ...leader, isDuoRoleA: true },
          { ...partner, isDuoRoleB: true }
        ];
      }
      return characters.filter(char => char.id === props.previewCharacterId);
    }
    const list = characters.filter(char =>
      !char.isRobot && showAllLaraStyles && isCharacterVisibleInMode(char.id, laraCount, activeCharacterId, extraCharacters, activeExtraIds, activeMainIds)
    );
    if (characterGrid && list.length > 0) {
      const activeIdx = list.findIndex(char => char.id === activeCharacterId);
      if (activeIdx !== -1) {
        const centerIdx = getCharacterGridCenterIndex(list.length);
        [list[centerIdx], list[activeIdx]] = [list[activeIdx], list[centerIdx]];
      }
    }
    return list;
  }, [activeCharacterId, characters, laraCount, props.isPreview, props.previewCharacterId, props.duoAnimDef, props.duoPartnerId, showAllLaraStyles, extraCharacters, activeExtraIds, activeMainIds, characterGrid]);

  if (characterGrid && !props.isPreview && props.duoAnimDef) {
    const duo = props.duoAnimDef;
    const partnerId = props.duoPartnerId && canCharacterPerformDuo(props.duoPartnerId, duo) ? props.duoPartnerId : 'native';
    const partner = characters.find(char => char.id === partnerId);
    if (!partner) throw new Error(`Partenaire de grille inconnu : ${props.duoPartnerId}`);
    const animationMasterId = mountedCharacters.find(char => char.id === activeCharacterId && canCharacterPerformDuo(char.id, duo))?.id
      ?? mountedCharacters.find(char => canCharacterPerformDuo(char.id, duo))?.id;
    const duoOverride = getDuoAnimationTransformOverride(duo.id);
    const offset = duoOverride?.offsetB ?? duo.offsetB ?? [0, 0, 0];
    const rotB = duoOverride?.rotB !== undefined ? duoOverride.rotB : (duo.rotB ?? 0);
    return <>{mountedCharacters.map((leader, index) => {
      const eligible = canCharacterPerformDuo(leader.id, duo);
      const pos = getCharacterGridPosition(index, mountedCharacters.length);
      return <Suspense key={leader.id} fallback={null}>
        <Character
          {...props}
          id={leader.id} name={leader.name} modelPath={leader.path}
          isLara={leader.isLara} targetHeight={leader.height} variant={leader.variant}
          isActive={leader.id === activeCharacterId} isNPC={leader.id !== activeCharacterId}
          characterIndex={index}
          gridPosition={pos}
          duoAnimDef={eligible ? duo : undefined}
          characterAnim={eligible ? duo.animA : 'idle'} isAnimationMaster={leader.id === animationMasterId}
        />
        {eligible && <Character
          {...props}
          key={partner.id}
          id={partner.id} name={partner.name} modelPath={partner.path}
          isLara={partner.isLara} targetHeight={partner.height} variant={partner.variant}
          instanceId={`grid:${leader.id}:partner:${partner.id}`}
          isPreview isGridPartner isDuoRoleB isActive={false} isNPC={false}
          isAnimationMaster={false}
          characterIndex={index}
          characterAnim={duo.animB}
          previewPosition={[pos.x + offset[0], pos.y + offset[1], pos.z + offset[2]]}
          previewRotationY={rotB}
        />}
      </Suspense>;
    })}</>;
  }

  return (
    <>
      {mountedCharacters.map((char: any, index: number) => {
        const isDuoRoleA = char.isDuoRoleA;
        const isDuoRoleB = char.isDuoRoleB;

        let charAnim = props.characterAnim;
        let charPos: [number, number, number] | undefined = props.previewPosition;
        let charRot: number | undefined = props.previewRotationY;

        if (props.duoAnimDef) {
          const def = props.duoAnimDef;
          const duoOverride = getDuoAnimationTransformOverride(def.id);
          const effectiveOffsetB = duoOverride?.offsetB ?? def.offsetB;
          const effectiveRotB = duoOverride?.rotB !== undefined ? duoOverride.rotB : def.rotB;

          if (isDuoRoleA) {
            charAnim = def.animA;
            charPos = [0, 0, 0];
            charRot = 0;
          } else if (isDuoRoleB) {
            charAnim = def.animB;
            charPos = effectiveOffsetB ? [effectiveOffsetB[0], effectiveOffsetB[1], effectiveOffsetB[2]] : [0, 0, 0];
            charRot = effectiveRotB !== undefined ? effectiveRotB : 0;
          }
        }

        const isActive = props.isPreview
          ? (props.duoAnimDef ? !!isDuoRoleA : char.id === props.previewCharacterId)
          : char.id === activeCharacterId;

        return (
          <Suspense key={char.id + (isDuoRoleB ? '-partner' : '')} fallback={null}>
            <Character
              {...props}
              id={char.id}
              name={char.name}
              modelPath={char.path}
              isLara={char.isLara ?? true}
              targetHeight={char.height}
              isActive={isActive}
              variant={char.variant}
              isNPC={!isActive}
              isDuoRoleB={isDuoRoleB}
              duoAnimDef={props.duoAnimDef}
              npcPosition={char.pos}
              npcRotationY={char.rot}
              characterAnim={charAnim}
              previewPosition={charPos}
              previewRotationY={charRot}
              previewHaircut={props.previewHaircut}
              previewHairColor={props.previewHairColor}
              characterIndex={props.characterIndex !== undefined ? props.characterIndex : index}
              isAnimationMaster={props.isPreview ? !isDuoRoleB : (characterGrid ? char.id === activeCharacterId : index === 0)}
              gridPosition={characterGrid ? getCharacterGridPosition(index, mountedCharacters.length) : undefined}
            />
          </Suspense>
        );
      })}
    </>
  );
}

export function CharacterGroup(props: CharacterGroupProps) {
  const enabled = useSceneStore(state => state.layers.character && state.layers.laraCount !== 0);
  if (!props.isPreview && !enabled) return null;

  return (
    <Suspense fallback={null}>
      <CharacterRuntimeProvider isPreview={props.isPreview}>
        <InternalCharacterGroup {...props} />
      </CharacterRuntimeProvider>
    </Suspense>
  );
}

// Preloads (ignorés au démarrage si le calque personnages est désactivé, ex. ?ha=1)
const LARA_PATH = 'characters/lara/lara_native.glb';

if (useSceneStore.getState().layers.character && useSceneStore.getState().layers.laraCount !== 0) {
  useGLTF.preload(LARA_PATH, false, true, configureSceneDraco);
  preloadSceneGLTF('/items/famnig27470460/Famnig27470460.glb');

  // Pré-chauffage asynchrone des animations de base
  cacheDynamicGLTF('animations/miley/miley_armature_idle01_f.glb');
  cacheDynamicGLTF('animations/mixamo/anim_walking.glb');
  cacheDynamicGLTF('animations/mixamo/anim_running.glb');
}
