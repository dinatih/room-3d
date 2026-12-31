import { Matrix4, Quaternion, Vector3, type Vector3Like } from 'three';

export const DEFAULT_FPV_STABILIZATION = 0.7;
const POSITION_HALF_LIFE_SEC = 0.05;
const ROTATION_HALF_LIFE_SEC = 0.12;

export class SimsFpvDamper {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();

  private anchor: Vector3Like | null = null;
  private readonly offset = new Vector3();
  private readonly targetOffset = new Vector3();
  private readonly backward = new Vector3();
  private readonly up = new Vector3();
  private readonly origin = new Vector3();
  private readonly basis = new Matrix4();
  private readonly targetRotation = new Quaternion();

  reset() {
    this.anchor = null;
  }

  update(
    delta: number,
    anchor: Vector3Like,
    eyes: Vector3Like,
    forward: Vector3Like,
    up: Vector3Like,
    strength = DEFAULT_FPV_STABILIZATION,
  ) {
    // Carry the camera with the actor's translation and damp the head motion around it.
    this.targetOffset.subVectors(eyes, anchor);
    this.backward.copy(forward).negate();
    this.up.copy(up);
    this.targetRotation.setFromRotationMatrix(this.basis.lookAt(this.backward, this.origin, this.up));

    if (this.anchor !== anchor || strength <= 0) {
      this.offset.copy(this.targetOffset);
      this.rotation.copy(this.targetRotation);
      this.anchor = anchor;
    } else {
      const positionAlpha = 1 - 2 ** (-delta / (POSITION_HALF_LIFE_SEC * strength));
      const rotationAlpha = 1 - 2 ** (-delta / (ROTATION_HALF_LIFE_SEC * strength));
      this.offset.lerp(this.targetOffset, positionAlpha);
      this.rotation.slerp(this.targetRotation, rotationAlpha);
    }

    this.position.addVectors(anchor, this.offset);
  }
}
