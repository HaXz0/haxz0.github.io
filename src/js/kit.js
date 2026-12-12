// Shared by every canvas demo: sizing, a fixed-step loop that sleeps when nobody can see it,
// theme colours, and small controls.

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const COLOR_NAMES = [
  'ink', 'ink-soft', 'mist', 'plate', 'rule', 'rule-strong', 'ember',
  'sim-strand', 'sim-body', 'sim-rim', 'sim-eye', 'sim-signal', 'sim-cocoon',
  'sim-terrain', 'sim-terrain-edge', 'sim-water', 'ridge-far', 'ridge-mid', 'ridge-near',
];

// The page's colours, resolved to something a canvas understands. `light-dark()` values are
// resolved by letting a probe element compute them.
export function palette() {
  const probe = document.createElement('i');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  document.body.append(probe);
  const colors = {};
  const read = () => {
    for (const name of COLOR_NAMES) {
      probe.style.color = `var(--${name})`;
      colors[name.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = getComputedStyle(probe).color;
    }
    colors.dark = matchMedia('(prefers-color-scheme: dark)').matches
      ? document.documentElement.dataset.theme !== 'light'
      : document.documentElement.dataset.theme === 'dark';
  };
  read();
  addEventListener('themechange', read);
  return colors;
}

// Colour with a different opacity: 'rgb(1, 2, 3)' -> 'rgb(1 2 3 / 0.4)'.
export function alpha(color, a) {
  const parts = color.match(/[\d.]+/g);
  if (!parts) return color;
  return `rgb(${parts[0]} ${parts[1]} ${parts[2]} / ${a})`;
}

// Keeps a canvas at the size of its box, with at most two device pixels per CSS pixel.
export function fitCanvas(canvas, onResize) {
  const context = canvas.getContext('2d');
  const size = { w: 0, h: 0, dpr: 1 };
  const apply = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (w === size.w && h === size.h && dpr === size.dpr) return;
    size.w = w; size.h = h; size.dpr = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    onResize(size);
  };
  new ResizeObserver(apply).observe(canvas);
  apply();
  return { context, size };
}

// Fixed-step simulation loop. It only runs while the element is on screen, the tab is visible and
// the demo is not paused, so an idle page costs nothing.
export function createLoop(element, { step, draw, dt = 1 / 120, maxSteps = 6 }) {
  let frame = 0;
  let last = 0;
  let carry = 0;
  let onScreen = false;
  let paused = false;
  const state = { time: 0, get paused() { return paused; } };

  const tick = (now) => {
    frame = 0;
    const elapsed = Math.min((now - last) / 1000, 0.1);
    last = now;
    carry += elapsed;
    let steps = 0;
    while (carry >= dt && steps < maxSteps) {
      step(dt);
      state.time += dt;
      carry -= dt;
      steps += 1;
    }
    if (steps === maxSteps) carry = 0;
    draw();
    schedule();
  };

  function schedule() {
    if (frame || paused || !onScreen || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    schedule();
  }).observe(element);
  document.addEventListener('visibilitychange', schedule);

  state.setPaused = (value) => {
    paused = value;
    if (paused && frame) { cancelAnimationFrame(frame); frame = 0; }
    schedule();
    if (paused) draw();
  };
  // Advance without drawing, used to settle a simulation before the first frame.
  state.warm = (seconds) => {
    for (let t = 0; t < seconds; t += dt) { step(dt); state.time += dt; }
  };
  state.redraw = () => { if (!frame) draw(); };
  return state;
}

export function button(bar, label, onClick, { pressed } = {}) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'btn';
  element.textContent = label;
  if (pressed !== undefined) element.setAttribute('aria-pressed', String(pressed));
  element.addEventListener('click', () => onClick(element));
  bar.append(element);
  return element;
}

export function slider(bar, label, { min, max, value, step = 1 }, onInput) {
  const wrap = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = min; input.max = max; input.step = step; input.value = value;
  input.addEventListener('input', () => onInput(Number(input.value)));
  wrap.append(label, input);
  bar.append(wrap);
  return input;
}

export function readout(bar) {
  const element = document.createElement('output');
  element.className = 'readout';
  bar.append(element);
  return (text) => { if (element.textContent !== text) element.textContent = text; };
}

// Pointer position inside a canvas, in CSS pixels.
export function pointerIn(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
// Minimum-jerk ease: starts and ends with zero velocity and acceleration.
export const minJerk = (t) => t * t * t * (10 + t * (-15 + 6 * t));

// Small deterministic random generator, so a demo looks the same on every visit.
export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
