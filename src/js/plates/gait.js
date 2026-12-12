// Plate: walking without animation clips. A small model of the rules Hollowkin's four-legged
// creatures follow. Each leg picks its own foothold, steps when it trails too far behind, and only
// planted legs can hold the body up, each limited by its own strength. Written for this page; the
// game runs the same rules on physics bodies with joint motors.
import {
  palette, alpha, fitCanvas, createLoop, button, slider, readout, pointerIn, clamp, lerp, smooth, reducedMotion,
} from '../kit.js';

const G = 22;                    // the game's gravity in m/s², about 2.2 times Earth's
const RIDE = 0.43;               // how high the body rides above its footholds
const BONE = 0.275;              // upper and lower leg
const REACH = BONE * 2 * 0.98;   // a paw may be placed within 98 % of the leg's length
const REACH_FLAT = Math.sqrt(REACH * REACH - RIDE * RIDE);
const STEP_TRIGGER = 0.13;       // metres a paw may trail before it wants to step...
const STEP_PER_SPEED = 0.045;    // ...plus this much per m/s of speed
const STEP_HEIGHT = 0.11;
const SWING_SLOW = 0.17;
const SWING_FAST = 0.10;
const LEG_FORCE = 1.25;          // one healthy planted leg can hold 1.25 body weights
const SPRING = 15;               // ride-height spring, rad/s
const DAMPING = 0.95;
const TRACTION = 1.6;
const ACCEL_TIME = 0.12;
const MAX_SLOPE = Math.tan((58 * Math.PI) / 180);
const BODY = 0.6;                // shoulder to hip
const HOME = [0.05, -0.03];      // where a paw rests relative to its hip, along the facing direction
const WEAK = 0.12;               // strength of the injured leg
const DX = 0.1;                  // spacing of the ground samples
const SPAN = 9.6;                // metres of ground that exist; narrow screens show less

export default function mount(host) {
  const canvas = host.querySelector('canvas');
  const bar = host.querySelector('.sim-bar');
  const colors = palette();

  let W = 0, H = 0, scale = 100, shown = 8, tall = 4;
  let speed = 1.6;
  let showRules = true;
  let dragging = false;

  const count = Math.round(SPAN / DX) + 1;
  const heights = new Float32Array(count);
  const rolling = (x) => 1.02 + 0.2 * Math.sin(x * 0.9 + 0.6) + 0.1 * Math.sin(x * 2.1 + 2) + 0.035 * Math.sin(x * 4.7);
  const resetGround = (flat) => { for (let i = 0; i < count; i += 1) heights[i] = flat ? 1.02 : rolling(i * DX); };
  resetGround(false);

  function ground(x) {
    const f = clamp(x / DX, 0, count - 1.001);
    const i = Math.floor(f);
    return lerp(heights[i], heights[i + 1], f - i);
  }
  const slope = (x) => Math.abs(ground(x + 0.06) - ground(x - 0.06)) / 0.12;

  // ---------------------------------------------------------------- the creature
  const kin = {
    x: 1.5, v: 0, dir: 1, blockedFor: 0,
    ends: [{ y: 0, vy: 0, load: 0, capacity: 0 }, { y: 0, vy: 0, load: 0, capacity: 0 }],   // shoulder, hip
    legs: [0, 1, 2, 3].map((i) => ({
      end: i >> 1, far: i & 1, strength: 1, state: 'planted', urgency: 0, ideal: 0, t: 0, time: SWING_SLOW,
      foot: { x: 0, y: 0 }, from: { x: 0, y: 0 }, to: { x: 0, y: 0 },
    })),
  };
  const hipX = (end) => kin.x + kin.dir * (end === 0 ? BODY / 2 : -BODY / 2);

  function settle() {
    kin.v = 0;
    kin.legs.forEach((leg, i) => {
      const x = hipX(leg.end) + kin.dir * (HOME[leg.end] - (i === 1 || i === 2 ? 0.07 : 0));
      leg.state = 'planted'; leg.t = 0;
      leg.foot.x = x; leg.foot.y = ground(x);
    });
    kin.ends.forEach((end, e) => { end.y = ground(hipX(e)) + RIDE; end.vy = 0; });
  }
  settle();

  // A leg may not lift while the other leg on its body segment is in the air, and with four legs
  // the diagonal pairs take turns. Nothing else decides the gait.
  function blockedByGait(i, overlapFrom) {
    for (let j = 0; j < 4; j += 1) {
      const other = kin.legs[j];
      if (j === i || other.state !== 'swing') continue;
      if (j === (i ^ 1)) return true;
      if (j !== 3 - i && other.t < overlapFrom) return true;
    }
    return false;
  }

  // A ray down at the spot the paw would like, then a few tries further along and back towards the
  // hip. A spot counts only if the ground there is not too steep and the leg can reach it.
  function findFoothold(want, hx, hy) {
    const along = Math.sign(kin.v) || kin.dir;
    for (let n = 0; n < 6; n += 1) {
      const x = clamp(want + (n < 3 ? n * 0.07 : -(n - 2) * 0.07) * along, 0.05, SPAN - 0.05);
      const y = ground(x);
      if (slope(x) > MAX_SLOPE) continue;
      if (Math.hypot(x - hx, y - hy) > REACH) continue;
      return { x, y };
    }
    return null;
  }

  function step(dt) {
    const mean = kin.legs.reduce((sum, leg) => sum + leg.strength, 0) / 4;
    const want = kin.dir * speed * Math.min(1, mean / 0.7);
    const fast = clamp((Math.abs(kin.v) - 1.5) / 3.5, 0, 1);
    const swingTime = lerp(SWING_SLOW, SWING_FAST, fast);
    const overlapFrom = lerp(1, 0.55, fast);
    const threshold = Math.min(STEP_TRIGGER + STEP_PER_SPEED * Math.abs(kin.v), 0.85 * REACH_FLAT);

    let frontSearching = false;
    kin.legs.forEach((leg, i) => {
      const end = kin.ends[leg.end];
      const hx = hipX(leg.end);
      leg.ideal = hx + kin.dir * HOME[leg.end] + kin.v * swingTime * 0.5;
      if (leg.state === 'swing') {
        leg.t = Math.min(1, leg.t + dt / leg.time);
        const u = smooth(leg.t);
        leg.foot.x = lerp(leg.from.x, leg.to.x, u);
        leg.foot.y = lerp(leg.from.y, ground(leg.to.x), u) + STEP_HEIGHT * Math.sin(Math.PI * leg.t);
        if (leg.t >= 1) leg.state = 'planted';
        return;
      }
      if (leg.state === 'planted') {
        leg.foot.y = ground(leg.foot.x);   // the ground may have been reshaped under the paw
        const trailing = (leg.ideal - leg.foot.x) * (Math.sign(kin.v) || kin.dir);
        leg.urgency = Math.max(0, trailing) / threshold;
        if (Math.hypot(leg.foot.x - hx, leg.foot.y - end.y) > BONE * 2) leg.urgency = 3;   // over-stretched
      } else {
        leg.urgency = 3;
        leg.foot.x = lerp(leg.foot.x, hx, 0.2);
        leg.foot.y = lerp(leg.foot.y, end.y - BONE * 1.5, 0.2);
      }
      if (leg.urgency < 1) return;
      if (leg.urgency < 3 && blockedByGait(i, overlapFrom)) return;
      const time = swingTime * lerp(0.55, 1, kin.legs[i ^ 1].strength);   // a weak partner: hurry, which is a limp
      const spot = findFoothold(leg.ideal + kin.v * time, hx + kin.v * time, end.y);
      if (!spot) {
        leg.state = 'air';
        if (leg.end === 0) frontSearching = true;
        return;
      }
      leg.state = 'swing'; leg.t = 0; leg.time = time;
      leg.from.x = leg.foot.x; leg.from.y = leg.foot.y;
      leg.to = spot;
    });

    // Each end of the body is pushed up by a spring towards its ride height, but never harder than
    // the planted legs under it can push.
    let support = 0;
    kin.ends.forEach((end, e) => {
      const planted = kin.legs.filter((leg) => leg.end === e && leg.state === 'planted');
      end.capacity = planted.reduce((sum, leg) => sum + LEG_FORCE * leg.strength, 0);
      const hx = hipX(e);
      const footing = planted.length ? planted.reduce((sum, leg) => sum + leg.foot.y, 0) / planted.length : ground(hx);
      const accel = SPRING * SPRING * (footing + RIDE - end.y) - 2 * DAMPING * SPRING * end.vy;
      const needed = 0.5 * (G + accel);
      const applied = clamp(needed, 0, end.capacity * G);
      end.load = applied / G;
      support += applied;
      end.vy += (applied / 0.5 - G) * dt;
      end.y += end.vy * dt;
      const belly = ground(hx) + 0.13;
      if (end.y < belly) { end.y = belly; end.vy = Math.max(0, end.vy); }
    });

    // Traction comes from the same support force, so a body that is barely held up barely pushes.
    const grip = TRACTION * support;
    kin.v += clamp((want - kin.v) / ACCEL_TIME, -grip, grip) * dt;
    kin.x += kin.v * dt;

    // Turn around at the edge of the ground, or when the front legs find nothing to stand on.
    kin.blockedFor = frontSearching ? kin.blockedFor + dt : 0;
    const edge = 0.95;
    if ((kin.dir > 0 && kin.x > shown - edge) || (kin.dir < 0 && kin.x < edge) || kin.blockedFor > 0.5) {
      // The body flips about its middle, as the game's rigs do: the ends trade places and every paw
      // keeps its place relative to its own hip.
      if (kin.blockedFor > 0.5) kin.x -= kin.dir * 0.12;
      kin.dir = -kin.dir;
      kin.blockedFor = 0;
      kin.v = 0;
      for (const leg of kin.legs) {
        for (const point of [leg.foot, leg.from, leg.to]) point.x = 2 * kin.x - point.x;
      }
      const [front, rear] = kin.ends;
      [front.y, rear.y] = [rear.y, front.y];
      [front.vy, rear.vy] = [rear.vy, front.vy];
    }
  }

  // ---------------------------------------------------------------- drawing
  const sx = (x) => x * scale;
  const sy = (y) => H - y * scale;

  function knee(hx, hy, fx, fy, bend) {
    const dx = fx - hx, dy = fy - hy;
    const d = Math.min(Math.hypot(dx, dy), BONE * 2 - 0.001) || 0.001;
    const out = Math.sqrt(Math.max(0, BONE * BONE - (d * d) / 4));
    return { x: hx + dx / 2 + (-dy / d) * out * bend, y: hy + dy / 2 + (dx / d) * out * bend };
  }

  function drawLeg(c, leg) {
    const end = kin.ends[leg.end];
    const hx = hipX(leg.end);
    const hy = end.y - 0.02;
    // Elbows point back, knees point forward.
    const k = knee(hx, hy, leg.foot.x, leg.foot.y, (leg.end === 0 ? 1 : -1) * kin.dir);
    c.beginPath();
    c.moveTo(sx(hx), sy(hy));
    c.lineTo(sx(k.x), sy(k.y));
    c.lineTo(sx(leg.foot.x), sy(leg.foot.y));
    c.lineWidth = Math.max(2.5, scale * 0.055);
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = leg.strength < 1 ? colors.simSignal : (leg.far ? far : near);
    c.stroke();
  }

  // The body is a dark shape by day and a lit one below ground, as in the game.
  let near = '', far = '';

  function draw() {
    const c = context;
    c.clearRect(0, 0, W, H);
    near = colors.dark ? colors.simRim : colors.simBody;
    far = colors.dark ? alpha(colors.simRim, 0.5) : colors.simRim;

    // Ground.
    c.beginPath();
    c.moveTo(0, H);
    for (let i = 0; i < count; i += 1) c.lineTo(sx(i * DX), sy(heights[i]));
    c.lineTo(sx(SPAN), H);
    c.closePath();
    c.fillStyle = colors.simTerrain;
    c.fill();
    c.beginPath();
    for (let i = 0; i < count; i += 1) c.lineTo(sx(i * DX), sy(heights[i]));
    c.lineWidth = 2; c.strokeStyle = colors.simTerrainEdge; c.stroke();

    const [front, rear] = kin.ends;
    const fx = hipX(0), rx = hipX(1);

    if (showRules) {
      c.font = `${Math.max(10, Math.min(12, W / 60))}px "B612 Mono", ui-monospace, monospace`;
      c.textAlign = 'center';
      for (const leg of kin.legs) {
        const due = leg.urgency >= 1;
        const gx = sx(leg.ideal), gy = sy(ground(leg.ideal));
        // where the paw would like to be
        c.beginPath(); c.moveTo(gx, gy - 7); c.lineTo(gx, gy + 7);
        c.lineWidth = 1.5; c.strokeStyle = alpha(colors.ink, 0.55); c.stroke();
        if (leg.state === 'swing') {   // the ray that found the next foothold
          c.setLineDash([3, 4]);
          c.beginPath(); c.moveTo(sx(leg.to.x), sy(kin.ends[leg.end].y)); c.lineTo(sx(leg.to.x), sy(leg.to.y));
          c.strokeStyle = alpha(colors.ink, 0.5); c.stroke();
          c.setLineDash([]);
          c.beginPath(); c.arc(sx(leg.to.x), sy(leg.to.y), 4, 0, 7);
          c.strokeStyle = colors.ink; c.stroke();
        } else if (leg.state === 'planted') {   // how far the paw trails its spot
          c.beginPath(); c.moveTo(sx(leg.foot.x), sy(leg.foot.y) + 9); c.lineTo(gx, gy + 9);
          c.lineWidth = 3; c.strokeStyle = due ? colors.simSignal : alpha(colors.ink, 0.4); c.stroke();
        }
      }
    }

    // Far legs, body, near legs.
    kin.legs.filter((leg) => leg.far).forEach((leg) => drawLeg(c, leg));

    const bodyW = scale * 0.25;
    const lift = 0.04;
    c.lineCap = 'round';
    // tail
    c.beginPath();
    c.moveTo(sx(rx), sy(rear.y + lift));
    c.quadraticCurveTo(sx(rx - kin.dir * 0.3), sy(rear.y - 0.12), sx(rx - kin.dir * 0.58), sy(rear.y + 0.02 + 0.03 * Math.sin(kin.x * 9)));
    c.lineWidth = scale * 0.045; c.strokeStyle = near; c.stroke();
    // torso
    c.beginPath();
    c.moveTo(sx(rx), sy(rear.y + lift));
    c.lineTo(sx(fx), sy(front.y + lift));
    c.lineWidth = bodyW; c.strokeStyle = near; c.stroke();
    // head and ear
    const hx = fx + kin.dir * 0.2, hy = front.y + lift + 0.05;
    c.beginPath();
    c.ellipse(sx(hx), sy(hy), scale * 0.15, scale * 0.105, -kin.dir * 0.25, 0, 7);
    c.fillStyle = near; c.fill();
    c.beginPath();
    c.ellipse(sx(hx - kin.dir * 0.08), sy(hy + 0.11), scale * 0.04, scale * 0.065, kin.dir * 0.4, 0, 7);
    c.fill();
    c.beginPath();
    c.arc(sx(hx + kin.dir * 0.07), sy(hy + 0.02), Math.max(1.6, scale * 0.018), 0, 7);
    c.fillStyle = colors.dark ? colors.plate : colors.simCocoon; c.fill();

    kin.legs.filter((leg) => !leg.far).forEach((leg) => drawLeg(c, leg));

    if (showRules) {
      // planted paws, and how much each end is carrying of what its planted legs could carry
      for (const leg of kin.legs) {
        if (leg.state !== 'planted') continue;
        c.beginPath(); c.arc(sx(leg.foot.x), sy(leg.foot.y), 3.2, 0, 7);
        c.fillStyle = leg.strength < 1 ? colors.simSignal : colors.ink; c.fill();
      }
      c.textAlign = 'center';
      kin.ends.forEach((end, e) => {
        const short = end.load > end.capacity - 0.01;
        c.fillStyle = short ? colors.simSignal : colors.inkSoft;
        c.fillText(`${end.load.toFixed(2)} of ${end.capacity.toFixed(2)}`, sx(hipX(e)) + (e === 0 ? 1 : -1) * kin.dir * 16, sy(end.y + 0.42));
      });
    }

    const planted = kin.legs.filter((leg) => leg.state === 'planted').length;
    report(`speed ${Math.abs(kin.v).toFixed(1)} m/s\n${planted} of 4 paws planted`);
  }

  // ---------------------------------------------------------------- input
  function sculpt(event) {
    const p = pointerIn(canvas, event);
    const x = p.x / scale;
    const target = clamp((H - p.y) / scale, 0.3, tall - 1.15);
    for (let i = 0; i < count; i += 1) {
      const d = (i * DX - x) / 0.42;
      if (Math.abs(d) > 2.5) continue;
      heights[i] = lerp(heights[i], target, Math.exp(-d * d) * (event.type === 'pointerdown' ? 0.55 : 0.3));
    }
    loop.redraw();
  }
  canvas.addEventListener('pointerdown', (event) => {
    dragging = true;
    if (event.pointerType !== 'touch') canvas.setPointerCapture(event.pointerId);
    sculpt(event);
  });
  canvas.addEventListener('pointermove', (event) => { if (dragging) sculpt(event); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => canvas.addEventListener(type, () => { dragging = false; }));
  canvas.style.cursor = 'crosshair';

  const { context } = fitCanvas(canvas, (size) => {
    W = size.w; H = size.h;
    shown = clamp(W / 150, 3.6, SPAN);
    scale = W / shown;
    tall = H / scale;
    kin.x = clamp(kin.x, 0.95, shown - 0.95);
  });

  const loop = createLoop(host, { step, draw });

  const still = reducedMotion.matches;
  button(bar, still ? 'Start' : 'Pause', (element) => {
    loop.setPaused(!loop.paused);
    element.textContent = loop.paused ? 'Resume' : 'Pause';
  });
  button(bar, 'Injure a front leg', (element) => {
    const leg = kin.legs[0];
    leg.strength = leg.strength < 1 ? 1 : WEAK;
    element.textContent = leg.strength < 1 ? 'Heal the leg' : 'Injure a front leg';
    element.setAttribute('aria-pressed', String(leg.strength < 1));
    loop.redraw();
  }, { pressed: false });
  button(bar, 'Show the rules', (element) => {
    showRules = !showRules;
    element.setAttribute('aria-pressed', String(showRules));
    loop.redraw();
  }, { pressed: true });
  button(bar, 'Flatten the ground', () => { resetGround(true); loop.redraw(); });
  slider(bar, 'Speed', { min: 0.4, max: 3.2, value: speed, step: 0.1 }, (value) => { speed = value; });
  const report = readout(bar);

  if (still) loop.setPaused(true);
  addEventListener('themechange', () => loop.redraw());
  loop.redraw();
}
