// Plate: the cave-in rule. Dig, and every roof you leave is measured the way Hollowkin measures it:
// span length against what the soil above can bridge. Written for this page on a coarse grid; the
// formulas and thresholds are the game's.
import { palette, alpha, fitCanvas, createLoop, button, readout, pointerIn, clamp, lerp } from '../kit.js';

const CELL = 0.25;        // metres per cell, as in the game
const SKY = 5;            // rows of open air above the ground
const SOIL_SPAN = 1.2;    // soil: a roof 1 m thick may span 4 x 1.2 = 4.8 m
const WET = 0.45;         // soaked soil keeps 45 % of its strength
const PIECE = 12;         // at most 3 m comes down at a time
const AIR = 0, SOIL = 1, OPEN = 2, RUBBLE = 3, POST = 4;
const WARN = '#ffb040';   // the game's firelight, readable on dark soil in both themes

// Seconds between a span going critical and falling: long when it is just past its limit.
const warningDelay = (ratio) => (
  ratio < 1.3 ? lerp(12, 8, (ratio - 1) / 0.3)
    : ratio < 2 ? lerp(8, 4, (ratio - 1.3) / 0.7)
      : ratio < 3 ? lerp(4, 1.75, ratio - 2)
        : 1.75
);

export default function mount(host) {
  const canvas = host.querySelector('canvas');
  const bar = host.querySelector('.sim-bar');
  const colors = palette();

  let W = 0, H = 0, px = 16, cols = 0, rows = 0;
  let grid = new Uint8Array(0);
  let tool = 'dig';
  let wet = false;
  let groups = [];
  let dirty = true;
  let tick = 0;
  let fell = 0, cleared = 0;
  let note = '';
  let last = null;
  let cursor = null;   // the cell under the keyboard cursor, while the picture is driven by keys
  const timers = new Map();

  const at = (x, y) => (x < 0 || x >= cols || y >= rows ? SOIL : y < 0 ? AIR : grid[y * cols + x]);
  const set = (x, y, value) => { grid[y * cols + x] = value; };
  const key = (cell) => cell.y * cols + cell.x;

  function reset() {
    grid = new Uint8Array(cols * rows);
    for (let y = SKY; y < rows; y += 1) for (let x = 0; x < cols; x += 1) set(x, y, SOIL);
    // A first room: 3 m wide and 1.25 m high under 1 m of soil, with a shaft down to it.
    const width = 12, left = Math.floor((cols - width) / 2) + 1, top = SKY + 4;
    for (let y = top; y < top + 5; y += 1) for (let x = left; x < left + width; x += 1) set(x, y, OPEN);
    for (let y = SKY; y < top + 5; y += 1) for (let x = left - 3; x < left - 1; x += 1) set(x, y, OPEN);
    for (let y = top + 2; y < top + 5; y += 1) set(left - 1, y, OPEN);
    timers.clear();
    fell = 0; cleared = 0; note = '';
    dirty = true;
  }

  // ---------------------------------------------------------------- the rule
  const isUnderside = (x, y) => x >= 0 && x < cols && y >= SKY && y < rows - 1 && at(x, y) === SOIL && at(x, y + 1) === OPEN;

  function measure(cells) {
    cells.sort((a, b) => a.x - b.x || a.y - b.y);
    const columns = [...new Set(cells.map((cell) => cell.x))];
    const length = columns.length * CELL;
    const middle = (columns[0] + columns[columns.length - 1]) / 2;
    let weakest = cells[0];
    let thin = Infinity;
    for (const cell of cells) {
      let t = 0;
      while (at(cell.x, cell.y - t) === SOIL) t += 1;
      cell.t = t;
      if (t < thin || (t === thin && Math.abs(cell.x - middle) < Math.abs(weakest.x - middle))) { thin = t; weakest = cell; }
    }
    const thickness = clamp(thin * CELL, 0.25, 3);
    const units = thickness <= 1 ? 4 * thickness : 4 + 1.8 * (thickness - 1);
    const crown = Math.min(...cells.map((cell) => cell.y));
    const rise = Math.max(0, (cells[0].y + cells[cells.length - 1].y) / 2 - crown) * CELL;
    const arch = 1 + clamp(rise / Math.max(0.1, 0.3 * length), 0, 1) * clamp(thickness - 0.5, 0, 1) * 1.5;
    const allowed = Math.max(0.01, SOIL_SPAN * (wet ? WET : 1) * units) * arch;
    return { cells, columns, length, allowed, ratio: length / allowed, weakest, left: null };
  }

  // Roof cells with dug space under them, grouped into spans. A post splits a span.
  function evaluate() {
    const seen = new Set();
    groups = [];
    for (let x0 = 0; x0 < cols; x0 += 1) {
      for (let y0 = SKY; y0 < rows - 1; y0 += 1) {
        if (!isUnderside(x0, y0) || seen.has(y0 * cols + x0)) continue;
        const cells = [];
        const stack = [[x0, y0]];
        seen.add(y0 * cols + x0);
        while (stack.length) {
          const [x, y] = stack.pop();
          cells.push({ x, y, t: 0 });
          for (const nx of [x - 1, x + 1]) {
            for (const ny of [y - 1, y, y + 1]) {
              if (!isUnderside(nx, ny) || seen.has(ny * cols + nx)) continue;
              seen.add(ny * cols + nx);
              stack.push([nx, ny]);
            }
          }
        }
        groups.push(measure(cells));
      }
    }
    for (const id of [...timers.keys()]) if (!seen.has(id)) timers.delete(id);
  }

  // Failure is local: one piece around the weakest column. A thin roof falls through, a thick one
  // breaks out an arch.
  function collapse(group) {
    const width = Math.min(group.columns.length, PIECE);
    const start = clamp(group.columns.indexOf(group.weakest.x) - Math.floor(width / 2), 0, group.columns.length - width);
    const piece = group.columns.slice(start, start + width);
    const high = clamp(Math.round(width / 2), 2, 5);
    piece.forEach((x, i) => {
      const u = (i + 0.5) / width;
      for (const cell of group.cells) {
        if (cell.x !== x) continue;
        const n = cell.t <= 5 ? cell.t : Math.max(1, Math.round(high * (1 - (2 * u - 1) ** 2)));
        for (let k = 0; k < n; k += 1) {
          if (at(x, cell.y - k) !== SOIL) break;
          set(x, cell.y - k, RUBBLE);
          fell += 1;
        }
      }
    });
    for (const cell of group.cells) timers.delete(key(cell));
  }

  function step(dt) {
    tick += 1;
    // Loose ground falls, then slides until it rests. Nothing is added or lost on the way.
    let moved = false;
    for (let y = rows - 2; y >= 0; y -= 1) {
      for (let i = 0; i < cols; i += 1) {
        const x = (y + tick) % 2 ? i : cols - 1 - i;
        const here = at(x, y);
        if (here === POST && at(x, y + 1) === OPEN) { set(x, y, OPEN); moved = true; continue; }   // a post with nothing under it
        if (here !== RUBBLE) continue;
        if (at(x, y + 1) === OPEN) { set(x, y + 1, RUBBLE); set(x, y, OPEN); moved = true; continue; }
        const side = (x + y + tick) % 2 ? 1 : -1;
        for (const d of [side, -side]) {
          const nx = x + d;
          if (nx < 0 || nx >= cols || at(nx, y) !== OPEN || at(nx, y + 1) !== OPEN) continue;
          set(nx, y + 1, RUBBLE); set(x, y, OPEN); moved = true;
          break;
        }
      }
    }
    if (moved) { dirty = true; groups = []; return; }
    if (dirty) { evaluate(); dirty = false; }

    for (const group of groups) {
      if (group.ratio < 1) { group.left = null; continue; }
      let waited = 0;
      for (const cell of group.cells) waited = Math.max(waited, timers.get(key(cell)) || 0);
      waited += dt;
      const limit = group.ratio >= 5 ? 0 : warningDelay(group.ratio);
      group.left = Math.max(0, limit - waited);
      for (const cell of group.cells) timers.set(key(cell), waited);
      if (waited >= limit) {
        collapse(group);
        dirty = true;
        break;
      }
    }
  }

  // ---------------------------------------------------------------- drawing
  function draw() {
    const c = context;
    c.clearRect(0, 0, W, H);
    const cave = alpha(colors.simTerrain, colors.dark ? 0.55 : 0.3);
    c.fillStyle = colors.simTerrain;
    c.fillRect(0, SKY * px, W, H - SKY * px);

    let rubble = 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const value = grid[y * cols + x];
        if (value === AIR || value === SOIL) continue;
        c.clearRect(x * px - 0.5, y * px - 0.5, px + 1, px + 1);
        c.fillStyle = cave;
        c.fillRect(x * px - 0.5, y * px - 0.5, px + 1, px + 1);
        if (value === RUBBLE) {
          rubble += 1;
          c.fillStyle = colors.simTerrainEdge;
          c.beginPath();
          c.roundRect(x * px + 1.5, y * px + 1.5, px - 3, px - 3, px * 0.3);
          c.fill();
        }
      }
    }

    // the surface
    c.beginPath();
    for (let x = 0; x < cols; x += 1) {
      if (grid[SKY * cols + x] !== SOIL) continue;
      c.moveTo(x * px, SKY * px); c.lineTo((x + 1) * px, SKY * px);
    }
    c.lineWidth = 2; c.strokeStyle = colors.simTerrainEdge; c.stroke();

    // posts
    c.strokeStyle = colors.ink; c.lineCap = 'butt';
    for (let x = 0; x < cols; x += 1) {
      for (let y = 0; y < rows; y += 1) {
        if (grid[y * cols + x] !== POST) continue;
        const cx = (x + 0.5) * px;
        c.lineWidth = Math.max(3, px * 0.26);
        c.beginPath(); c.moveTo(cx, y * px); c.lineTo(cx, (y + 1) * px); c.stroke();
        if (at(x, y - 1) !== POST) {
          c.lineWidth = Math.max(2, px * 0.16);
          c.beginPath(); c.moveTo(x * px - px * 0.2, y * px + 1); c.lineTo((x + 1) * px + px * 0.2, y * px + 1); c.stroke();
        }
      }
    }

    // roofs under strain: one stroke per cell, two when unstable, crossed when critical
    c.lineWidth = 1.6; c.strokeStyle = WARN; c.lineCap = 'round';
    for (const group of groups) {
      if (group.ratio < 0.75) continue;
      c.beginPath();
      for (const cell of group.cells) {
        const x = cell.x * px, y = cell.y * px, m = px * 0.18;
        c.moveTo(x + m, y + px - m); c.lineTo(x + px - m, y + m);
        if (group.ratio >= 1) { c.moveTo(x + m, y + m); c.lineTo(x + px - m, y + px - m); }
        else if (group.ratio >= 0.9) { c.moveTo(x + m, y + px * 0.5); c.lineTo(x + px * 0.5, y + m); }
      }
      c.stroke();
    }

    // what each span measures
    const size = clamp(px * 0.66, 10.5, 12.5);
    c.font = `${size}px "B612 Mono", ui-monospace, monospace`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const group of groups) {
      if (group.length < 1 && group.ratio < 0.75) continue;
      const state = group.ratio < 0.75 ? '' : group.ratio < 0.9 ? ', strained' : group.ratio < 1 ? ', unstable'
        : `, falls in ${Math.ceil(group.left ?? 0)} s`;
      const text = `${group.length.toFixed(2)} of ${group.allowed.toFixed(2)} m${state}`;
      const cx = (group.columns[0] + group.columns[group.columns.length - 1] + 1) / 2 * px;
      const low = Math.max(...group.cells.map((cell) => cell.y));
      const cy = (low + 1) * px + size * 1.1;
      const w = c.measureText(text).width + 12;
      const x = clamp(cx - w / 2, 3, W - w - 3);
      c.fillStyle = alpha(colors.plate, 0.9);
      c.beginPath(); c.roundRect(x, cy - size * 0.8, w, size * 1.6, 3); c.fill();
      c.fillStyle = group.ratio >= 1 ? colors.ember : colors.ink;
      c.fillText(text, x + w / 2, cy + 0.5);
    }
    c.textBaseline = 'alphabetic';

    if (cursor) {
      const x = cursor.x * px + 1, y = cursor.y * px + 1, side = px - 2;
      c.lineWidth = 4; c.strokeStyle = '#141a17'; c.strokeRect(x, y, side, side);
      c.lineWidth = 2; c.strokeStyle = WARN; c.strokeRect(x, y, side, side);
    }

    const m2 = (cells) => (cells * CELL * CELL).toFixed(2);
    report(note || (fell
      ? `came down ${m2(fell)} m²\nlies as rubble ${m2(rubble)} m²${cleared ? `, dug away ${m2(cleared)} m²` : ''}`
      : `roof over 1 m of ${wet ? 'soaked' : 'dry'} soil\nmay span ${(SOIL_SPAN * (wet ? WET : 1) * 4).toFixed(2)} m`));
  }

  // ---------------------------------------------------------------- input
  const cellAt = (event) => {
    const p = pointerIn(canvas, event);
    return { x: Math.floor(p.x / px), y: Math.floor(p.y / px) };
  };

  function dig(cx, cy) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const x = cx + dx, y = cy + dy;
        if (dx * dx + dy * dy > 2.6 || x < 0 || x >= cols || y < SKY || y >= rows - 1) continue;
        const value = at(x, y);
        if (value !== SOIL && value !== RUBBLE) continue;
        if (value === RUBBLE) cleared += 1;
        set(x, y, OPEN);
        dirty = true;
      }
    }
  }

  function post(x, y) {
    if (at(x, y) === POST) {   // take a post out again
      let top = y; while (at(x, top - 1) === POST) top -= 1;
      for (let r = top; at(x, r) === POST; r += 1) set(x, r, OPEN);
      dirty = true;
      return;
    }
    if (at(x, y) !== OPEN) { note = 'a post goes in dug space,\nunder a roof'; return; }
    let top = y; while (at(x, top - 1) === OPEN) top -= 1;
    let bottom = y; while (at(x, bottom + 1) === OPEN) bottom += 1;
    const floor = at(x, bottom + 1);
    if (at(x, top - 1) !== SOIL || top <= SKY || (floor !== SOIL && floor !== RUBBLE) || bottom - top > 13) {
      note = 'a post needs a roof above it\nand ground below it';
      return;
    }
    for (let r = top; r <= bottom; r += 1) set(x, r, POST);
    dirty = true;
  }

  canvas.addEventListener('pointerdown', (event) => {
    const cell = cellAt(event);
    note = '';
    cursor = null;
    if (tool === 'post') { post(cell.x, cell.y); return; }
    if (event.pointerType !== 'touch') canvas.setPointerCapture(event.pointerId);
    last = cell;
    dig(cell.x, cell.y);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!last) return;
    const cell = cellAt(event);
    const steps = Math.max(Math.abs(cell.x - last.x), Math.abs(cell.y - last.y), 1);
    for (let i = 1; i <= steps; i += 1) {
      dig(Math.round(lerp(last.x, cell.x, i / steps)), Math.round(lerp(last.y, cell.y, i / steps)));
    }
    last = cell;
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => canvas.addEventListener(type, () => { last = null; }));
  canvas.style.cursor = 'crosshair';

  // Without a pointer: focus the picture, move a cell at a time with the arrow keys, Enter or Space
  // uses the chosen tool there.
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (event) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const act = event.key === 'Enter' || event.key === ' ';
    if (!move && !act) return;
    event.preventDefault();
    cursor ??= { x: Math.floor((cols - 12) / 2) + 7, y: SKY + 6 };   // inside the first room
    if (move) {
      cursor.x = clamp(cursor.x + move[0], 0, cols - 1);
      cursor.y = clamp(cursor.y + move[1], SKY, rows - 2);
    } else {
      note = '';
      if (tool === 'post') post(cursor.x, cursor.y); else dig(cursor.x, cursor.y);
    }
    loop.redraw();
  });
  canvas.addEventListener('blur', () => { cursor = null; loop.redraw(); });

  const { context } = fitCanvas(canvas, (size) => {
    W = size.w; H = size.h;
    const wide = clamp(Math.round(W / clamp(W / 52, 11, 20)), 24, 60);
    px = W / wide;
    const tall = Math.max(SKY + 12, Math.floor(H / px));
    if (wide !== cols || tall !== rows) { cols = wide; rows = tall; reset(); }
  });

  const loop = createLoop(host, { step, draw, dt: 1 / 30, maxSteps: 4 });

  const tools = {};
  const choose = (name) => {
    tool = name;
    for (const [id, element] of Object.entries(tools)) element.setAttribute('aria-pressed', String(id === name));
  };
  tools.dig = button(bar, 'Dig', () => choose('dig'), { pressed: true });
  tools.post = button(bar, 'Place a post', () => choose('post'), { pressed: false });
  button(bar, 'Soak the ground', (element) => {
    wet = !wet;
    element.setAttribute('aria-pressed', String(wet));
    dirty = true;
  }, { pressed: false });
  button(bar, 'Start again', () => { reset(); });
  const report = readout(bar);

  addEventListener('themechange', () => loop.redraw());
}
