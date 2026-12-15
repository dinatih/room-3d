import { CAMERA_SUBJECTS } from '../camera/cameraSubjects';
import { cameraState } from '../cameraState';
import { useSceneStore } from './useSceneStore';

export function chooseRandomCharacter() {
  const available = CAMERA_SUBJECTS.filter(subject => subject.id !== 'character' && cameraState.animalViews[subject.id]);
  const alternatives = available.filter(subject => subject.id !== cameraState.animalTarget);
  const pool = alternatives.length ? alternatives : available;
  if (!pool.length) return;
  const choice = pool[Math.floor(Math.random() * pool.length)];
  document.dispatchEvent(new CustomEvent('camera-subject', { detail: choice.id }));
}

export function chooseNextHumanCharacter() {
  const humans = CAMERA_SUBJECTS.filter(
    subject => subject.category === 'Personnages' && subject.id !== 'character' && cameraState.animalViews[subject.id],
  );
  if (!humans.length) return;
  const currentId = cameraState.animalTarget ?? useSceneStore.getState().activeSimId;
  const currentIndex = humans.findIndex(subject => subject.id === currentId);
  const next = humans[(currentIndex + 1) % humans.length];
  document.dispatchEvent(new CustomEvent('camera-subject', { detail: next.id }));
}
