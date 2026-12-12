// Plate: the tutorial narrator from PewPewArena. One timeline, worked out from the text, decides when
// each subtitle word appears and where each burst of the generated voice goes. Written for this page;
// the timing constants, the voice recipe and the spring are the project's. The random numbers are not
// Unity's, so the pitches differ from the game's files.
import { palette, alpha, fitCanvas, createLoop, button, readout, clamp, random } from '../kit.js';

// SpeakerVoiceLineTiming.cs
const BASE = 0.16, PER_LETTER = 0.045, SHORTEST = 0.14, LONGEST = 0.6, GAP = 0.09, PAUSE = 0.18;
// SpeakerVoiceLineGenerator.cs
const RATE = 22050;
// SpeakerDialogue.cs
const INTENSITY = 0.35, STIFFNESS = 220, DAMPING = 14;
const TAIL = 0.6;          // seconds shown after the last word, while the spring settles
const HZ = 120;
const PULSE = 8;           // the drawn speaker moves this many times more than the one in the game

const LINES = [
  'Welcome to Pew Pew Arena, in this short tutorial we will go over the basics of how to play. Press W A S D to walk',
  'Good job, you can walk, now lets see if you can run AND jump at the same time. Use SPACE to jump.',
  'Stupid',
  'Now wallrun',
  'So congrats, you can move. Now lets see if you can shoot',
  "Wow you're not completely incompetent, good luck, you're gonna need it",
];

function buildTimeline(sentence) {
  const words = [];
  let cursor = 0;
  for (const text of sentence.split(/[ \n\t]+/).filter(Boolean)) {
    const letters = text.replace(/^[,.!?;:]+|[,.!?;:]+$/g, '');
    const duration = clamp(BASE + PER_LETTER * letters.length, SHORTEST, LONGEST);
    words.push({ text, start: cursor, duration });
    cursor += duration + GAP;
    if (/[,.!?]$/.test(text)) cursor += PAUSE;
  }
  return { words, total: words.length ? cursor - GAP : 0 };
}

// One burst per word: a wandering tone with a second harmonic, plus low-passed noise.
function synthesize(timeline) {
  const samples = new Float32Array(Math.max(1, Math.ceil(timeline.total * RATE)));
  const rand = random(12345);
  for (const word of timeline.words) {
    const start = Math.round(word.start * RATE);
    const length = Math.round(word.duration * RATE);
    const pitch = 170 + rand() * 90;
    const vibratoRate = 7 + rand() * 4;
    let noise = 0;
    for (let i = 0; i < length && start + i < samples.length; i += 1) {
      const time = i / RATE;
      const envelope = Math.sin(Math.PI * (i / Math.max(1, length - 1)));
      const vibrato = 1 + 0.06 * Math.sin(2 * Math.PI * vibratoRate * time);
      const phase = 2 * Math.PI * pitch * vibrato * time;
      const tone = Math.sin(phase) + 0.35 * Math.sin(phase * 2);
      noise += (rand() * 2 - 1 - noise) * 0.35;
      samples[start + i] += 0.16 * envelope * (0.75 * tone + 0.25 * noise);
    }
  }
  return samples;
}

// What the speaker does with that sound: loudness sets a target size, an underdamped spring chases it.
function respond(samples, total) {
  const count = Math.ceil((total + TAIL) * HZ);
  const target = new Float32Array(count);
  const size = new Float32Array(count);
  let scale = 1, velocity = 0, peak = 0.001, dip = 0;
  for (let i = 0; i < count; i += 1) {
    const at = Math.floor((i / HZ) * RATE);
    let sum = 0;
    for (let k = 0; k < 256; k += 1) {
      const sample = samples[at + k] || 0;
      sum += sample * sample;
    }
    const goal = 1 + Math.sqrt(sum / 256) * INTENSITY;
    velocity += ((goal - scale) * STIFFNESS - velocity * DAMPING) / HZ;
    scale += velocity / HZ;
    target[i] = goal;
    size[i] = scale;
    peak = Math.max(peak, scale - 1, goal - 1);
    dip = Math.max(dip, 1 - scale);
  }
  return { target, size, peak, dip };
}

export default function mount(host) {
  const canvas = host.querySelector('canvas');
  const bar = host.querySelector('.sim-bar');
  const colors = palette();

  let W = 0, H = 0;
  let sentence = LINES[0];
  let lineIndex = 0;
  let timeline, samples, curves;
  let playing = false;
  let time = 0;
  let sound = false;
  let audio = null, source = null, startedAt = 0;
  let heard = false;   // whether the sound was really running at the last step

  function prepare(text) {
    stop();
    sentence = text;
    timeline = buildTimeline(text);
    samples = synthesize(timeline);
    curves = respond(samples, timeline.total);
    time = 0;
    tell();
  }

  function tell() {
    const count = timeline.words.length;
    if (!playing) {
      report(count ? `${count} word${count === 1 ? '' : 's'}\n${timeline.total.toFixed(1)} s, worked out from the text` : 'type a line');
      return;
    }
    const shown = timeline.words.filter((word) => word.start <= time).length;
    report(`word ${shown} of ${count}\n${Math.min(time, timeline.total).toFixed(1)} of ${timeline.total.toFixed(1)} s`);
  }

  function stopSound() {
    if (!source) return;
    try { source.stop(); } catch { /* already ended */ }
    source = null;
  }

  function startSound(offset) {
    stopSound();
    if (!sound || !audio || offset >= timeline.total) return;
    const buffer = audio.createBuffer(1, samples.length, RATE);
    buffer.copyToChannel(samples, 0);
    source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start(0, offset);
    startedAt = audio.currentTime - offset;
    heard = audio.state === 'running';
  }

  function stop() {
    playing = false;
    stopSound();
    if (playButton) playButton.textContent = 'Play the line';
  }

  function play() {
    if (!timeline.words.length) return;
    playing = true;
    time = 0;
    playButton.textContent = 'Stop';
    startSound(0);
  }

  function step(dt) {
    if (!playing) return;
    // The sound's own clock leads while it is really playing. If the browser holds the sound back,
    // the picture keeps time by itself, and the sound joins in at the right word once it is let go.
    const running = Boolean(source) && audio.state === 'running';
    if (running && !heard) startSound(time);
    time = running ? audio.currentTime - startedAt : time + dt;
    if (time >= timeline.total + TAIL) {
      stop();
      time = 0;
    }
    tell();
  }

  // ---------------------------------------------------------------- drawing
  function wrap(c, words, x, y, width, lineHeight, paint) {
    let cx = x, cy = y;
    const space = c.measureText(' ').width;
    for (const word of words) {
      const w = c.measureText(word.text).width;
      if (cx > x && cx + w > x + width) { cx = x; cy += lineHeight; }
      paint(word, cx, cy);
      cx += w + space;
    }
  }

  function draw() {
    const c = context;
    c.clearRect(0, 0, W, H);
    if (!timeline) return;
    const pad = Math.max(14, W * 0.03);
    const split = Math.round(H * 0.46);
    const idle = !playing;
    const frame = Math.min(curves.size.length - 1, Math.floor(time * HZ));
    const scale = idle ? 1 : curves.size[frame];

    // The speaker.
    const radius = clamp(H * 0.11, 18, 46);
    const sx = pad + radius * 1.25, sy = split * 0.52;
    const live = 1 + (scale - 1) * PULSE;
    c.beginPath();
    c.arc(sx, sy, radius * 1.25 * live, 0, Math.PI * 2);
    c.fillStyle = colors.dark ? alpha(colors.simRim, 0.35) : alpha(colors.simBody, 0.9);
    c.fill();
    c.beginPath();
    c.arc(sx, sy, radius * 0.72 * live, 0, Math.PI * 2);
    c.lineWidth = Math.max(2, radius * 0.12);
    c.strokeStyle = colors.simSignal;
    c.stroke();
    c.beginPath();
    c.arc(sx, sy, radius * 0.22 * live, 0, Math.PI * 2);
    c.fillStyle = colors.simSignal;
    c.fill();

    // The subtitle: a word is drawn once its start time has passed.
    const size = clamp(W / 40, 15, 23);
    c.font = `500 ${size}px Piazzolla, Georgia, serif`;
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    const tx = sx + radius * 1.25 + pad;
    wrap(c, timeline.words, tx, pad + size, W - tx - pad, size * 1.4, (word, x, y) => {
      const shown = idle || word.start <= time;
      if (!shown) return;
      c.fillStyle = idle ? alpha(colors.ink, 0.45) : colors.ink;
      c.fillText(word.text, x, y);
    });

    // The shared timeline.
    const left = pad, right = W - pad;
    const span = timeline.total + TAIL;
    const xAt = (seconds) => left + (seconds / span) * (right - left);
    const base = H - pad - 16;
    const barHeight = clamp(H * 0.05, 8, 14);
    const top = split + 26;
    const floor = base - barHeight - 12;
    const range = curves.peak * 1.08 + curves.dip;
    const yAt = (value) => floor - ((value - 1 + curves.dip) / range) * (floor - top);

    c.lineWidth = 1;
    c.strokeStyle = alpha(colors.ink, 0.25);
    c.beginPath();
    c.moveTo(left, base + 0.5);
    c.lineTo(right, base + 0.5);
    c.stroke();
    c.font = `${clamp(W / 70, 10, 12)}px "B612 Mono", ui-monospace, monospace`;
    c.fillStyle = colors.inkSoft;
    c.textBaseline = 'top';
    const every = span > 6 ? 2 : span > 2.5 ? 1 : 0.5;
    for (let seconds = 0; seconds <= span; seconds += every) {
      c.textAlign = seconds === 0 ? 'left' : 'center';
      c.fillText(`${seconds} s`, xAt(seconds), base + 4);
    }

    for (const word of timeline.words) {
      const x0 = xAt(word.start), x1 = xAt(word.start + word.duration);
      const done = !idle && word.start <= time;
      c.fillStyle = done ? colors.ink : alpha(colors.ink, 0.22);
      c.fillRect(x0, base - barHeight, Math.max(1.5, x1 - x0 - 1), barHeight);
    }

    const trace = (values, upTo, style, width) => {
      c.beginPath();
      for (let i = 0; i <= upTo; i += 1) {
        const x = xAt(i / HZ), y = yAt(values[i]);
        if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.lineWidth = width;
      c.strokeStyle = style;
      c.lineJoin = 'round';
      c.stroke();
    };
    const end = curves.size.length - 1;
    trace(curves.target, end, alpha(colors.ink, idle ? 0.3 : 0.16), 1);
    trace(curves.size, end, alpha(colors.simSignal, idle ? 0.75 : 0.25), 1.5);
    if (!idle) {
      trace(curves.target, frame, alpha(colors.ink, 0.5), 1);
      trace(curves.size, frame, colors.simSignal, 2);
      const x = xAt(time);
      c.beginPath();
      c.moveTo(x, top);
      c.lineTo(x, base);
      c.lineWidth = 1;
      c.strokeStyle = colors.ink;
      c.stroke();
    }

    // The legend sits on one row above the curves, so it never covers them.
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    const row = split + 8;
    c.fillStyle = alpha(colors.ink, 0.5);
    c.fillRect(left, row - 1, 12, 1.5);
    c.fillStyle = colors.inkSoft;
    c.fillText('loudness', left + 18, row);
    const second = left + 18 + c.measureText('loudness').width + 20;
    c.fillStyle = colors.simSignal;
    c.fillRect(second, row - 1.5, 12, 2.5);
    c.fillStyle = colors.inkSoft;
    c.fillText('speaker size', second + 18, row);
  }

  const { context } = fitCanvas(canvas, (size) => { W = size.w; H = size.h; });
  const loop = createLoop(host, { step, draw });

  // ---------------------------------------------------------------- controls
  const field = document.createElement('label');
  field.className = 'field';
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 140;
  input.value = sentence;
  input.autocomplete = 'off';
  input.spellcheck = false;
  field.append('Line', input);
  bar.append(field);
  input.addEventListener('input', () => { prepare(input.value); loop.redraw(); });
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { play(); } });

  let playButton = null;
  playButton = button(bar, 'Play the line', () => { if (playing) { stop(); time = 0; tell(); loop.redraw(); } else play(); });
  button(bar, 'Next line from the game', () => {
    lineIndex = (lineIndex + 1) % LINES.length;
    input.value = LINES[lineIndex];
    prepare(input.value);
    loop.redraw();
  });
  const Context = window.AudioContext || window.webkitAudioContext;
  if (Context) {
    button(bar, 'Sound', (element) => {
      sound = !sound;
      element.setAttribute('aria-pressed', String(sound));
      if (sound) {
        audio ??= new Context();
        audio.resume();
        if (playing) startSound(time);
      } else {
        stopSound();
      }
    }, { pressed: false });
  }
  const report = readout(bar);

  // Sound never plays on its own and never carries on once the demo is out of sight.
  new IntersectionObserver(([entry]) => { if (!entry.isIntersecting && playing) { stop(); time = 0; tell(); } }).observe(host);
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) { stop(); time = 0; tell(); } });

  prepare(sentence);
  document.fonts?.ready.then(() => loop.redraw());
  addEventListener('themechange', () => loop.redraw());
  loop.redraw();
}
