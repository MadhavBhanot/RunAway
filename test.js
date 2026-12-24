// Run: node test.js
//
// The browser loads these as classic scripts sharing one lexical scope.
// Concatenating and running once reproduces that exactly — so this exercises
// the real files, and a duplicate top-level name here is a real collision
// there. main.js is excluded: it touches the DOM on load.
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILES = ['rng', 'geom', 'v3', 'ink', 'wash', 'paper', 'letter', 'flora', 'figure', 'scene', 'stage', 'splitter', 'slowed', 'room', 'player'];
const src = FILES.map(f => fs.readFileSync(path.join(__dirname, 'js', f + '.js'), 'utf8')).join('\n;\n');

const ctx = vm.createContext({ console });
vm.runInContext(src + '\n;globalThis.__api = {' +
  'mulberry32, rr, resample, chaikin, sampleField, noiseField, bbox,' +
  'RUN_CYCLE, FULL_CYCLE, WALK_CYCLE, FULL_WALK_CYCLE, STUMBLE_CYCLE, FULL_STUMBLE_CYCLE,' +
  'GAITS, scaleCycle, mirrorPose, poseAt, BODY, buildRig, bone,' +
  'project, makeCamera, vlen, vsub,' +
  'GLYPHS, glyphOf, textW, SPECIES, PLAYLIST_TRACKS, formatTime, escapeHtml, buildScene, frameScene, drawOrder, PHASES, skyAt, lightning, plateImpulse, pitchHeads, PARTS, HEAD, heard, splitterWorklet };', ctx, { filename: 'bundle.js' });
const A = ctx.__api;

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return; }
  fail++;
  console.error('  FAIL  ' + name + (extra ? '  → ' + extra : ''));
}
const near = (a, b, eps) => Math.abs(a - b) <= (eps ?? 1e-9);

// --- rng -------------------------------------------------------------------
{
  const a = A.mulberry32(12345), b = A.mulberry32(12345);
  const xs = Array.from({ length: 200 }, () => a());
  ok('mulberry32 is deterministic', xs.every(v => v === b()));
  ok('mulberry32 stays in [0,1)', xs.every(v => v >= 0 && v < 1));
  ok('mulberry32 does not collapse', new Set(xs).size > 190);
  const c = A.mulberry32(12346);
  ok('a different seed gives a different page', c() !== A.mulberry32(12345)());
}

// --- resample: ink() assumes even spacing ----------------------------------
{
  const line = [[0, 0], [100, 0], [100, 100]];
  const rs = A.resample(line, 5);
  ok('resample keeps the start', rs[0][0] === 0 && rs[0][1] === 0);
  let worst = 0;
  for (let i = 1; i < rs.length - 1; i++) {
    const d = Math.hypot(rs[i][0] - rs[i - 1][0], rs[i][1] - rs[i - 1][1]);
    worst = Math.max(worst, Math.abs(d - 5));
  }
  ok('resample spaces points evenly', worst < 1e-6, 'worst drift ' + worst);
  ok('resample covers the path', rs.length >= 39 && rs.length <= 42, 'got ' + rs.length);
  ok('resample survives a degenerate path', A.resample([[1, 1]], 5).length === 1);
  const dup = A.resample([[0, 0], [0, 0]], 5);
  ok('resample survives zero length', Array.isArray(dup));
}

// --- chaikin ---------------------------------------------------------------
{
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const c1 = A.chaikin(sq, true, 1);
  ok('chaikin doubles a closed ring', c1.length === 8, 'got ' + c1.length);
  const b0 = A.bbox(sq), b2 = A.bbox(A.chaikin(sq, true, 3));
  ok('chaikin stays inside the hull it smooths',
    b2.x0 >= b0.x0 - 1e-9 && b2.x1 <= b0.x1 + 1e-9 && b2.y0 >= b0.y0 - 1e-9 && b2.y1 <= b0.y1 + 1e-9);
  const open = A.chaikin([[0, 0], [5, 10], [10, 0]], false, 2);
  ok('chaikin pins the ends of an open path',
    open[0][0] === 0 && open[open.length - 1][0] === 10);
}

// --- the grain field: ink skips and wash granulation both read it ----------
{
  const R = A.mulberry32(7);
  const f = A.noiseField(R, 16, 16);
  let lo = 1, hi = 0;
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
    const v = A.sampleField(f, i / 20, j / 20);
    lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  ok('sampleField stays in [0,1]', lo >= 0 && hi <= 1, lo + '..' + hi);
  ok('sampleField clamps out-of-range uv',
    Number.isFinite(A.sampleField(f, -3, 4)) && A.sampleField(f, -3, 4) === A.sampleField(f, 0, 1));
  ok('sampleField is continuous',
    Math.abs(A.sampleField(f, 0.5, 0.5) - A.sampleField(f, 0.5001, 0.5)) < 0.01);
}

// --- the run cycle ---------------------------------------------------------
{
  ok('five keyframes', A.RUN_CYCLE.length === 5);
  for (const p of A.RUN_CYCLE) {
    // A runner is never in phase with themselves. If both thighs ever swing the
    // same way the whole sequence stops reading as a run.
    ok(p.name + ': legs are in antiphase', p.thigh[0] * p.thigh[1] < 0,
      p.thigh.join(' / '));
    // arms counter-rotate against the leg on the same side
    ok(p.name + ': arms counter the legs', p.arm[0] * p.thigh[0] < 0 && p.arm[1] * p.thigh[1] < 0,
      'arm ' + p.arm.join('/') + ' vs thigh ' + p.thigh.join('/'));
    // a knee does not bend forward
    ok(p.name + ': knees bend one way only', p.knee.every(k => k > 0), p.knee.join('/'));
    ok(p.name + ': leaning forward', p.lean > 0 && p.lean < 40);
  }
  const bobs = A.RUN_CYCLE.map(p => p.bob);
  ok('the body rises and falls over the cycle', Math.max(...bobs) - Math.min(...bobs) > 6);
}

// --- the full cycle and the drawings taken off it --------------------------
{
  ok('the full cycle is both halves', A.FULL_CYCLE.length === 10);
  const m = A.mirrorPose(A.RUN_CYCLE[0]);
  ok('mirroring swaps the sides',
    m.thigh[0] === A.RUN_CYCLE[0].thigh[1] && m.arm[1] === A.RUN_CYCLE[0].arm[0]);
  ok('mirroring leaves the body alone',
    m.lean === A.RUN_CYCLE[0].lean && m.bob === A.RUN_CYCLE[0].bob);

  // the invariants have to survive the mirror, or half the stride is wrong
  for (const p of A.FULL_CYCLE) {
    ok('full cycle ' + p.name + ': legs antiphase', p.thigh[0] * p.thigh[1] < 0);
    ok('full cycle ' + p.name + ': arms counter the legs',
      p.arm[0] * p.thigh[0] < 0 && p.arm[1] * p.thigh[1] < 0);
  }

  ok('poseAt(0) is the first keyframe', near(A.poseAt(0).thigh[0], A.FULL_CYCLE[0].thigh[0], 1e-9));
  ok('poseAt(0.5) is the mirror of the first', near(A.poseAt(0.5).thigh[0], A.FULL_CYCLE[5].thigh[0], 1e-9));
  ok('poseAt wraps at 1', near(A.poseAt(1).thigh[0], A.poseAt(0).thigh[0], 1e-9));
  ok('poseAt handles negative phase', Number.isFinite(A.poseAt(-0.3).thigh[0]));

  // No hitch anywhere, including the seam where the cycle rejoins itself —
  // a jump there is the classic visible stutter in a looping run.
  let worst = 0, at = 0;
  const keys = ['thigh', 'knee', 'arm', 'elbow'];
  for (let i = 0; i < 480; i++) {
    const a = A.poseAt(i / 480), b = A.poseAt((i + 1) / 480);
    for (const k of keys) for (let s = 0; s < 2; s++) {
      const d = Math.abs(a[k][s] - b[k][s]);
      if (d > worst) { worst = d; at = i / 480; }
    }
  }
  ok('the cycle never jumps', worst < 6, 'worst ' + worst.toFixed(2) + ' deg at t=' + at.toFixed(3));

  // and it really does alternate — the left thigh must lead for half of it
  let leads = 0;
  for (let i = 0; i < 100; i++) if (A.poseAt(i / 100).thigh[0] > 0) leads++;
  ok('each leg leads for about half the cycle', leads > 35 && leads < 65, String(leads));
}

// --- walk and stumble: same skeleton, scaled, not hand-authored -----------
{
  ok('three gaits registered', Object.keys(A.GAITS).sort().join(',') === 'run,stumble,walk');
  for (const [name, cycle] of [['walk', A.FULL_WALK_CYCLE], ['stumble', A.FULL_STUMBLE_CYCLE]]) {
    ok(name + ': full cycle is both halves', cycle.length === 10);
    for (const p of cycle) {
      ok(name + ' ' + p.name + ': legs antiphase', p.thigh[0] * p.thigh[1] < 0, p.thigh.join('/'));
      ok(name + ' ' + p.name + ': knees bend one way only', p.knee.every(k => k > 0), p.knee.join('/'));
    }
  }
  ok('walk swings a smaller stride than run',
    Math.abs(A.WALK_CYCLE[0].thigh[1]) < Math.abs(A.RUN_CYCLE[0].thigh[1]));
  ok('run is the fastest gait', A.GAITS.run.speed[0] > A.GAITS.walk.speed[1]);
  ok('walk is steadier than stumble', A.GAITS.walk.jit < A.GAITS.stumble.jit);
  ok('only stumble carries lean noise', A.GAITS.stumble.leanNoise > 0 && A.GAITS.walk.leanNoise === 0);
  // scaleCycle itself: the general tool the three gaits are built from
  const half = A.scaleCycle(A.RUN_CYCLE, { lean: 0, bob: 0, thigh: 1, knee: 1, arm: 1, elbow: 1 });
  ok('scaleCycle at k=1 for a field reproduces it', half[0].thigh[0] === A.RUN_CYCLE[0].thigh[0]);
  ok('scaleCycle can zero a field out', half[0].lean === 0);
  ok('poseAt honours the cycle argument',
    A.poseAt(0, A.FULL_WALK_CYCLE).thigh[0] === A.FULL_WALK_CYCLE[0].thigh[0]);
}

// --- the rig ---------------------------------------------------------------
{
  ok('bone() returns a unit direction', near(A.vlen(A.bone(0.7, 0.3)), 1, 1e-12));
  const J = A.buildRig(A.RUN_CYCLE[0]);
  for (const k in J) {
    if (k === 'headR') continue;
    ok('joint ' + k + ' is finite', J[k].every(Number.isFinite));
  }
  // limb lengths must survive posing — this is what catches a broken rotation
  for (const s of ['L', 'R']) {
    ok('thigh' + s + ' keeps its length',
      near(A.vlen(A.vsub(J['knee' + s], J['hip' + s])), A.BODY.thigh, 1e-9));
    ok('shin' + s + ' keeps its length',
      near(A.vlen(A.vsub(J['ankle' + s], J['knee' + s])), A.BODY.shin, 1e-9));
    ok('upperArm' + s + ' keeps its length',
      near(A.vlen(A.vsub(J['elbow' + s], J['shoulder' + s])), A.BODY.upperArm, 1e-9));
  }
  ok('the head sits above the pelvis', J.head[1] > J.pelvis[1]);
  ok('leaning forward puts the head in front of the pelvis', J.head[0] > J.pelvis[0]);
  // every pose must stand on something
  for (const p of A.RUN_CYCLE) {
    const j = A.buildRig(p);
    ok(p.name + ': a foot is near the ground or airborne, never underground',
      Math.min(j.toeL[1], j.toeR[1]) > -14, String(Math.min(j.toeL[1], j.toeR[1]).toFixed(1)));
  }
}

// --- projection ------------------------------------------------------------
{
  const cam = A.makeCamera({ focal: 900 });
  const near1 = A.project([10, 0, 0], cam);
  const far1 = A.project([10, 0, -500], cam);
  ok('things further away project smaller', far1.s < near1.s, near1.s + ' vs ' + far1.s);
  ok('projection is finite', Number.isFinite(near1.x) && Number.isFinite(near1.y));
  ok('+y is up on the page', A.project([0, 50, 0], cam).y < A.project([0, 0, 0], cam).y);
  const yawed = A.project([100, 0, 0], A.makeCamera({ focal: 900, yaw: 0.5 }));
  ok('yaw foreshortens x', Math.abs(yawed.x) < 100);
}

// --- the alphabet ----------------------------------------------------------
{
  const keys = Object.keys(A.GLYPHS);
  ok('the alphabet is complete', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').every(c => c in A.GLYPHS));
  ok('the digits are complete', '0123456789'.split('').every(c => c in A.GLYPHS));
  for (const k of keys) {
    const [w, strokes] = A.GLYPHS[k];
    ok('glyph ' + k + ' has a width', w > 0 && w < 1.2, String(w));
    for (const st of strokes) {
      ok('glyph ' + k + ' strokes have 2+ points', st.length >= 2);
      ok('glyph ' + k + ' stays in its box',
        st.every(p => p[0] >= -0.1 && p[0] <= w + 0.12 && p[1] >= -0.15 && p[1] <= 1.2),
        JSON.stringify(st.find(p => p[0] < -0.1 || p[0] > w + 0.12 || p[1] < -0.15 || p[1] > 1.2)));
    }
  }
  ok('an unknown character falls back rather than throwing', A.glyphOf('☃')[0] > 0);
  ok('textW grows with the string', A.textW('AAA', 10) > A.textW('AA', 10));
  ok('textW scales with size', near(A.textW('ABC', 20), A.textW('ABC', 10) * 2, 1e-9));
  ok('every species label is drawable',
    A.SPECIES.every(s => s.label.split('').every(c => c in A.GLYPHS)));
}

// --- music player & playlist ------------------------------------------------
{
  ok('17 playlist tracks configured', A.PLAYLIST_TRACKS.length === 17);
  ok('all tracks have valid video IDs', A.PLAYLIST_TRACKS.every(t => typeof t.id === 'string' && t.id.length === 11));
  ok('all tracks have titles and artists', A.PLAYLIST_TRACKS.every(t => t.title && t.artist));
  ok('all tracks have durations and durationSec', A.PLAYLIST_TRACKS.every(t => t.duration && t.durationSec > 0));
  ok('all tracks have thumbnails', A.PLAYLIST_TRACKS.every(t => t.thumbnail.startsWith('http')));
  ok('formatTime handles 0', A.formatTime(0) === '0:00');
  ok('formatTime handles single digit seconds', A.formatTime(65) === '1:05');
  ok('formatTime handles multi digit minutes', A.formatTime(605) === '10:05');
  ok('formatTime handles negative/NaN gracefully', A.formatTime(-5) === '0:00' && A.formatTime(NaN) === '0:00');
  ok('escapeHtml sanitizes html special chars', A.escapeHtml('<script>alert("x&y")</script>') === '&lt;script&gt;alert(&quot;x&amp;y&quot;)&lt;/script&gt;');
}

// --- the reverb room --------------------------------------------------------
{
  const rate = 8000, [l, r] = A.plateImpulse(rate, 3.6, A.mulberry32(3));
  const loud = (x, from, to) => Math.sqrt(x.slice(from * rate, to * rate).reduce((s, v) => s + v * v, 0) / ((to - from) * rate));
  ok('the room is finite in both ears', l.length === r.length && l.length === 3.6 * rate && [...l, ...r].every(Number.isFinite));
  ok('the voice comes before the room', l.slice(0, 0.012 * rate).every(v => v === 0));
  ok('the room dies away', loud(l, 0.03, 0.4) > 4 * loud(l, 1.2, 1.6) && loud(l, 3.2, 3.6) < 0.002 * loud(l, 0.03, 0.4), loud(l, 3.2, 3.6) + '');
  ok('the two ears differ', l.some((v, i) => Math.abs(v - r[i]) > 0.01));
}

{
  const rate = 8000, [headA, fadeA, headB, fadeB] = A.pitchHeads(rate, 0.075, 1.5);
  ok('the two tape heads always add up to one', fadeA.every((v, i) => near(v + fadeB[i], 1, 1e-6)));
  ok('a fifth is a fifth', near((headA[0] - headA[100]) * rate / 100, 0.5, 1e-3));
  const [down] = A.pitchHeads(rate, 0.075, 2 / 3);
  ok('and so is a fifth down', near((down[100] - down[0]) * rate / 100, 1 / 3, 1e-3));
  ok('a head is silent when it jumps back', [[headA, fadeA], [headB, fadeB]].every(([h, f]) =>
    h.every((v, i) => !i || v <= h[i - 1] || f[i] < 1e-3)));
}

// --- taking a song apart -----------------------------------------------------
{
  // Runs on the audio thread, so it is handed a make-believe one here.
  const rate = 48000;
  let Splitter;
  new Function('sampleRate', 'AudioWorkletProcessor', 'registerProcessor', '(' + A.splitterWorklet + ')()')(
    rate, class {}, (name, c) => { Splitter = c; });
  const split = play => {
    const s = new Splitter(), n = 128 * 560, late = 2048 + 6 * 512 + 512;
    const L = new Float32Array(n), R = new Float32Array(n), out = Array.from({ length: 10 }, () => new Float32Array(n));
    for (let i = 0; i < n; i++) [L[i], R[i]] = play(i / rate);
    for (let i = 0; i < n; i += 128) {
      const [v, dl, dr, b, l, r, ...choir] = out.map(x => x.subarray(i, i + 128));
      s.process([[L.subarray(i, i + 128), R.subarray(i, i + 128)]], [[v], [dl, dr], [b], [l, r], choir]);
    }
    const [v, dl, dr, b, l, r, hi, lo] = out;                    // one third above is enough to know there is a choir
    let lost = 0;
    for (let i = late; i < n; i++)
      lost = Math.max(lost, Math.abs(v[i] + dl[i] + b[i] + l[i] - L[i - late]), Math.abs(v[i] + dr[i] + b[i] + r[i] - R[i - late]));
    const e = x => x.slice(n / 3).reduce((t, q) => t + q * q, 0);
    const all = [2 * e(v), e(dl) + e(dr), 2 * e(b), e(l) + e(r)], sum = all.reduce((x, y) => x + y);
    return { lost, share: all.map(x => x / sum), sides: e(dr) / e(dl), choir: (e(hi) + e(lo)) / (e(v) + 1e-9), major: s.major };
  };
  const tone = f => t => Math.sin(2 * Math.PI * f * t), R = A.mulberry32(5);
  const voice = t => [1, 2, 3, 4].reduce((s, h) => s + 0.2 / h * tone(220 * h)(t), 0);
  const both = f => t => { const x = f(t); return [x, x]; };
  const heard = [
    split(both(voice)),
    split(both(t => Math.exp(-(t % 0.4) * 60) * (R() * 2 - 1))),
    split(both(tone(55))),
    split(t => [0.4 * tone(660)(t), 0])
  ];
  ['voice', 'drums', 'bass', 'everything else'].forEach((name, i) =>
    ok(name + ' is found', heard[i].share[i] > 0.9, heard[i].share.map(x => x.toFixed(2)).join(' ')));
  const hits = t => Math.exp(-(t % 0.4) * 60) * (R() * 2 - 1);
  const leaning = split(t => { const x = hits(t); return [x, 0.5 * x]; });
  ok('drums keep their side', near(leaning.sides, 0.25, 0.03), leaning.sides + '');
  // Both dead centre: one trembles like a voice, the other is held like a key.
  const choir = f => { let turn = 0; return split(t => {
    turn += 2 * Math.PI * f(t) / rate;
    const x = [1, 2, 3, 4, 5].reduce((s, h) => s + 0.2 / h * Math.sin(turn * h), 0);
    return [x, x];
  }).choir; };
  const [singer, key] = [choir(t => 220 * 2 ** (30 * Math.sin(34 * t) / 1200)), choir(() => 220)];
  ok('the voice has a choir', singer > 0.5, singer + '');
  ok('a held key has none', key < 0.001, key + '');
  // The same sung A over two chords: the choir sings the third that each one has.
  const over = notes => split(t => {
    const x = voice(t), [l, r] = [0, 1].map(side => notes.reduce((s, f, i) => s + (i % 2 === side ? 0.12 : 0.05) * tone(f)(t + i), 0));
    return [x + l, x + r];
  }).major;
  const [onMajor, onMinor] = [over([220, 277.18, 329.63, 554.37]), over([220, 261.63, 329.63, 523.25])];
  ok('the choir sings the third the song has', onMajor[0] === 1 && onMinor[0] === 0, onMajor + ' ' + onMinor);
  const [onF, onFSharp] = [over([174.61, 261.63, 349.23, 523.25]), over([185, 277.18, 369.99, 554.37])];
  ok('and the third below it', onF[1] === 1 && onFSharp[1] === 0, onF + ' ' + onFSharp);
  ok('the parts add up to the song', heard.every(h => h.lost < 1e-5), heard.map(h => h.lost).join(' '));
}

// --- the screen as a room ------------------------------------------------------
{
  const [voice, , , , left, right] = A.PARTS, [hx, hy] = A.HEAD;
  const same = (h, want) => Object.keys(want).every(k => near(h[k], want[k], 1e-9));
  ok('at his head it is as it was mixed', same(A.heard(voice, [hx, hy]), { pan: 0, gain: 1, sharp: 0, send: 1 }));
  ok('the music starts as it was mixed', same(A.heard(left, left.at), { pan: -1, gain: 1, sharp: 0 }) && same(A.heard(right, right.at), { pan: 1, gain: 1, sharp: 0 }));
  let closer = true, was = null;
  for (let y = 0.1; y <= 0.8; y += 0.02) {
    const h = A.heard(voice, [hx, y]);
    if (was) closer = closer && h.gain > was.gain && h.sharp > was.sharp && h.send < was.send;
    was = h;
  }
  ok('down the screen is always closer, sharper and drier', closer);
  ok('right at his feet there is no reverb', near(A.heard(voice, [hx, 0.8]).send, 0, 1e-9));
}

// --- scene construction -----------------------------------------------------
{
  for (const mode of ['run', 'walk', 'stumble']) {
    const R = A.mulberry32(12345);
    const S = A.buildScene(R, 1920, 1080, 12345, mode);
    ok(`buildScene initializes cleanly for ${mode}`, S && S.focal > 0 && S.plants.length > 0 && S.mood.ramp.length === 4);
    // The stage never sorts: these slices have to come out far to near, all of
    // them, with the runner in between, wherever he has got to.
    let sorted = true, whole = true, split = true;
    for (let d = 0; d < S.span; d += 0.37) {
      const [behind, front] = A.drawOrder(S.plants, S.near, S.span, d, S.zRunner);
      const depths = r => r.flatMap(([a, b]) => Array.from({ length: b - a }, (_, i) => {
        const z = S.plants[(a + i) * 4] - d;
        return z < S.near ? z + S.span : z;
      }));
      const far = depths(behind), close = depths(front), all = far.concat(close);
      sorted = sorted && all.every((z, i) => !i || z <= all[i - 1] + 1e-4);
      whole = whole && all.length === S.plants.length / 4;
      split = split && far.every(z => z >= S.zRunner - 1e-4) && close.every(z => z <= S.zRunner + 1e-4);
    }
    ok(`${mode}: plants are drawn far to near`, sorted);
    ok(`${mode}: every plant is drawn exactly once`, whole);
    ok(`${mode}: the runner stands between the two halves`, split);
    ok(`buildScene sets correct fisheye factor for ${mode}`, mode === 'run' ? S.fisheyeK > 0 : S.fisheyeK === 0);
  }
}

// --- the turning sky ---------------------------------------------------------
{
  const flat = m => [m.ramp, m.ink, m.sky, m.glow, m.air].flat(2);
  const n = A.PHASES.length;
  let jump = 0, finite = true;
  for (let p = 0; p < n; p += 0.01) {
    const a = flat(A.skyAt(p)), b = flat(A.skyAt(p + 0.01));
    finite = finite && a.every(Number.isFinite);
    a.forEach((v, i) => { jump = Math.max(jump, Math.abs(v - b[i])); });
  }
  ok('the sky is defined at every moment', finite);
  ok('the sky never jumps, including the seam of the day', jump < 0.03, String(jump));
  ok('the day comes round again', flat(A.skyAt(n + 0.6)).every((v, i) => near(v, flat(A.skyAt(0.6))[i], 1e-9)));
  // The one light is the sun, then the moon. It may only change while it is out of sight.
  let hidden = true;
  for (let p = 0; p < n; p += 0.01) {
    const m = A.skyAt(p);
    if (m.air[1] > 0.02 && m.air[1] < 0.98 && m.glow[1] > 0.09) hidden = false;
  }
  ok('the sun becomes the moon below the horizon', hidden);
  let brightest = 0, blooms = 0, was = 0;
  for (let t = 0; t < 130; t += 1 / 60) {
    const [x, b] = A.lightning(t);
    if (b > 0 && was === 0) blooms++;
    was = b; brightest = Math.max(brightest, b);
    if (!(Math.abs(x) <= 1)) blooms = Infinity;
  }
  ok('lightning is one soft bloom at a time, never a strobe', blooms <= 10 && brightest <= 0.6, blooms + ' / ' + brightest);
}

console.log((fail ? '\nFAILED' : 'ok') + '  ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);

