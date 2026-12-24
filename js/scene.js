// ---------------------------------------------------------------------------
// THE SCENE
//
// A shot, not a sheet. The camera sits behind him; he stays in the middle of
// frame and the country comes at us.
//
// Everything here is DRAWN ONCE and played back: twelve drawings of the gait
// and a sheet of plants, all made with the pencil at build time, then handed
// to the stage. That is how traditional animation is made. ink() re-rolled
// every frame boils the whole picture into noise.
// ---------------------------------------------------------------------------
'use strict';

const Q = [];
const push = fn => Q.push(fn);

const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

// The phases of the sky, in the order they come round. The colours are the
// portfolio's (MadhavSBhanot/src/moods.ts), which turn out to make a whole day.
// ramp: dark to light. sky: cloud amount, cloud scale, cloud warp, strength of the light.
// glow: where that light is, from the middle of the horizon. It sinks as the sun
// and, once it is out of sight, comes back up as the moon.
// air: stars, moon.
const PHASES = [
  { name: 'golden hour', ramp: ['#0b100c', '#3c4736', '#9ba074', '#e6c785'], ink: '#f3f0a0', sky: [0.26, 0.6, 0.7, 0.44], glow: [-0.30, 0.34], air: [0, 0] },
  { name: 'fire',        ramp: ['#050609', '#454b9c', '#a4507f', '#f0742c'], ink: '#fff1d6', sky: [0.16, 0.8, 0.6, 0.78], glow: [0, 0.05], air: [0, 0] },
  { name: 'last light',  ramp: ['#07060d', '#3d3f97', '#b2608c', '#ffb05c'], ink: '#fff3df', sky: [0.22, 0.7, 0.7, 0.62], glow: [0.10, -0.14], air: [0.25, 0] },
  { name: 'blue hour',   ramp: ['#0a0d33', '#123fc4', '#1a9fe6', '#5fe3f2'], ink: '#f2fdff', sky: [0.18, 0.5, 0.5, 0.34], glow: [0.30, -0.42], air: [0.6, 1] },
  { name: 'night',       ramp: ['#05050d', '#141a63', '#4a5fd0', '#c8bbbe'], ink: '#f2ecf4', sky: [0.12, 0.6, 0.8, 0.26], glow: [0.52, 0.62], air: [1, 1] },
  { name: 'small hours', ramp: ['#0d1528', '#28508f', '#6ea6e6', '#d3ebfb'], ink: '#e6f3ff', sky: [0.22, 0.7, 0.9, 0.24], glow: [0.80, -0.30], air: [0.7, 1] },
  { name: 'dawn',        ramp: ['#0b0611', '#4a1846', '#c05f73', '#f6cdb0'], ink: '#ffeadf', sky: [0.26, 0.6, 0.8, 0.46], glow: [-0.10, -0.02], air: [0.1, 0] }
].map(m => ({ ...m, ramp: m.ramp.map(hexRgb), ink: hexRgb(m.ink) }));
const PHASE_SECONDS = 55;                 // so a whole day is a little longer than a song
const FIRST_PHASE = [[1, 4], [2, 3], [4, 2], [0, 1], [3, 1], [5, 1], [6, 1]];   // how often a seed opens on each

// One sky melting into another.
const melt = (a, b, k) => {
  const mix = (x, y) => x.map((v, i) => lerp(v, y[i], k));
  return {
    ramp: a.ramp.map((c, i) => mix(c, b.ramp[i])), ink: mix(a.ink, b.ink),
    sky: mix(a.sky, b.sky), glow: mix(a.glow, b.glow), air: mix(a.air, b.air)
  };
};

// The sky at any moment, in phases: 0 is golden hour, and it comes round again.
// Each one is held for a while before it starts to turn.
function skyAt(phase) {
  const n = PHASES.length, at = ((phase % n) + n) % n, i = Math.floor(at);
  return melt(PHASES[i], PHASES[(i + 1) % n], smooth(clamp((at - i - 0.3) / 0.7, 0, 1)));
}

const FRAMES = 12;        // unique drawings per cycle; playback speed is per gait
const SDPR = 1.4;         // sprites carry their own resolution
const LANE = 0.85;        // metres of clear ground he runs down
const HORIZON = 0.44;     // how far down the screen the country ends
const FIGURE_M = 1.8;     // how tall he is, metres
const FRAME_BOX = 1.5;    // one drawing of him, in his own heights
const CELL = 256;         // the plant sheet: 8 x 5 cells. 24 flowers, 6 grasses, 6 birds

// Draw into an offscreen sprite. Wash and ink share the one canvas here on
// purpose: a skip erases to transparent, so whatever is behind shows through
// the gap exactly as the paper would.
function sprite(w, h, fn) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w * SDPR));
  cv.height = Math.max(1, Math.round(h * SDPR));
  const g = cv.getContext('2d');
  g.setTransform(SDPR, 0, 0, SDPR, 0, 0);
  setWashTarget(g);
  setInkTarget(g);
  fn(g, w, h);
  return cv;
}

// Everything that depends on the size of the window. Cheap, so a resize never redraws.
function frameScene(S, W, H) {
  S.focal = H * (S.mode === 'run' ? 0.82 : 1.0);   // dramatic wide-angle action lens on run
  S.wide = 10.4 * W / S.focal;                     // half the width of country worth planting
}

// Far first, with the runner between the two halves. The plants are sorted once,
// farthest first; travelling only ever moves the nearest ones to the back of the
// queue, so the right order is always a few slices of the same buffer.
function drawOrder(plants, near, span, travelled, zRunner) {
  const n = plants.length / 4;
  const count = z => {                             // how many started at z or farther
    let lo = 0, hi = n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (plants[m * 4] >= z) lo = m + 1; else hi = m; }
    return lo;
  };
  const lapped = count(near + travelled);          // from here on, already come round again
  const a = Math.max(lapped, count(zRunner + travelled - span)), b = Math.min(lapped, count(zRunner + travelled));
  const some = r => r.filter(([from, to]) => to > from);
  return [some([[lapped, a], [0, b]]), some([[a, n], [b, lapped]])];
}

function buildScene(R, W, H, seed, mode) {
  Q.length = 0;
  const gait = GAITS[mode] || GAITS.walk;
  const S = {
    t: 0, travelled: 0, gaitPhase: 0, gait, mode,
    camY: 1.6,                                  // eye height, metres
    fisheyeK: mode === 'run' ? 0.52 : 0,        // heavy barrel distortion on run
    near: 1.7, span: 25.3,
    speed: rr(R, gait.speed[0], gait.speed[1]), // metres per second
    zRunner: 5.5,                               // how far ahead of us he is
    phase: weighted(R, FIRST_PHASE), mood: null,
    moonAge: R(),                               // which moon this world has tonight
    frames: [], atlas: null, plants: null, inPath: 0
  };
  S.mood = skyAt(S.phase);
  frameScene(S, W, H);

  // ---- what is standing out there -----------------------------------------
  // 2.1 plants to the square metre at any window shape, so a phone draws fewer.
  S.plantedWide = S.wide;
  const n = Math.min(3200, Math.round(2.1 * S.span * 2 * S.wide));
  const birds = ri(R, 8, 14);                   // only the far ones show: a rare encounter
  const flowers = Math.round(n * 0.44);
  S.inPath = Math.min(1, 26 / flowers);         // the few that stand right where he runs
  const list = [];
  for (let i = 0; i < n; i++)
    list.push([S.near + R() * S.span, R(), R(), i < birds ? 2 : i < birds + flowers ? 1 : 0]);
  S.plants = new Float32Array(list.sort((a, b) => b[0] - a[0]).flat());

  // ---- the plant sheet ----------------------------------------------------
  push(() => {
    S.atlas = document.createElement('canvas');
    S.atlas.width = CELL * 8; S.atlas.height = CELL * 5;
  });
  let cell = 0;
  const onSheet = (box, fn) => {
    const i = cell++;
    push(() => S.atlas.getContext('2d').drawImage(sprite(box, box, fn), (i % 8) * CELL, Math.floor(i / 8) * CELL, CELL, CELL));
  };

  // Four variants of each species, and every placement can mirror one.
  for (const sp of shuffle(R, SPECIES.slice())) {
    for (let v = 0; v < 4; v++) {
      onSheet(170, (g, box) => {
        const prev = getPen();
        const stem = box * rr(R, 0.58, 0.74), hx = box / 2, hy = box - stem;
        const leaf = pick(R, GREENS);
        setPen(leaf.map(c => c * 0.62));
        const path = chaikin([[hx + rr(R, -6, 6), box],
                              [hx + rr(R, -11, 11), box - stem * 0.5], [hx, hy]], false, 2);
        wash(R, [...path.map(p => [p[0] - 2.6, p[1]]),
                 ...path.slice().reverse().map(p => [p[0] + 2.6, p[1]])],
          leaf, { alpha: 0.07, layers: 6, gran: false, bleed: false });
        ink(R, path, 2.2, { alpha: 0.5, amp: 0.8, skip: 1, ghost: 0.3 });
        setPen(prev);
        flowerHead(R, hx, hy, box * 0.19, sp, 1);
      });
    }
  }
  // height varies per drawing, not just per placement: a field of grass is
  // never one blade height repeated
  for (let v = 0; v < 6; v++)
    onSheet(130, (g, box) => grassTuft(R, box / 2, box, box * rr(R, 0.65, 1.0), 1));

  for (let v = 0; v < 6; v++) {
    onSheet(80, (g, box) => {
      const prev = getPen();
      setPen([80, 88, 96]);
      const cx = box / 2, cy = box / 2 + rr(R, -2, 4);
      const span = box * rr(R, 0.32, 0.44), tip = box * rr(R, 0.2, 0.34);
      for (const side of [-1, 1])
        ink(R, [[cx, cy], [cx + side * span * 0.5, cy - rr(R, 2, 6) - tip * 0.5], [cx + side * span, cy - tip * rr(R, 0.3, 1)]],
          2.2, { alpha: 0.9, amp: 0.6, skip: 0.4, nib: false });
      ink(R, [[cx - 6, cy], [cx + 8, cy]], 2.6, { alpha: 0.9, amp: 0.4, skip: 0.4, nib: false });
      nib(R, cx + 10, cy - 2, 2.4, 0.7);
      setPen(prev);
    });
  }

  // ---- the runner: twelve drawings, then we only ever play them ----------
  const figH = 300;                             // drawn at one size, shown at any
  const cam = makeCamera({
    yaw: -Math.PI / 2 + rr(R, 0.44, 0.58),
    pitch: rr(R, 0.05, 0.11),
    focal: 950
  });
  // One scale and one origin for the WHOLE cycle, measured once.
  const box = figH * FRAME_BOX;
  const ref = buildRig(FULL_CYCLE[0]);
  let lo = Infinity, hi = -Infinity;
  for (const k in ref) {
    if (k === 'headR') continue;
    const y = project(ref[k], cam).y;
    if (y < lo) lo = y; if (y > hi) hi = y;
  }
  const scale = figH / Math.max(1e-3, hi - lo);
  const g0 = project([0, 0, 0], cam);
  const ox = box * 0.52 - g0.x * scale;
  const oy = box * 0.84 - g0.y * scale;

  for (let i = 0; i < FRAMES; i++) {
    push(() => {
      const pose = Object.assign({}, poseAt(i / FRAMES, gait.cycle));
      // its own seed per drawing, so each one boils independently: that boil,
      // against a stable world, is the thing that reads as hand-drawn
      const FR = mulberry32((seed ^ 0x9e37) + i * 7919);
      if (gait.leanNoise) pose.lean += rr(FR, -gait.leanNoise, gait.leanNoise);
      const P = projectRig(buildRig(pose, { jit: () => rr(FR, -gait.jit, gait.jit) }), cam, ox, oy, scale);
      S.frames.push(sprite(box, box, () => {
        const prev = getPen();
        setPen([255, 255, 255]);                // only the coverage is kept; the stage picks the ink
        if (mode !== 'walk') {                  // speed lines off the hands and feet
          for (const [p, k] of [[P.toeL, 1], [P.toeR, 1], [P.wristL, 0.6], [P.wristR, 0.6]]) {
            for (let s = 0, m = ri(FR, 2, 3); s < m; s++) {
              const len = rr(FR, 14, 32) * (0.6 + k * 0.7);
              ink(FR, [p, [p[0] - len * rr(FR, 0.7, 1), p[1] + rr(FR, -4, 4)]], 1,
                { alpha: 0.3, amp: 0.4, skip: 1.6, nib: false, minPress: 0.3, taper: 0.35 });
            }
          }
        }
        drawStickman(FR, P, { w: 5.2, alpha: 1, ghost: 0.24, action: false });
        setPen(prev);
      }));
    });
  }
  return S;
}

function updateScene(S, dt) {
  S.t += dt;
  // A steady gait advances frames at a fixed cadence. A stumble does not:
  // the rate itself wanders, so some steps land quick and some drag.
  const rate = S.gait.cadence === 'uneven'
    ? clamp(0.55 + 0.55 * Math.sin(S.t * 1.7) + 0.35 * Math.sin(S.t * 0.53 + 1.1), 0.15, 1.6)
    : 1;
  S.gaitPhase += dt * S.gait.fps * rate;
  S.travelled += dt * S.speed;
  S.phase += dt / PHASE_SECONDS;
  S.mood = skyAt(S.phase);
}
