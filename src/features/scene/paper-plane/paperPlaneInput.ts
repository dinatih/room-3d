/** Entrées partagées entre le HUD tactile/gyroscope et la boucle de vol. */
export const paperPlaneInput = {
  pitch: 0,
  roll: 0,
  aimYawDelta: 0,
  aimPitchDelta: 0,
  launchPower: 0.65,
  muted: false,
};

export function resetPaperPlaneInput(): void {
  paperPlaneInput.pitch = 0;
  paperPlaneInput.roll = 0;
  paperPlaneInput.aimYawDelta = 0;
  paperPlaneInput.aimPitchDelta = 0;
}
