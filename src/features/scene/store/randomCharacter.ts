import { CAMERA_SUBJECTS } from '../camera/cameraSubjects';
import { cameraState } from '../cameraState';
import { useSceneStore } from './useSceneStore';

export function chooseRandomCharacter() {
  const available = CAMERA_SUBJECTS.filter(subject => subject.id !== 'character' && cameraState.subjectViews[subject.id]);
  const alternatives = available.filter(subject => subject.id !== cameraState.subjectTarget);
  const pool = alternatives.length ? alternatives : available;
  if (!pool.length) return;
  const choice = pool[Math.floor(Math.random() * pool.length)];
  document.dispatchEvent(new CustomEvent('camera-subject', { detail: choice.id }));
}

export function chooseHumanCharacter(step: 1 | -1) {
  const humans = CAMERA_SUBJECTS.filter(
    subject => subject.category === 'Personnages' && subject.id !== 'character' && cameraState.subjectViews[subject.id],
  );
  if (!humans.length) return;
  const currentId = cameraState.subjectTarget ?? useSceneStore.getState().activeSimId;
  const currentIndex = humans.findIndex(subject => subject.id === currentId);
  const nextIndex = currentIndex === -1
    ? (step === 1 ? 0 : humans.length - 1)
    : (currentIndex + step + humans.length) % humans.length;
  const next = humans[nextIndex];
  document.dispatchEvent(new CustomEvent('camera-subject', { detail: next.id }));
}
