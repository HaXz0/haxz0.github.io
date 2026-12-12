// Real captures shown as a set: either a short film strip that plays (mode "frames") or labelled
// stills to switch between (mode "fade"). Without JavaScript the first frame is simply an image.
import { reducedMotion } from './kit.js';

export default function mount(figure) {
  const key = figure.dataset.seq;
  const names = JSON.parse(figure.dataset.frames);
  const labels = JSON.parse(figure.dataset.labels || '[]');
  const fade = figure.dataset.mode === 'fade';
  const stage = figure.querySelector('.seq-stage');
  const bar = figure.querySelector('.seq-bar');
  const first = stage.querySelector('img');

  const frames = [first];
  for (let i = 1; i < names.length; i += 1) {
    const image = document.createElement('img');
    image.alt = '';
    image.decoding = 'async';
    image.width = first.width;
    image.height = first.height;
    image.src = `/media/${key}-${names[i]}.webp`;
    stage.append(image);
    frames.push(image);
  }

  let current = 0;
  const show = (index) => {
    current = index;
    frames.forEach((image, i) => image.classList.toggle('is-on', i === index));
  };
  show(0);
  bar.hidden = false;

  if (fade) {
    // One button per still.
    const buttons = labels.map((label, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = label;
      button.setAttribute('aria-pressed', String(i === 0));
      button.addEventListener('click', () => {
        show(i);
        buttons.forEach((other, j) => other.setAttribute('aria-pressed', String(i === j)));
      });
      bar.append(button);
      return button;
    });
    return;
  }

  // Film strip: play, pause, scrub.
  const frameTime = 1000 / (Number(figure.dataset.fps) || 5);
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'btn';
  const scrub = document.createElement('input');
  scrub.type = 'range';
  scrub.min = 0;
  scrub.max = frames.length - 1;
  scrub.value = 0;
  scrub.setAttribute('aria-label', 'Frame');
  const label = document.createElement('span');
  label.className = 'seq-label';
  bar.append(play, scrub, label);

  let wanted = !reducedMotion.matches;   // the visitor's choice; starts as "play" unless motion is reduced
  let visible = false;
  let ready = false;
  let timer = 0;
  let last = 0;

  const render = () => {
    scrub.value = current;
    label.textContent = `Frame ${current + 1} of ${frames.length}`;
    play.textContent = wanted ? 'Pause' : 'Play';
  };

  const tick = (now) => {
    timer = 0;
    if (now - last >= frameTime) {
      last = now;
      show((current + 1) % frames.length);
      render();
    }
    run();
  };
  function run() {
    if (timer || !wanted || !visible || !ready || document.hidden) return;
    timer = requestAnimationFrame(tick);
  }
  const stop = () => { if (timer) cancelAnimationFrame(timer); timer = 0; };

  play.addEventListener('click', () => {
    wanted = !wanted;
    if (!wanted) stop();
    render();
    run();
  });
  scrub.addEventListener('input', () => {
    wanted = false;
    stop();
    show(Number(scrub.value));
    render();
  });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) stop();
    run();
  }, { threshold: 0.5 }).observe(stage);
  document.addEventListener('visibilitychange', run);

  Promise.allSettled(frames.map((image) => (image.complete ? Promise.resolve() : image.decode()))).then(() => {
    ready = true;
    run();
  });
  render();
}
