import { CAMERA_SUBJECTS } from '../camera/cameraSubjects';
import { cameraState } from '../cameraState';

export function chooseRandomCharacter() {
  const available = CAMERA_SUBJECTS.filter(subject => subject.id !== 'character' && cameraState.animalViews[subject.id]);
  const alternatives = available.filter(subject => subject.id !== cameraState.animalTarget);
  const pool = alternatives.length ? alternatives : available;
  if (!pool.length) return;
  const choice = pool[Math.floor(Math.random() * pool.length)];
  document.dispatchEvent(new CustomEvent('camera-subject', { detail: choice.id }));
}
