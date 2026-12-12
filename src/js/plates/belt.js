// Plate: the belt rule from House of Ghosts, seen from above. A headset reports where the head is
// and where it points, nothing about the hips, so the belt has to guess. Written for this page;
// the dead zone, the smoothing and the return time are the project's values.
import {
  palette, alpha, fitCanvas, createLoop, button, slider, readout, pointerIn, clamp, lerp, smooth, reducedMotion,
} from '../kit.js';

const DEAD_ZONE = 45;                  // PlayerBelt.turnDeadZone, degrees
const SHARPNESS = 10;                  // PlayerBelt.turnSharpness
const SLOT = { x: -0.18, z: 0.04 };    // the left hip slot, metres in belt space (x right, z forward)
const RETURN_SPEED = 3;                // BeltSlot.returnSpeed, metres per second
const RETURN_MIN = 0.2;                // BeltSlot.minimumReturnTime, seconds
const RETURN_MAX = 0.6;                // BeltSlot.maximumReturnTime, seconds
const VIEW = 1.2;                      // metres of floor shown top to bottom

// Where the head looks while nobody is steering: two glances the belt ignores, then a real turn.
const SCRIPT = [[0, 1.4], [34, 1.1], [-30, 1.2], [18, 0.9], [112, 1.8], [150, 1.5], [70, 1.3], [-25, 1.7], [-120, 1.9], [-40, 1.4]];
const SCRIPT_LENGTH = SCRIPT.reduce((sum, [, seconds]) => sum + seconds, 0);

const RAD = Math.PI / 180;
const deltaAngle = (from, to) => {
  let d = (to - from) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};
// Belt or head space to floor space. Yaw is clockwise seen from above, 0 pointing up the screen.
const turn = (p, yaw) => {
  const c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD);
  return { x: p.x * c + p.z * s, z: -p.x * s + p.z * c };
};
const side = (degrees) => (Math.abs(degrees) < 0.5 ? '' : degrees > 0 ? ' right' : ' left');

export default function mount(host) {
  const canvas = host.querySelector('canvas');
  const bar = host.querySelector('.sim-bar');
  const colors = palette();
  const still = reducedMotion.matches;

  let W = 0, H = 0, scale = 300, cx = 0, cy = 0;
  let headYaw = 0, headTarget = 0, beltYaw = 0;
  let deadZone = DEAD_ZONE;
  let glued = false;
  let steering = still;          // false while the script is turning the head
  let idle = 0;
  let clock = 0;
  let pushing = 0;               // -1 or 1 while the head is dragging the belt round

  const light = { state: 'holstered', x: 0, z: 0, from: null, u: 0, time: 0, last: 0, told: 0 };
  let hand = null;               // floor position of the hand that holds the flashlight
  let demo = 0;                  // seconds left of the scripted draw

  const toScreen = (p) => ({ x: cx + p.x * scale, y: cy - p.z * scale });
  const toFloor = (p) => ({ x: (p.x - cx) / scale, z: (cy - p.y) / scale });
  const slotOnFloor = () => turn(SLOT, beltYaw);

  function scripted(t) {
    let at = t % SCRIPT_LENGTH;
    for (const [yaw, seconds] of SCRIPT) {
      if (at < seconds) return yaw;
      at -= seconds;
    }
    return 0;
  }

  function release() {
    if (light.state !== 'held') return;
    const slot = slotOnFloor();
    const distance = Math.hypot(light.x - slot.x, light.z - slot.z);
    light.state = 'returning';
    light.from = { x: light.x, z: light.z };
    light.u = 0;
    light.time = clamp(distance / RETURN_SPEED, RETURN_MIN, RETURN_MAX);
    light.last = light.time;
    hand = null;
  }

  function step(dt) {
    clock += dt;
    if (!steering) headTarget = scripted(clock);
    else if (!still && hand === null && demo <= 0) {
      idle += dt;
      if (idle > 5) steering = false;
    }
    headYaw += deltaAngle(headYaw, headTarget) * (1 - Math.exp(-(steering ? 16 : 4.5) * dt));

    // The rule, as in PlayerBelt.UpdatePose.
    if (glued) {
      beltYaw = headYaw;
      pushing = 0;
    } else {
      const difference = deltaAngle(beltYaw, headYaw);
      const target = headYaw - clamp(difference, -deadZone, deadZone);
      const blend = 1 - Math.exp(-SHARPNESS * dt);
      beltYaw += deltaAngle(beltYaw, target) * blend;
      pushing = Math.abs(difference) > deadZone + 0.4 ? Math.sign(difference) : 0;
    }

    if (demo > 0) {
      demo -= dt;
      hand = turn({ x: -0.05, z: 0.42 }, headYaw);
      if (demo <= 0) release();
    }
    const slot = slotOnFloor();
    if (light.state === 'held' && hand) {
      light.x = lerp(light.x, hand.x, 1 - Math.exp(-30 * dt));
      light.z = lerp(light.z, hand.z, 1 - Math.exp(-30 * dt));
    } else if (light.state === 'returning') {
      light.u = Math.min(1, light.u + dt / light.time);
      const k = smooth(light.u);
      light.x = lerp(light.from.x, slot.x, k);
      light.z = lerp(light.from.z, slot.z, k);
      if (light.u >= 1) { light.state = 'holstered'; light.told = 2.5; }
    } else if (light.state === 'holstered') {
      light.x = slot.x;
      light.z = slot.z;
      light.told = Math.max(0, light.told - dt);
    }

    const off = deltaAngle(beltYaw, headYaw);
    const first = Math.abs(off) < 0.5 ? 'head in line with the belt' : `head ${Math.abs(off).toFixed(0)}°${side(off)} of the belt`;
    const second = glued ? 'belt glued to the head'
      : light.state === 'held' ? 'flashlight in hand, beam on'
        : light.state === 'returning' || light.told > 0 ? `back on the hip in ${light.last.toFixed(2)} s`
          : pushing ? 'belt follows the head' : 'belt holds still';
    report(`${first}\n${second}`);
  }

  // ---------------------------------------------------------------- drawing
  function ellipse(c, centre, rx, rz, yaw) {
    const p = toScreen(centre);
    c.beginPath();
    c.ellipse(p.x, p.y, rx * scale, rz * scale, yaw * RAD, 0, Math.PI * 2);
  }

  function draw() {
    const c = context;
    const body = colors.dark ? colors.simRim : colors.simBody;
    const soft = colors.dark ? alpha(colors.simRim, 0.55) : colors.simRim;
    c.clearRect(0, 0, W, H);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const centre = toScreen({ x: 0, z: 0 });
    const up = -Math.PI / 2;

    // What the head can see.
    const sight = headYaw * RAD + up;
    c.beginPath();
    c.moveTo(centre.x, centre.y);
    c.arc(centre.x, centre.y, 0.56 * scale, sight - 50 * RAD, sight + 50 * RAD);
    c.closePath();
    c.fillStyle = alpha(colors.ember, colors.dark ? 0.09 : 0.07);
    c.fill();

    // The slack: while the head stays inside this wedge the belt does not move.
    if (!glued && deadZone > 0) {
      const mid = beltYaw * RAD + up;
      const reach = 0.44 * scale;
      c.beginPath();
      c.moveTo(centre.x, centre.y);
      c.arc(centre.x, centre.y, reach, mid - deadZone * RAD, mid + deadZone * RAD);
      c.closePath();
      c.fillStyle = alpha(colors.ink, 0.05);
      c.fill();
      for (const edge of [-1, 1]) {
        const a = mid + edge * deadZone * RAD;
        const hot = pushing === edge;
        c.beginPath();
        c.moveTo(centre.x, centre.y);
        c.lineTo(centre.x + Math.cos(a) * reach, centre.y + Math.sin(a) * reach);
        c.setLineDash(hot ? [] : [5, 6]);
        c.lineWidth = hot ? 2.5 : 1.25;
        c.strokeStyle = hot ? colors.simSignal : alpha(colors.ink, 0.45);
        c.stroke();
      }
      c.setLineDash([]);
    }

    // Shoulders and belt turn together: this is where the game thinks the body is.
    ellipse(c, { x: 0, z: 0 }, 0.235, 0.115, beltYaw);
    c.fillStyle = alpha(body, colors.dark ? 0.5 : 0.82);
    c.fill();
    ellipse(c, { x: 0, z: 0 }, 0.185, 0.128, beltYaw);
    c.lineWidth = Math.max(3, 0.032 * scale);
    c.strokeStyle = soft;
    c.stroke();
    const buckle = toScreen(turn({ x: 0, z: 0.128 }, beltYaw));
    c.save();
    c.translate(buckle.x, buckle.y);
    c.rotate(beltYaw * RAD);
    c.fillStyle = colors.plate;
    c.strokeStyle = soft;
    c.lineWidth = 1.5;
    const bw = 0.05 * scale, bh = 0.034 * scale;
    c.beginPath();
    c.rect(-bw / 2, -bh / 2, bw, bh);
    c.fill();
    c.stroke();
    c.restore();

    // The empty slot on the left hip.
    const slot = toScreen(slotOnFloor());
    c.beginPath();
    c.arc(slot.x, slot.y, 0.034 * scale, 0, Math.PI * 2);
    c.setLineDash([3, 4]);
    c.lineWidth = 1.25;
    c.strokeStyle = alpha(colors.ink, 0.6);
    c.stroke();
    c.setLineDash([]);

    // Head with its visor.
    const head = toScreen(turn({ x: 0, z: 0.03 }, headYaw));
    c.beginPath();
    c.arc(head.x, head.y, 0.092 * scale, 0, Math.PI * 2);
    c.fillStyle = body;
    c.fill();
    c.beginPath();
    c.arc(head.x, head.y, 0.1 * scale, sight - 62 * RAD, sight + 62 * RAD);
    c.lineWidth = Math.max(4, 0.045 * scale);
    c.lineCap = 'butt';
    c.strokeStyle = colors.dark ? colors.plate : colors.simRim;
    c.stroke();
    c.lineCap = 'round';

    // The flashlight: beam on in the hand, off on the hip, as the slot does in the project.
    const lamp = toScreen(light);
    const held = light.state === 'held';
    const aim = (held ? headYaw : beltYaw) * RAD + up;
    if (held) {
      c.beginPath();
      c.moveTo(lamp.x, lamp.y);
      c.arc(lamp.x, lamp.y, 0.5 * scale, aim - 16 * RAD, aim + 16 * RAD);
      c.closePath();
      c.fillStyle = `rgb(255 176 64 / ${colors.dark ? 0.28 : 0.45})`;
      c.fill();
    }
    c.save();
    c.translate(lamp.x, lamp.y);
    c.rotate(aim + Math.PI / 2);
    const lw = 0.042 * scale, lh = (held || light.state === 'returning' ? 0.13 : 0.062) * scale;
    c.beginPath();
    c.roundRect(-lw / 2, -lh / 2, lw, lh, lw * 0.3);
    c.fillStyle = colors.simSignal;
    c.fill();
    c.restore();

    // Labels.
    c.font = `${Math.max(11, Math.min(13, W / 62))}px "B612 Mono", ui-monospace, monospace`;
    c.fillStyle = colors.inkSoft;
    c.textBaseline = 'middle';
    const tag = (text, floor, yaw, distance) => {
      const p = toScreen(turn(floor, yaw));
      const a = yaw * RAD + up;
      c.textAlign = Math.cos(a) > 0.3 ? 'left' : Math.cos(a) < -0.3 ? 'right' : 'center';
      c.fillText(text, p.x + Math.cos(a) * distance, p.y + Math.sin(a) * distance);
    };
    tag('head', { x: 0, z: 0.5 }, headYaw, 0);
    if (!glued && deadZone > 0) {
      tag(W < 520 ? `${deadZone}° slack` : `${deadZone}° of slack each way`, { x: 0, z: 0.33 }, beltYaw, 0);
    }
  }

  // ---------------------------------------------------------------- input
  function look(event) {
    const p = toFloor(pointerIn(canvas, event));
    if (Math.hypot(p.x, p.z) > 0.06) headTarget = Math.atan2(p.x, p.z) / RAD;
    steering = true;
    idle = 0;
    return p;
  }

  canvas.addEventListener('pointermove', (event) => {
    const p = look(event);
    if (light.state === 'held' && demo <= 0) hand = p;
  });
  canvas.addEventListener('pointerdown', (event) => {
    const p = look(event);
    const reach = Math.max(0.1, 26 / scale);
    if (demo <= 0 && light.state !== 'held' && Math.hypot(p.x - light.x, p.z - light.z) < reach) {
      light.state = 'held';
      hand = p;
      if (event.pointerType !== 'touch') canvas.setPointerCapture(event.pointerId);
    }
  });
  for (const name of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(name, () => { if (demo <= 0) release(); });
  }

  const { context } = fitCanvas(canvas, (size) => {
    W = size.w; H = size.h;
    scale = Math.min(H / VIEW, W / 1.3);
    cx = W / 2;
    cy = H / 2;
  });

  const loop = createLoop(host, { step, draw });

  button(bar, 'Glue the belt to the head', (element) => {
    glued = !glued;
    element.setAttribute('aria-pressed', String(glued));
  }, { pressed: false });
  button(bar, 'Draw the flashlight and let go', () => {
    if (light.state === 'held') return;
    light.state = 'held';
    hand = turn({ x: -0.05, z: 0.42 }, headYaw);
    demo = 1.4;
    idle = 0;
  });
  slider(bar, 'Turn the head', { min: -180, max: 180, value: 0, step: 5 }, (value) => {
    headTarget = value;
    steering = true;
    idle = 0;
  });
  slider(bar, 'Slack', { min: 0, max: 90, value: DEAD_ZONE, step: 5 }, (value) => { deadZone = value; });
  const report = readout(bar);

  addEventListener('themechange', () => loop.redraw());
  loop.redraw();
}
