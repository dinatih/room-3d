import type { Object3D } from 'three';
import { Character } from '../scene/character/Character';
import { CharacterRuntimeProvider } from '../scene/character/CharacterRuntimeProvider';
import type { PreviewOutfit } from '../scene/character/characterTypes';
import { NavigationEnabledContext } from '../scene/ai/navigation/NavigationContext';
import { isMakeHumanLaraId, type CharacterConfig } from '../scene/characterConfig';

/**
 * Renders a Studio Character skin bound to an auRig driver via previewRig.
 */
export function AurigCharacterSkin({
  model,
  instanceId,
  register,
  outfit,
  haircut,
  hairColor,
}: {
  model: CharacterConfig;
  instanceId: string;
  register: (rig: Object3D | null) => void;
  outfit?: PreviewOutfit;
  haircut?: string;
  hairColor?: string;
}) {
  const isMakeHuman = isMakeHumanLaraId(model.id);
  return (
    <NavigationEnabledContext.Provider value={false}>
      <CharacterRuntimeProvider isPreview>
        <Character
          key={model.id}
          id={model.id}
          variant={model.variant}
          name={model.name}
          modelPath={model.path}
          targetHeight={model.height}
          instanceId={instanceId}
          isLara={!isMakeHuman && model.isLara !== false}
          isActive={false}
          isPreview
          isGridPartner
          useNativeHead={isMakeHuman}
          previewRig={register}
          externallyPosed
          previewHaircut={haircut}
          previewHairColor={hairColor ?? (isMakeHuman ? 'naturel' : undefined)}
          previewOutfit={outfit}
        />
      </CharacterRuntimeProvider>
    </NavigationEnabledContext.Provider>
  );
}
