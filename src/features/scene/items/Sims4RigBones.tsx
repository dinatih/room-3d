import { sims4BoneName, type Sims4RigBoneSpec } from './bathroomRigs';

function BoneNode({ objectId, bone }: { objectId: string; bone: Sims4RigBoneSpec }) {
  return (
    <bone name={sims4BoneName(objectId, bone.name)} position={bone.position} quaternion={bone.quaternion}>
      {bone.children?.map(child => (
        <BoneNode key={child.name} objectId={objectId} bone={child} />
      ))}
    </bone>
  );
}

/** Monte une hiérarchie d'os Sims 4 namespacés par objectId sur un meuble de la scène. */
export function Sims4RigBones({ objectId, bones }: { objectId: string; bones: readonly Sims4RigBoneSpec[] }) {
  return (
    <>
      {bones.map(bone => (
        <BoneNode key={bone.name} objectId={objectId} bone={bone} />
      ))}
    </>
  );
}
