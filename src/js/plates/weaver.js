// A Hollow Weaver on its web. This is a browser re-implementation of the rules the game uses, not
// the game's code:
//   - silk only pulls (a slack strand does nothing) and is strung slightly too short, so it is taut;
//   - a disturbance spreads strand by strand and loses 28 % per hop (x0.72), as in the game;
//   - the spider feels only what reaches a strand one of its planted feet is on, above 0.02;
//   - it keeps at least four feet planted while it handles prey.

import {
  palette, alpha, fitCanvas, createLoop, button, pointerIn, clamp, lerp, minJerk, random, reducedMotion,
} from '../kit.js';

const HERO_GAP = 22;   // pixels kept free between the web's lower edge and the hero caption
const HOP_GAIN = 0.72;
const FEEL_FLOOR = 0.02;
const MIN_PLANTED = 4;
const WALK_PLANTED = 5;
const HOP_TIME = 0.024;
const LEG_ANGLE = [0.5, 1.1, 1.95, 2.62];
const LEG_REACH = [0.84, 0.72, 0.7, 0.86];
const HIPS = [[0.26, 0.13], [0.17, 0.17], [0.06, 0.17], [-0.03, 0.13]];
const LEG_NAMES = ['L1', 'L2', 'L3', 'L4', 'R1', 'R2', 'R3', 'R4'];
const STORE_KEY = 'weaver-v1';

export default function mount(host) {
  const hero = host.classList.contains('hero');
  const canvas = host.querySelector('canvas');
  const bar = host.querySelector('.sim-bar');
  const awayLine = host.querySelector('.hero-away');
  const colors = palette();
  const rnd = random(20261211);

  let S = 600;            // size of the web, in CSS pixels
  let W = 0, H = 0;
  let nodes = [], links = [], signals = [];
  let hubNode = 0, larder = [], ringCount = 0;
  let spider = null, preys = [];
  let xray = !hero;
  let nextPrey = 5;
  let pointer = null;
  let lastPluck = 0;
  let caught = 0;
  let time = 0;
  let loop = null;

  // ------------------------------------------------------------ web
  function addNode(x, y, fixed = false) {
    nodes.push({ x, y, px: x, py: y, hx: x, hy: y, fixed, w: fixed ? 0 : 1, fx: 0, fy: 0, links: [], glow: 0, free: false });
    return nodes.length - 1;
  }

  function addLink(a, b, kind, tight) {
    const A = nodes[a], B = nodes[b];
    const link = { a, b, kind, rest: Math.hypot(B.x - A.x, B.y - A.y) * tight, alive: true };
    links.push(link);
    A.links.push(link);
    B.links.push(link);
    return link;
  }

  function buildWeb() {
    nodes = []; links = []; signals = []; preys = []; larder = [];
    let hub, frame;
    if (hero) {
      // Strung in the top right corner: two walls, and two frame threads meeting at a free corner.
      frame = [
        { x: W - 1.02 * S, y: 0, fixed: true },
        { x: W, y: 0, fixed: true },
        { x: W, y: 0.98 * S, fixed: true },
        { x: W - 0.8 * S, y: 0.86 * S, fixed: false },
      ];
      hub = { x: W - 0.44 * S, y: 0.42 * S };
    } else {
      frame = [
        { x: 0, y: 0, fixed: true }, { x: W, y: 0, fixed: true },
        { x: W, y: H, fixed: true }, { x: 0, y: H, fixed: true },
      ];
      hub = { x: W * 0.5, y: H * 0.47 };
    }

    const corner = frame.map((p) => addNode(p.x, p.y, p.fixed));
    const edgeEnds = frame.map(() => []);
    const count = hero ? 16 : 18;
    const base = rnd() * Math.PI * 2;
    const r0 = 0.045 * S, r1 = 0.082 * S, rFree = 0.165 * S, dr = 0.047 * S;
    const center = addNode(hub.x, hub.y);
    hubNode = center;
    const radials = [];

    for (let i = 0; i < count; i++) {
      const angle = base + (i + (rnd() - 0.5) * 0.3) * (Math.PI * 2 / count);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      // Where this ray from the hub meets the frame.
      let best = null;
      for (let e = 0; e < frame.length; e++) {
        const p = frame[e], q = frame[(e + 1) % frame.length];
        const ex = q.x - p.x, ey = q.y - p.y;
        const det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-6) continue;
        const t = ((p.x - hub.x) * ey - (p.y - hub.y) * ex) / det;
        const s = ((p.x - hub.x) * dy - (p.y - hub.y) * dx) / det;
        if (t > 0 && s >= 0 && s <= 1 && (!best || t < best.t)) best = { t, s, e };
      }
      if (!best) continue;
      const p = frame[best.e], q = frame[(best.e + 1) % frame.length];
      const wall = p.fixed && q.fixed;
      const end = addNode(hub.x + dx * best.t, hub.y + dy * best.t, wall);
      if (!wall) edgeEnds[best.e].push({ s: best.s, node: end });

      const ring = [];
      const radii = [r0, r1];
      for (let r = rFree; r < best.t - dr * 0.6; r += dr) radii.push(r);
      let previous = center;
      radii.forEach((r, k) => {
        const jitter = k > 1 ? (rnd() - 0.5) * dr * 0.22 : 0;
        const n = addNode(hub.x + dx * (r + jitter), hub.y + dy * (r + jitter));
        addLink(previous, n, k < 2 ? 'hub' : 'radial', 0.96);
        ring.push(n);
        previous = n;
      });
      addLink(previous, end, 'radial', 0.96);
      radials.push({ ring, angle, dx, dy });
    }

    // Frame threads run through the ends of the radials that meet them.
    frame.forEach((p, e) => {
      const q = frame[(e + 1) % frame.length];
      if (p.fixed && q.fixed) return;
      const chain = [corner[e], ...edgeEnds[e].sort((a, b) => a.s - b.s).map((item) => item.node), corner[(e + 1) % frame.length]];
      for (let i = 0; i < chain.length - 1; i++) addLink(chain[i], chain[i + 1], 'frame', 0.975);
    });

    // Rings: two in the hub, then the sticky capture spiral.
    ringCount = Math.max(...radials.map((r) => r.ring.length));
    for (let k = 0; k < ringCount; k++) {
      for (let i = 0; i < radials.length; i++) {
        const a = radials[i].ring[k], b = radials[(i + 1) % radials.length].ring[k];
        if (a === undefined || b === undefined) continue;
        addLink(a, b, k < 2 ? 'hub' : 'ring', k < 2 ? 0.985 : 0.992);
      }
    }

    // Larder: three places above the hub where cocoons are hung.
    const up = radials
      .map((r, i) => ({ i, score: -r.dy - Math.abs(r.dx) * 0.35 }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .filter((_, n) => n % 2 === 0);
    larder = up.map(({ i }) => ({ node: radials[i].ring[Math.min(3, radials[i].ring.length - 1)], cocoon: null }));

    spider = makeSpider();
    for (let i = 0; i < 240; i++) physics(1 / 120);
    for (const n of nodes) { n.hx = n.x; n.hy = n.y; }
    placeFeet();
  }

  function physics(dt) {
    const gravity = 300 * (S / 600);
    const dt2 = dt * dt;
    for (const n of nodes) {
      if (n.fixed || (n.free && n.y > H + 200)) continue;
      const vx = (n.x - n.px) * 0.992, vy = (n.y - n.py) * 0.992;
      n.px = n.x; n.py = n.y;
      n.x += vx + n.fx * n.w * dt2;
      n.y += vy + (gravity + n.fy * n.w) * dt2;
      n.fx = 0; n.fy = 0;
      n.glow *= 0.93;
    }
    for (let pass = 0; pass < 5; pass++) {
      const forward = pass % 2 === 0;
      for (let i = 0; i < links.length; i++) {
        const link = links[forward ? i : links.length - 1 - i];
        if (!link.alive) continue;
        const A = nodes[link.a], B = nodes[link.b];
        const dx = B.x - A.x, dy = B.y - A.y;
        const d = Math.hypot(dx, dy);
        if (d <= link.rest) continue;            // slack silk does nothing
        const total = A.w + B.w;
        if (!total) continue;
        const pull = (link.kind === 'ring' ? 0.45 : 1) * (d - link.rest) / d / total;
        A.x += dx * pull * A.w; A.y += dy * pull * A.w;
        B.x -= dx * pull * B.w; B.y -= dy * pull * B.w;
      }
    }
  }

  // ------------------------------------------------------------ vibration
  function emit(origin, amp, kind, prey = null) {
    if (signals.length >= 8) signals.shift();
    const hop = new Int16Array(nodes.length).fill(-1);
    const queue = [origin];
    hop[origin] = 0;
    for (let q = 0; q < queue.length; q++) {
      const n = queue[q];
      for (const link of nodes[n].links) {
        if (!link.alive) continue;
        const m = link.a === n ? link.b : link.a;
        if (hop[m] < 0) { hop[m] = hop[n] + 1; queue.push(m); }
      }
    }
    signals.push({ origin, amp, kind, prey, hop, born: time, front: -1 });
  }

  function spread() {
    for (let s = signals.length - 1; s >= 0; s--) {
      const signal = signals[s];
      const front = (time - signal.born) / HOP_TIME;
      let alive = false;
      for (let n = 0; n < nodes.length; n++) {
        const hop = signal.hop[n];
        if (hop < 0) continue;
        if (hop > front) { alive = true; continue; }
        if (hop <= signal.front) continue;
        const strength = signal.amp * HOP_GAIN ** hop;
        if (strength > nodes[n].glow) nodes[n].glow = strength;
        // Only a planted foot on this strand can feel it.
        for (const leg of spider.legs) {
          if (leg.grip === n && !leg.swing && strength >= FEEL_FLOOR) feel(leg, strength, signal);
        }
      }
      signal.front = front;
      if (!alive) signals.splice(s, 1);
    }
  }

  // ------------------------------------------------------------ spider
  function makeSpider() {
    const hub = nodes[hubNode];
    const legs = [];
    for (let i = 0; i < 8; i++) {
      legs.push({ side: i < 4 ? -1 : 1, j: i % 4, grip: -1, x: hub.x, y: hub.y, swing: null, hold: false, felt: 0, feltAt: -9 });
    }
    return {
      x: hub.x, y: hub.y, vx: 0, vy: 0, heading: Math.PI / 2, wantHeading: Math.PI / 2,
      at: hubNode, path: [], state: 'rest', since: 0, target: null, repair: null, carried: null,
      legs, strongest: null, note: 'resting at the hub',
    };
  }

  const bodyLength = () => 0.092 * S;
  const legLength = () => 0.19 * S;

  function setState(state, note) {
    spider.state = state;
    spider.since = time;
    if (note) spider.note = note;
  }

  function hip(leg) {
    const b = bodyLength();
    const [f, s] = HIPS[leg.j];
    const c = Math.cos(spider.heading), d = Math.sin(spider.heading);
    return { x: spider.x + c * f * b - d * s * b * leg.side, y: spider.y + d * f * b + c * s * b * leg.side };
  }

  function ideal(leg) {
    const angle = spider.heading + leg.side * LEG_ANGLE[leg.j];
    const reach = LEG_REACH[leg.j] * legLength();
    return {
      x: spider.x + Math.cos(angle) * reach + spider.vx * 0.11,
      y: spider.y + Math.sin(angle) * reach + spider.vy * 0.11,
    };
  }

  function findGrip(leg) {
    const want = ideal(leg);
    const from = hip(leg);
    const L = legLength();
    let best = -1, bestScore = (0.5 * L) ** 2;
    for (let n = 0; n < nodes.length; n++) {
      const node = nodes[n];
      if (node.free || node.cocoon) continue;
      const dx = node.x - want.x, dy = node.y - want.y;
      const score = dx * dx + dy * dy;
      if (score >= bestScore) continue;
      const reach = Math.hypot(node.x - from.x, node.y - from.y);
      if (reach > 0.97 * L || reach < 0.2 * L) continue;
      if (spider.legs.some((other) => other !== leg && (other.grip === n || other.swing?.to === n))) continue;
      if (!node.links.some((link) => link.alive)) continue;
      best = n; bestScore = score;
    }
    return best;
  }

  function placeFeet() {
    for (const leg of spider.legs) {
      leg.grip = findGrip(leg);
      leg.swing = null;
      if (leg.grip >= 0) { leg.x = nodes[leg.grip].x; leg.y = nodes[leg.grip].y; }
    }
  }

  const planted = () => spider.legs.reduce((sum, leg) => sum + (leg.grip >= 0 && !leg.swing && !leg.hold ? 1 : 0), 0);

  function stepLegs(dt) {
    const L = legLength();
    const handling = spider.state === 'sting' || spider.state === 'wrap';
    const floor = handling ? MIN_PLANTED : WALK_PLANTED;
    const wants = [];
    for (const leg of spider.legs) {
      if (leg.hold) continue;
      if (leg.swing) {
        leg.swing.t += dt / leg.swing.time;
        const target = nodes[leg.swing.to];
        const e = minJerk(Math.min(1, leg.swing.t));
        leg.x = lerp(leg.swing.x, target.x, e);
        leg.y = lerp(leg.swing.y, target.y, e);
        if (leg.swing.t >= 1) { leg.grip = leg.swing.to; leg.swing = null; }
        continue;
      }
      if (leg.grip < 0) { wants.push({ leg, urgency: 3 }); continue; }
      const node = nodes[leg.grip];
      leg.x = node.x; leg.y = node.y;
      const want = ideal(leg), from = hip(leg);
      const off = Math.hypot(node.x - want.x, node.y - want.y) / (0.34 * L);
      const stretch = Math.hypot(node.x - from.x, node.y - from.y) / (0.95 * L);
      const loose = !node.links.some((link) => link.alive);
      const urgency = loose ? 4 : Math.max(off, stretch);
      if (urgency > 1) wants.push({ leg, urgency });
    }
    wants.sort((a, b) => b.urgency - a.urgency);
    let down = planted();
    for (const { leg, urgency } of wants) {
      const wasDown = leg.grip >= 0;
      if (wasDown && down - 1 < floor) continue;
      // A leg may lift only while its neighbours on the same side, and the leg opposite, are down.
      const index = spider.legs.indexOf(leg);
      const neighbours = [index - 1, index + 1].filter((i) => i >= 0 && i < 8 && spider.legs[i].side === leg.side);
      neighbours.push((index + 4) % 8);
      if (wasDown && urgency < 2.2 && neighbours.some((i) => spider.legs[i].swing)) continue;
      const to = findGrip(leg);
      if (to < 0 || to === leg.grip) continue;
      const distance = Math.hypot(nodes[to].x - leg.x, nodes[to].y - leg.y);
      leg.swing = { to, x: leg.x, y: leg.y, t: 0, time: clamp(distance / (L * 7), 0.1, 0.22) };
      leg.grip = -1;
      if (wasDown) down -= 1;
    }
  }

  function feel(leg, strength, signal) {
    leg.felt = strength;
    leg.feltAt = time;
    if (!spider.strongest || spider.strongest.signal !== signal || strength > spider.strongest.strength) {
      spider.strongest = { leg, strength, signal, at: time };
    }
    const calm = spider.state === 'rest' || spider.state === 'alert' || spider.state === 'return' || spider.state === 'look';
    if (!calm) return;
    if (signal.prey && signal.prey.state === 'stuck') {
      spider.target = signal.prey;
      routeTo(signal.prey.node);
      setState('hunt', 'felt prey, following the shaking');
    } else if (signal.kind === 'pluck' && spider.state === 'rest') {
      const node = nodes[leg.grip];
      spider.wantHeading = Math.atan2(node.y - spider.y, node.x - spider.x);
      spider.look = signal.origin;
      setState('alert', 'felt a pluck, turning toward it');
    }
  }

  // Shortest way along living strands, by length.
  function route(from, to) {
    const dist = new Float32Array(nodes.length).fill(Infinity);
    const prev = new Int16Array(nodes.length).fill(-1);
    const done = new Uint8Array(nodes.length);
    dist[from] = 0;
    for (;;) {
      let n = -1, best = Infinity;
      for (let i = 0; i < nodes.length; i++) if (!done[i] && dist[i] < best) { best = dist[i]; n = i; }
      if (n < 0 || n === to) break;
      done[n] = 1;
      for (const link of nodes[n].links) {
        if (!link.alive || link.kind === 'thread') continue;
        const m = link.a === n ? link.b : link.a;
        const d = best + link.rest;
        if (d < dist[m]) { dist[m] = d; prev[m] = n; }
      }
    }
    if (dist[to] === Infinity) return [];
    const path = [];
    for (let n = to; n !== from && n >= 0; n = prev[n]) path.unshift(n);
    return path;
  }

  function routeTo(node) { spider.path = route(spider.at, node); }

  function walk(dt, speed, stopShort = 0) {
    if (!spider.path.length) return true;
    const next = nodes[spider.path[0]];
    const last = spider.path.length === 1;
    const dx = next.x - spider.x, dy = next.y - spider.y;
    const d = Math.hypot(dx, dy);
    if (last && d <= stopShort) { spider.path = []; return true; }
    // Slow down rather than outrun the legs.
    const stretched = spider.legs.some((leg) => leg.grip >= 0 && !leg.swing
      && Math.hypot(leg.x - hip(leg).x, leg.y - hip(leg).y) > legLength());
    const move = Math.min(d, speed * (stretched ? 0.25 : 1) * dt);
    if (d > 0.001) {
      spider.x += dx / d * move; spider.y += dy / d * move;
      spider.vx = dx / d * speed; spider.vy = dy / d * speed;
      spider.wantHeading = Math.atan2(dy, dx);
    }
    if (d - move < 2) { spider.at = spider.path.shift(); return spider.path.length === 0; }
    return false;
  }

  function think(dt) {
    const sp = spider;
    const since = time - sp.since;
    const fast = 0.62 * S, slow = 0.34 * S;
    sp.vx *= 0.8; sp.vy *= 0.8;
    for (const leg of sp.legs) leg.hold = false;

    switch (sp.state) {
      case 'rest': {
        sp.wantHeading = Math.PI / 2;
        const broken = links.find((link) => !link.alive && link.kind === 'ring');
        const full = larder.filter((slot) => slot.cocoon);
        if (broken && since > 2.5) {
          sp.repair = broken;
          routeTo(broken.a);
          setState('mend', 'going to mend a broken strand');
        } else if (full.length && since > 26) {
          sp.meal = full[0];
          routeTo(sp.meal.node);
          setState('dine', 'going to feed');
        }
        break;
      }
      case 'alert':
        if (since > 0.7) {
          routeTo(sp.look);
          sp.path = sp.path.slice(0, Math.max(1, Math.ceil(sp.path.length * 0.45)));
          setState('look', 'checking the pluck');
        }
        break;
      case 'look':
        if (walk(dt, slow) || since > 4) {
          if (since > 0.5 && !sp.path.length) { routeTo(hubNode); setState('return', 'nothing there, going back'); }
        }
        break;
      case 'hunt': {
        const prey = sp.target;
        if (!prey || prey.state !== 'stuck') { routeTo(hubNode); setState('return', 'lost it, going back'); break; }
        if (!sp.path.length) routeTo(prey.node);
        const node = nodes[prey.node];
        const near = Math.hypot(node.x - sp.x, node.y - sp.y) < bodyLength() * 1.15;
        if (near || walk(dt, fast, bodyLength())) {
          sp.path = [];
          prey.state = 'held';
          setState('sting', 'stinging');
        }
        break;
      }
      case 'sting':
      case 'wrap': {
        const prey = sp.target;
        const node = nodes[prey.node];
        sp.wantHeading = Math.atan2(node.y - sp.y, node.x - sp.x);
        // Front legs leave the web to handle the prey, but only while four others stay planted.
        let spare = planted() - MIN_PLANTED;
        for (const index of [0, 4]) {
          const leg = sp.legs[index];
          const cost = leg.grip >= 0 ? 1 : 0;
          if (leg.swing || spare - cost < 0) continue;
          spare -= cost;
          leg.hold = true; leg.grip = -1;
          const wobble = sp.state === 'wrap' ? Math.sin(time * 16 + index) * bodyLength() * 0.22 : 0;
          leg.x = lerp(leg.x, node.x + wobble * leg.side * -1, 0.3);
          leg.y = lerp(leg.y, node.y + wobble, 0.3);
        }
        if (sp.state === 'sting' && since > 0.7) { prey.venom = time; setState('wrap', 'wrapping'); }
        if (sp.state === 'wrap') {
          prey.wrap = clamp(since / 3.2, 0, 1);
          if (prey.wrap >= 1) {
            prey.state = 'carried';
            nodes[prey.node].w = 1;
            sp.carried = prey;
            caught += 1;
            const slot = larder.find((s) => !s.cocoon) || larder[0];
            if (slot.cocoon) drop(slot);
            sp.slot = slot;
            routeTo(slot.node);
            setState('carry', 'carrying the cocoon to the larder');
          }
        }
        break;
      }
      case 'carry':
        if (walk(dt, slow, bodyLength() * 0.5)) {
          hang(sp.slot, sp.carried);
          sp.carried = null; sp.target = null;
          routeTo(hubNode);
          setState('return', 'stored, going back to the hub');
        }
        break;
      case 'mend': {
        const link = sp.repair;
        if (walk(dt, slow)) {
          if (!sp.spinning) {
            sp.spinning = true;
            link.alive = true;                    // slack until the spider reaches the far end
            link.spinning = true;
            link.rest = 1e6;
            sp.path = [link.b];
            sp.note = 'spinning a new strand';
          } else {
            const A = nodes[link.a], B = nodes[link.b];
            link.rest = Math.hypot(B.x - A.x, B.y - A.y) * 0.99;
            link.spinning = false;
            sp.spinning = false; sp.repair = null;
            routeTo(hubNode);
            setState('return', 'mended, going back');
          }
        }
        break;
      }
      case 'dine':
        if (walk(dt, slow, bodyLength() * 0.6)) setState('feed', 'feeding');
        break;
      case 'feed':
        if (since > 4.5) { drop(sp.meal); routeTo(hubNode); setState('return', 'fed, going back'); }
        break;
      case 'return':
        if (walk(dt, slow)) setState('rest', 'resting at the hub');
        break;
    }

    // Turn toward where it wants to face.
    let turn = sp.wantHeading - sp.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    sp.heading += clamp(turn, -7 * dt, 7 * dt);

    stepLegs(dt);

    // The spider hangs from its planted feet: each one pulls down on the strand it holds.
    const feet = sp.legs.filter((leg) => leg.grip >= 0 && !leg.swing);
    const weight = 5200 * (S / 600) / Math.max(1, feet.length);
    for (const leg of feet) nodes[leg.grip].fy += weight;
    // Standing still, the body rides on the strand it stands on, so a shaking web shakes the spider.
    const busy = sp.state === 'sting' || sp.state === 'wrap' || sp.state === 'feed';
    if (!sp.path.length && !busy) {
      const anchor = nodes[sp.at];
      sp.x = lerp(sp.x, anchor.x, 0.12);
      sp.y = lerp(sp.y, anchor.y, 0.12);
    }
  }

  // ------------------------------------------------------------ prey and cocoons
  function launchPrey() {
    const sticky = links.filter((link) => link.alive && link.kind === 'ring');
    if (!sticky.length || preys.some((p) => p.state === 'fly' || p.state === 'stuck' || p.state === 'held')) return;
    const link = sticky[Math.floor(rnd() * sticky.length)];
    const A = nodes[link.a], B = nodes[link.b];
    const tx = (A.x + B.x) / 2, ty = (A.y + B.y) / 2;
    const fromLeft = hero || rnd() < 0.5;
    const x = fromLeft ? -20 : W + 20;
    const y = clamp(ty + (rnd() - 0.5) * S * 0.5, S * 0.1, H - 10);
    const d = Math.hypot(tx - x, ty - y);
    const speed = 0.62 * S;
    preys.push({ x, y, vx: (tx - x) / d * speed, vy: (ty - y) / d * speed, link, state: 'fly', node: -1, born: time, wrap: 0, flap: 0, nextKick: 0 });
  }

  function stepPrey(dt) {
    for (let i = preys.length - 1; i >= 0; i--) {
      const prey = preys[i];
      prey.flap += dt * (prey.state === 'fly' ? 34 : 22);
      if (prey.state === 'fly') {
        prey.x += prey.vx * dt;
        prey.y += prey.vy * dt + Math.sin(time * 9 + prey.born) * 0.5;
        // It sticks to the first capture strand it touches.
        let hit = null;
        if (!prey.loose) {
          for (const link of links) {
            if (!link.alive || link.kind !== 'ring') continue;
            const P = nodes[link.a], Q = nodes[link.b];
            const ex = Q.x - P.x, ey = Q.y - P.y;
            const t = clamp(((prey.x - P.x) * ex + (prey.y - P.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
            if (Math.hypot(P.x + ex * t - prey.x, P.y + ey * t - prey.y) < 0.012 * S) { hit = link; break; }
          }
        }
        if (hit) {
          const A = nodes[hit.a], B = nodes[hit.b];
          prey.link = hit;
          prey.node = Math.hypot(A.x - prey.x, A.y - prey.y) < Math.hypot(B.x - prey.x, B.y - prey.y) ? hit.a : hit.b;
          prey.state = 'stuck';
          prey.stuckAt = time;
          const node = nodes[prey.node];
          node.w = 0.4;
          node.x += prey.vx * 0.05; node.y += prey.vy * 0.05;
          emit(prey.node, 1, 'impact', prey);
          // A hard landing sometimes tears the strand next to it.
          const neighbour = node.links.find((l) => l.kind === 'ring' && l !== prey.link && l.alive);
          if (neighbour && rnd() < 0.3) neighbour.alive = false;
        } else if (prey.x < -60 || prey.x > W + 60 || prey.y > H + 60 || prey.y < -60) {
          preys.splice(i, 1);
        }
      } else if (prey.state === 'stuck' || prey.state === 'held') {
        const node = nodes[prey.node];
        prey.x = node.x; prey.y = node.y;
        const weak = prey.venom ? clamp(1 - (time - prey.venom) / 2.2, 0, 1) : 1;
        if (time > prey.nextKick && weak > 0.05 && prey.wrap < 0.5) {
          prey.nextKick = time + 0.35 + rnd() * 0.55;
          const kick = (0.5 + rnd() * 0.5) * weak;
          const angle = rnd() * Math.PI * 2;
          node.x += Math.cos(angle) * kick * 0.012 * S;
          node.y += Math.sin(angle) * kick * 0.012 * S;
          emit(prey.node, 0.9 * kick, 'struggle', prey);
        }
        // Left alone for too long, it tears itself free.
        if (prey.state === 'stuck' && time - prey.stuckAt > 16) {
          prey.link.alive = false;
          node.w = 1;
          prey.state = 'fly';
          prey.loose = true;
          prey.vx = -0.3 * S; prey.vy = 0.3 * S;
        }
      } else if (prey.state === 'carried') {
        const b = bodyLength();
        prey.x = lerp(prey.x, spider.x - Math.cos(spider.heading) * b * 0.8, 0.25);
        prey.y = lerp(prey.y, spider.y - Math.sin(spider.heading) * b * 0.8, 0.25);
      }
    }
  }

  function hang(slot, prey) {
    const anchor = nodes[slot.node];
    const n = addNode(anchor.x, anchor.y + 0.05 * S);
    nodes[n].cocoon = true;
    nodes[n].w = 0.5;
    const link = addLink(slot.node, n, 'thread', 1);
    slot.cocoon = { node: n, link };
    if (prey) preys.splice(preys.indexOf(prey), 1);
  }

  function drop(slot) {
    if (!slot?.cocoon) return;
    slot.cocoon.link.alive = false;
    nodes[slot.cocoon.node].free = true;
    slot.cocoon = null;
  }

  // ------------------------------------------------------------ input
  function pluckAt(x, y, dx, dy, strength) {
    let best = null, bestD = 14;
    for (const link of links) {
      if (!link.alive || link.kind === 'thread') continue;
      const A = nodes[link.a], B = nodes[link.b];
      const ex = B.x - A.x, ey = B.y - A.y;
      const t = clamp(((x - A.x) * ex + (y - A.y) * ey) / (ex * ex + ey * ey || 1), 0, 1);
      const d = Math.hypot(A.x + ex * t - x, A.y + ey * t - y);
      if (d < bestD) { bestD = d; best = { link, t }; }
    }
    if (!best) return false;
    const A = nodes[best.link.a], B = nodes[best.link.b];
    const push = clamp(strength, 0.15, 1) * 0.02 * S;
    const length = Math.hypot(dx, dy) || 1;
    for (const [node, share] of [[A, 1 - best.t], [B, best.t]]) {
      if (node.fixed) continue;
      node.x += dx / length * push * share;
      node.y += dy / length * push * share;
    }
    if (time - lastPluck > 0.12) {
      lastPluck = time;
      emit(best.t < 0.5 ? best.link.a : best.link.b, clamp(strength, 0.15, 1), 'pluck');
    }
    return true;
  }

  const listenOn = hero ? host : canvas;
  listenOn.addEventListener('pointermove', (event) => {
    const p = pointerIn(canvas, event);
    if (pointer && event.pointerType !== 'touch') {
      const dx = p.x - pointer.x, dy = p.y - pointer.y;
      const speed = Math.hypot(dx, dy);
      if (speed > 1.5) pluckAt(p.x, p.y, dx, dy, speed / 26);
    }
    pointer = p;
  }, { passive: true });
  listenOn.addEventListener('pointerleave', () => { pointer = null; });
  canvas.addEventListener('pointerdown', (event) => {
    const p = pointerIn(canvas, event);
    pluckAt(p.x, p.y, 0, 1, 0.8);
  });

  // ------------------------------------------------------------ drawing
  function strokeLinks(context, test, color, width) {
    context.beginPath();
    for (const link of links) {
      if (!link.alive || link.spinning || !test(link)) continue;
      const A = nodes[link.a], B = nodes[link.b];
      context.moveTo(A.x, A.y);
      context.lineTo(B.x, B.y);
    }
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  }

  function knee(leg) {
    const L = legLength();
    const a = 0.5 * L, c = 0.58 * L;
    const from = hip(leg);
    let dx = leg.x - from.x, dy = leg.y - from.y;
    let d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    d = clamp(d, Math.abs(a - c) + 1, a + c - 0.5);
    const along = (a * a - c * c + d * d) / (2 * d);
    const high = Math.sqrt(Math.max(0, a * a - along * along));
    const fx = Math.cos(spider.heading), fy = Math.sin(spider.heading);
    let best = null;
    for (const sign of [-1, 1]) {
      const x = from.x + dx * along - dy * high * sign, y = from.y + dy * along + dx * high * sign;
      const rx = x - spider.x, ry = y - spider.y;
      const forward = rx * fx + ry * fy, side = Math.abs(-rx * fy + ry * fx);
      const score = side + 0.5 * forward * (leg.j < 2 ? 1 : -1);
      if (!best || score > best.score) best = { x, y, score };
    }
    return { from, knee: best };
  }

  function drawSpider(context) {
    const b = bodyLength();
    const sp = spider;
    const body = colors.simBody, rim = colors.simRim;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    const legs = sp.legs.map((leg) => ({ leg, ...knee(leg) }));
    for (const pass of [0, 1]) {
      const extra = pass === 0 ? 1.6 : 0;
      context.strokeStyle = pass === 0 ? rim : body;
      for (const { leg, from, knee: k } of legs) {
        context.lineWidth = b * 0.085 + extra;
        context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(k.x, k.y); context.stroke();
        context.lineWidth = b * 0.055 + extra;
        context.beginPath(); context.moveTo(k.x, k.y); context.lineTo(leg.x, leg.y); context.stroke();
      }
    }
    context.save();
    context.translate(sp.x, sp.y);
    context.rotate(sp.heading);
    for (const pass of [0, 1]) {
      context.fillStyle = pass === 0 ? rim : body;
      const grow = pass === 0 ? 1 : 0;
      context.beginPath();
      context.ellipse(-0.3 * b, 0, 0.37 * b + grow, 0.275 * b + grow, 0, 0, Math.PI * 2);
      context.moveTo(0.17 * b + 0.245 * b + grow, 0);
      context.ellipse(0.17 * b, 0, 0.245 * b + grow, 0.19 * b + grow, 0, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = colors.simEye;
    for (const side of [-1, 1]) {
      context.beginPath();
      context.arc(0.33 * b, side * 0.075 * b, Math.max(1.1, 0.032 * b), 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  function drawPrey(context, prey) {
    const r = 0.016 * S;
    context.save();
    context.translate(prey.x, prey.y);
    if (prey.wrap < 1) {
      const still = prey.venom ? clamp(1 - (time - prey.venom) / 2.2, 0, 1) : 1;
      const open = 0.35 + Math.abs(Math.sin(prey.flap)) * 0.65 * still;
      context.fillStyle = alpha(colors.ink, 0.72);
      for (const side of [-1, 1]) {
        context.beginPath();
        context.moveTo(0, 0);
        context.lineTo(side * r * 1.9 * open, -r * 1.5);
        context.lineTo(side * r * 1.5 * open, r * 0.9);
        context.closePath();
        context.fill();
      }
      context.beginPath();
      context.ellipse(0, 0, r * 0.4, r * 1.1, 0, 0, Math.PI * 2);
      context.fill();
    }
    if (prey.wrap > 0) cocoonShape(context, r * 1.25, prey.wrap);
    context.restore();
  }

  function cocoonShape(context, r, amount) {
    context.globalAlpha = clamp(amount * 1.3, 0, 1);
    context.fillStyle = colors.simCocoon;
    context.strokeStyle = alpha(colors.ink, 0.45);
    context.lineWidth = 1;
    context.beginPath();
    context.ellipse(0, 0, r * 0.62, r * 1.25, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.beginPath();
    for (const y of [-0.5, 0, 0.5]) { context.moveTo(-r * 0.55, y * r); context.lineTo(r * 0.55, y * r + r * 0.2); }
    context.strokeStyle = alpha(colors.ink, 0.22);
    context.stroke();
    context.globalAlpha = 1;
  }

  function draw() {
    const { context } = stage;
    context.clearRect(0, 0, W, H);
    const strand = colors.simStrand;
    strokeLinks(context, (l) => l.kind === 'ring', alpha(strand, colors.dark ? 0.5 : 0.42), 0.8);
    strokeLinks(context, (l) => l.kind === 'radial' || l.kind === 'hub', alpha(strand, colors.dark ? 0.8 : 0.7), 1);
    strokeLinks(context, (l) => l.kind === 'frame' || l.kind === 'thread', alpha(strand, 0.85), 1.25);

    // A travelling disturbance lights the strands it passes.
    context.lineWidth = 2;
    for (const link of links) {
      if (!link.alive) continue;
      const glow = Math.min(nodes[link.a].glow, nodes[link.b].glow);
      if (glow < 0.015) continue;
      const A = nodes[link.a], B = nodes[link.b];
      context.strokeStyle = alpha(colors.simSignal, clamp(glow * (xray ? 2.4 : 1.2), 0, 0.95));
      context.beginPath(); context.moveTo(A.x, A.y); context.lineTo(B.x, B.y); context.stroke();
    }

    if (spider.spinning && spider.repair) {
      const A = nodes[spider.repair.a];
      context.strokeStyle = alpha(strand, 0.85);
      context.lineWidth = 1;
      context.beginPath(); context.moveTo(A.x, A.y); context.lineTo(spider.x, spider.y); context.stroke();
    }

    for (const slot of larder) {
      if (!slot.cocoon) continue;
      const node = nodes[slot.cocoon.node];
      context.save(); context.translate(node.x, node.y); cocoonShape(context, 0.02 * S, 1); context.restore();
    }
    for (const node of nodes) {
      if (!node.free || node.y > H + 40) continue;
      context.save(); context.translate(node.x, node.y); cocoonShape(context, 0.02 * S, 1); context.restore();
    }
    for (const prey of preys) drawPrey(context, prey);
    drawSpider(context);
    if (xray) drawSenses(context);
  }

  function drawSenses(context) {
    const sp = spider;
    context.font = '10px "B612 Mono", ui-monospace, monospace';
    context.textBaseline = 'middle';
    const signal = colors.simSignal;
    for (const leg of sp.legs) {
      const fresh = clamp(1 - (time - leg.feltAt) / 0.9, 0, 1);
      const down = leg.grip >= 0 && !leg.swing;
      context.beginPath();
      context.arc(leg.x, leg.y, 3.2, 0, Math.PI * 2);
      context.fillStyle = down ? colors.ink : 'transparent';
      context.strokeStyle = colors.ink;
      context.lineWidth = 1.2;
      context.fill(); context.stroke();
      if (fresh > 0 && down) {
        context.beginPath();
        context.arc(leg.x, leg.y, 5 + leg.felt * 26, 0, Math.PI * 2);
        context.strokeStyle = alpha(signal, fresh);
        context.lineWidth = 1.5;
        context.stroke();
        context.fillStyle = alpha(signal, fresh);
        context.fillText(leg.felt.toFixed(2), leg.x + 9, leg.y - 9);
      }
    }
    if (sp.path.length) {
      context.setLineDash([3, 4]);
      context.strokeStyle = alpha(signal, 0.9);
      context.lineWidth = 1.4;
      context.beginPath();
      context.moveTo(sp.x, sp.y);
      for (const n of sp.path) context.lineTo(nodes[n].x, nodes[n].y);
      context.stroke();
      context.setLineDash([]);
    }
    const lines = [
      `${planted()} of 8 feet planted`,
      sp.note,
    ];
    const strongest = sp.strongest && time - sp.strongest.at < 1.5 ? sp.strongest : null;
    if (strongest) lines.push(`strongest: ${LEG_NAMES[sp.legs.indexOf(strongest.leg)]} felt ${strongest.strength.toFixed(2)}`);
    context.fillStyle = colors.ink;
    const x = hero ? W - 0.98 * S : 12;
    const y = hero ? Math.min(H - 40, 0.92 * S) : H - 14 * lines.length - 4;
    lines.forEach((line, i) => context.fillText(line, Math.max(8, x), y + i * 14));
  }

  // ------------------------------------------------------------ run
  function step(dt) {
    time += dt;
    think(dt);
    stepPrey(dt);
    physics(dt);
    spread();
    if (time > nextPrey) {
      nextPrey = time + 24 + rnd() * 22;
      launchPrey();
    }
  }

  // In the hero the canvas is only as large as the web, pinned to the top right corner.
  function sizeHero() {
    const box = host.getBoundingClientRect();
    const narrow = box.width < 864;
    let size;
    if (narrow) {
      size = Math.min(box.width * 0.86, innerHeight * 0.47);
    } else {
      // Beside the text, the caption hangs under the web's lower edge, which runs from the canvas's
      // top left corner to its bottom right one. The web is as large as it can be while that edge
      // stays clear of the caption's top right corner.
      const plate = host.querySelector('.hero-plate')?.getBoundingClientRect();
      const room = plate
        ? ((plate.top - box.top - HERO_GAP) * 1.1 / 1.04 + (box.right - plate.right)) / 1.1
        : box.height - 250;
      size = clamp(Math.min(box.width * 0.47, room), 280, 720);
    }
    canvas.style.width = `${Math.round(size * 1.1)}px`;
    canvas.style.height = `${Math.round(size * 1.04)}px`;
  }
  if (hero) {
    const watch = new ResizeObserver(sizeHero);
    watch.observe(host);
    const plate = host.querySelector('.hero-plate');
    if (plate) watch.observe(plate);
    sizeHero();
  }

  const stage = fitCanvas(canvas, (size) => {
    W = size.w; H = size.h;
    S = hero ? W / 1.1 : Math.min(H * 1.06, W * 0.62);
    buildWeb();
    restoreLarder();
    loop?.redraw();
  });

  loop = createLoop(canvas, { step, draw });

  // ------------------------------------------------------------ while you were away
  // The same idea as the game's far simulation: nothing is simulated while the page is closed.
  // On return, what happened is estimated from rates.
  function restoreLarder() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { /* no storage */ }
    if (!saved || !hero) return;
    const hours = Math.min((Date.now() - saved.at) / 3.6e6, 72);
    let stored = saved.stored || 0;
    if (hours > 0.15) {
      const caughtAway = Math.round(hours * 1.2);
      const eaten = Math.min(stored + caughtAway, Math.round(hours * 1.1));
      stored = clamp(stored + caughtAway - eaten, 0, 3);
      caught = (saved.caught || 0) + caughtAway;
      if (awayLine && caughtAway > 0) {
        const span = hours >= 1.5 ? `${Math.round(hours)} hours` : `${Math.round(hours * 60)} minutes`;
        awayLine.textContent = `While you were away for ${span}, it caught about ${caughtAway} and ate ${eaten}. That is an estimate from rates, not a recording.`;
      }
    } else {
      caught = saved.caught || 0;
    }
    larder.slice(0, stored).forEach((slot) => hang(slot, null));
  }

  function remember() {
    if (!hero) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ at: Date.now(), caught, stored: larder.filter((s) => s.cocoon).length }));
    } catch { /* storage unavailable */ }
  }
  addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); });

  // ------------------------------------------------------------ controls
  if (bar) {
    const still = reducedMotion.matches;
    const pause = button(bar, still ? 'Start' : 'Pause', (element) => {
      loop.setPaused(!loop.paused);
      element.textContent = loop.paused ? 'Resume' : 'Pause';
    });
    button(bar, 'Drop prey', () => {
      nextPrey = time + 30;
      launchPrey();
      if (loop.paused) { loop.setPaused(false); pause.textContent = 'Pause'; }
    });
    button(bar, 'Show what it feels', (element) => {
      xray = !xray;
      element.setAttribute('aria-pressed', String(xray));
      loop.redraw();
    }, { pressed: xray });
    if (still) loop.setPaused(true);
  }
  addEventListener('themechange', () => loop.redraw());
  loop.redraw();
}
