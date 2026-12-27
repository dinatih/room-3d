import { useMemo, useState } from 'react';
import { CAMERA_SUBJECTS, isSimsCameraSubject, selectAnimalCameraTarget } from './camera/cameraSubjects';
import { cameraState } from './cameraState';
import { getVisibleSims } from './sims4/autonomy/simInfo';
import { PanelPopover } from './sidepanel/PanelPopover';
import { chooseRandomCharacter } from './store/randomCharacter';
import { isAnimalSubjectVisible, useAnimalVisibility } from './store/useAnimalVisibility';
import { isRobotSubjectVisible, useRobotVisibility } from './store/useRobotVisibility';
import { selectCharacterCount, useSceneStore } from './store/useSceneStore';

export function SceneSubjectSelect({ compact = false, hideUI = false, onBeforePick }: {
  compact?: boolean;
  hideUI?: boolean;
  onBeforePick?: () => void;
}) {
  const visibleRobots = useRobotVisibility(state => state.visible);
  const visibleAnimals = useAnimalVisibility(state => state.visible);
  const cameraSubject = useSceneStore(selectAnimalCameraTarget);
  const activeSim = useSceneStore(state => state.activeSimId);
  const characterCount = useSceneStore(selectCharacterCount);
  const extraCharacters = useSceneStore(state => Boolean(state.layers.extraCharacters));
  const visibleSims = useMemo(
    () => getVisibleSims(characterCount > 0, characterCount, extraCharacters),
    [characterCount, extraCharacters],
  );
  const [availableSubjects, setAvailableSubjects] = useState(() => Object.keys(cameraState.animalViews));
  const selected = cameraSubject ?? (visibleSims.length > 0 ? activeSim : null);
  const current = CAMERA_SUBJECTS.find(choice => choice.id === selected);
  const subjects = CAMERA_SUBJECTS.filter(choice => choice.id !== 'character'
    && (!isSimsCameraSubject(choice.id) || visibleSims.includes(choice.id)
      && (availableSubjects.includes(choice.id) || selected === choice.id))
    && isRobotSubjectVisible(choice.id, visibleRobots) && isAnimalSubjectVisible(choice.id, visibleAnimals));
  const closePicker = (button: HTMLButtonElement) => button.closest<HTMLDivElement>('[popover]')?.hidePopover();

  return (
    <PanelPopover icon={current?.icon ?? 'bi-camera'} label={compact ? undefined : current?.label ?? 'Choisir un sujet'} chevron={!compact}
      title={compact ? 'Objet de position de la caméra' : 'Choisir un sujet'} hideUI={hideUI}
      compactMode={compact} className="view-control-bar__subject-picker"
      triggerClassName={compact ? 'virtual-dpad__button virtual-dpad__hub-btn rounded-circle' : undefined}
      onOpen={popover => {
        setAvailableSubjects(Object.keys(cameraState.animalViews));
        requestAnimationFrame(() => (popover.querySelector<HTMLButtonElement>('[aria-selected="true"]:not(:disabled)')
          ?? popover.querySelector<HTMLButtonElement>('[role="option"]:not(:disabled)'))?.focus());
      }}>
      {compact && <button type="button" className="btn btn-sm btn-outline-primary d-flex align-items-center gap-2 w-100 mb-2 flex-shrink-0 text-wrap"
        disabled={!subjects.some(choice => availableSubjects.includes(choice.id))} onClick={event => {
          onBeforePick?.();
          chooseRandomCharacter();
          closePicker(event.currentTarget);
        }}>
        <i className="bi bi-shuffle" aria-hidden="true" />Choisir un sujet aléatoire (personnages, robots, animaux)
      </button>}
      <div role="listbox" aria-label="Position caméra" className="d-flex flex-column gap-1 overflow-y-auto" onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = options.indexOf(document.activeElement as HTMLButtonElement);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + step + options.length) % options.length;
        options[next]?.focus();
      }}>
        {subjects.map(choice => (
          <button key={choice.id} type="button" role="option" aria-selected={choice.id === selected}
            className={`btn btn-sm d-flex align-items-center gap-2 text-start flex-shrink-0 ${choice.id === selected ? 'btn-primary' : 'btn-outline-secondary border-0'}`}
            disabled={!availableSubjects.includes(choice.id)} onClick={event => {
              onBeforePick?.();
              document.dispatchEvent(new CustomEvent('camera-subject', { detail: choice.id }));
              closePicker(event.currentTarget);
            }}>
            <i className={`bi ${choice.icon}`} aria-hidden="true" /><span>{choice.label}</span>
            {choice.id === selected && <i className="bi bi-check2 ms-auto" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </PanelPopover>
  );
}
