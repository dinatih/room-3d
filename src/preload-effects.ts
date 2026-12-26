import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.css';
import './preload-effects.css';

const stage = document.querySelector<HTMLElement>('#preview-stage')!;
const card = document.querySelector<HTMLElement>('.preview-card')!;
const exit = document.querySelector<HTMLButtonElement>('#preview-exit')!;
const replay = document.querySelector<HTMLButtonElement>('#preview-replay')!;

function play() {
  stage.classList.remove('is-playing', 'is-exiting');
  // Appliquer la suppression avant de redémarrer les animations du même effet.
  void stage.offsetWidth;
  stage.classList.add('is-playing');
  card.inert = false;
  exit.disabled = false;
}

for (const option of document.querySelectorAll<HTMLInputElement>('input[name="effect"]')) {
  option.addEventListener('change', () => {
    stage.dataset.effect = option.value;
    play();
  });
}

exit.addEventListener('click', () => {
  card.inert = true;
  stage.classList.add('is-exiting');
  exit.disabled = true;
  replay.focus();
});

replay.addEventListener('click', play);
