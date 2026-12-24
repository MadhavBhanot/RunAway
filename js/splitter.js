// ---------------------------------------------------------------------------
// Takes a stereo song apart as it plays: voice, drums, bass, and all the rest.
//
// It also hands on what the choir sings: only the harmonics of the note being sung,
// and only while that note moves the way a throat moves it. A piano in the middle of
// the mix holds its pitch still, and gets no choir. It says which third fits, too.
//
// No model, only what a mix gives away. Bass is what is low. Drums are what is
// sudden and spread over every pitch. The voice is what holds a pitch and sits
// dead centre. The rest is whatever is left of the original once those three are
// taken out, so the four always add up to the song exactly.
//
// shortcut: anything else mixed dead centre goes with the voice, and a mono song
// is all centre; a trained model (100 MB and up) is the upgrade.
//
// The whole function is sent to the audio thread as text, so that it works from
// file:// and from the single-file build. It can use nothing from outside itself.
// ---------------------------------------------------------------------------
'use strict';

function splitterWorklet() {
  const N = 2048, HOP = 512, HALF = N / 2, AHEAD = 6, FRAMES = AHEAD * 2 + 1, SPAN = 17;
  const RING = 16384;                                // holds the delay the split needs, and more
  const DELAY = N + AHEAD * HOP;

  const hann = new Float32Array(N), cos = new Float32Array(HALF), sin = new Float32Array(HALF), flip = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    for (let b = 1, v = i; b < N; b <<= 1, v >>= 1) flip[i] = (flip[i] << 1) | (v & 1);
  }
  for (let i = 0; i < HALF; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = -Math.sin(2 * Math.PI * i / N); }

  function fft(re, im) {
    for (let i = 0; i < N; i++) {
      const j = flip[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let from = 0; from < N; from += size)
        for (let k = 0, w = 0; k < half; k++, w += step) {
          const a = from + k, b = a + half;
          const x = re[b] * cos[w] - im[b] * sin[w], y = re[b] * sin[w] + im[b] * cos[w];
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
        }
    }
  }

  const sorted = new Float32Array(SPAN);
  function median(n) {
    for (let i = 1; i < n; i++) {
      const v = sorted[i];
      let j = i - 1;
      for (; j >= 0 && sorted[j] > v; j--) sorted[j + 1] = sorted[j];
      sorted[j + 1] = v;
    }
    return sorted[n >> 1];
  }
  const step = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

  registerProcessor('splitter', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.inL = new Float32Array(RING); this.inR = new Float32Array(RING);
      this.past = Array.from({ length: FRAMES }, () => ({
        re: new Float32Array(N), im: new Float32Array(N), mag: new Float32Array(HALF + 1)
      }));
      this.parts = [0, 1, 2, 3, 4].map(() => new Float32Array(RING)); // drums left, drums right, voice, bass, choir
      this.sung1 = new Float32Array(HALF + 1);                       // how loud the voice is at each pitch
      this.scale = new Float32Array(36);                             // which notes the song uses, in thirds of a semitone
      this.major = [0, 0]; this.lean = [0, 0];                       // the third above the note, and the one below
      this.pitch = 0; this.trail = []; this.human = 0;               // the sung note in bins, its last quarter second in cents
      this.same = new Float32Array(HALF + 1); this.all = new Float32Array(HALF + 1);
      this.low = Float32Array.from({ length: HALF + 1 }, (_, k) => 1 - step(110, 210, k * sampleRate / N));
      this.sung = Float32Array.from({ length: HALF + 1 }, (_, k) => step(130, 230, k * sampleRate / N) * (1 - step(9000, 13000, k * sampleRate / N)));
      this.a = [new Float32Array(N), new Float32Array(N)]; this.b = [new Float32Array(N), new Float32Array(N)];
      this.c = [new Float32Array(N), new Float32Array(N)];
      this.at = 0; this.count = 0;
    }

    frame() {
      const now = this.past[this.count % FRAMES];
      for (let i = 0; i < N; i++) {
        const j = (this.at - N + i + RING) % RING;
        now.re[i] = this.inL[j] * hann[i]; now.im[i] = this.inR[j] * hann[i];    // two real signals in one transform
      }
      fft(now.re, now.im);
      // At k, left + right = re + im of the two mirrored bins.
      for (let k = 0; k <= HALF; k++) {
        const m = (N - k) % N, { re, im } = now;
        now.mag[k] = 0.25 * Math.hypot(re[k] + re[m] + im[k] + im[m], im[k] - im[m] + re[m] - re[k]);
      }
      this.count++;
      if (this.count < FRAMES) return;

      const { re, im, mag } = this.past[(this.count - 1 - AHEAD) % FRAMES];
      const [ar, ai] = this.a, [br, bi] = this.b, [cr, ci] = this.c;
      for (let k = 0, drum = 0; k <= HALF; k++) {
        const m = (N - k) % N;
        const lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2, rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2;

        // Steady in time is a note. Even across pitch is a hit.
        // Above 10 kHz one bin in four answers for its neighbours: this is most of the work.
        if (k < 440 || k % 4 === 0) {
          for (let i = 0; i < FRAMES; i++) sorted[i] = this.past[i].mag[k];
          const note = median(FRAMES);
          for (let i = 0; i < SPAN; i++) sorted[i] = mag[Math.min(HALF, Math.abs(k + i - (SPAN >> 1)))];
          // High harmonics of a trembling voice flicker like hits, but leave the gaps between them empty.
          let hit = median(SPAN);
          if (this.pitch) hit += this.human * (1.2 * sorted[SPAN >> 2] - hit);
          drum = hit * hit / (hit * hit + 1.6 * note * note + 1e-12);
        }

        // The same in both ears is the centre.
        this.same[k] = 0.5 * this.same[k] + 2 * (lr * rr + li * ri);
        this.all[k] = 0.5 * this.all[k] + lr * lr + li * li + rr * rr + ri * ri;
        const centre = step(0.55, 0.97, this.same[k] / (this.all[k] + 1e-12));

        const low = this.low[k], d = (1 - low) * drum, v = (1 - low) * (1 - drum) * centre * this.sung[k];
        const mr = (lr + rr) / 2, mi = (li + ri) / 2;
        this.sung1[k] = v * mag[k];
        // Each transform carries two real signals back, as its real and imaginary halves.
        ar[k] = d * (lr - ri); ai[k] = d * (li + rr);
        br[k] = v * mr - low * mi; bi[k] = v * mi + low * mr;
        if (k > 0 && k < HALF) {
          ar[m] = d * (lr + ri); ai[m] = d * (rr - li);
          br[m] = v * mr + low * mi; bi[m] = low * mr - v * mi;
        }
      }
      this.listen(mag);
      for (let k = 0; k <= HALF; k++) {
        const m = (N - k) % N, h = this.pitch ? Math.round(k / this.pitch) : 0;
        const wide = 1.8 + 0.012 * k, off = Math.abs(k - h * this.pitch);
        const g = h > 0 && h < 25 && mag[k] > 0 ? this.human * (1 - step(wide, wide * 1.7, off)) * this.sung1[k] / mag[k] : 0;
        cr[k] = g * (re[k] + re[m] + im[k] + im[m]) / 4; ci[k] = g * (im[k] - im[m] + re[m] - re[k]) / 4;
        if (k > 0 && k < HALF) { cr[m] = cr[k]; ci[m] = -ci[k]; }
      }
      // Swapping the halves going in and coming out turns the transform around.
      fft(ai, ar); fft(bi, br); fft(ci, cr);
      const from = this.at - DELAY + RING * 2, [left, right, voice, bass, choir] = this.parts;
      for (let i = 0; i < N; i++) {
        const j = (from + i) % RING, w = hann[i] / (1.5 * N);
        if (i >= N - HOP) left[j] = right[j] = voice[j] = bass[j] = choir[j] = 0;       // the first frame to reach these
        left[j] += ar[i] * w; right[j] += ai[i] * w; voice[j] += br[i] * w; bass[j] += bi[i] * w; choir[j] += cr[i] * w;
      }
    }

    // What note is being sung, is it a voice that sings it, and which third fits over it.
    listen(mag) {
      const { scale, sung1 } = this, hz = sampleRate / N;
      for (let i = 0; i < 36; i++) scale[i] *= 0.9985;               // it remembers about seven seconds
      for (let k = Math.ceil(150 / hz); k * hz < 1100; k++) {
        const y = mag[k] - sung1[k] * 0.7;
        if (y <= 1e-4 || mag[k] < mag[k - 1] || mag[k] <= mag[k + 1]) continue;
        const l = Math.log(mag[k - 1] + 1e-9), c = Math.log(mag[k] + 1e-9), h = Math.log(mag[k + 1] + 1e-9);
        const f = (k + 0.5 * (l - h) / (l - 2 * c + h - 1e-9)) * hz;
        scale[((Math.round(36 * Math.log2(f / 55)) % 36) + 36) % 36] += Math.sqrt(y) * Math.min(1, 400 / f);
      }
      let note = -1, best = 0, all = 0;
      for (let i = 0; i < 90; i++) {                                 // 110 to 620 Hz; which octave does not matter
        const f = 110 * 2 ** (i / 36) / hz;
        let sum = 0;
        for (let h = 1, w = 1; h < 7; h++, w *= 0.8) { const x = f * h, k = x | 0; sum += w * (sung1[k] + (sung1[k + 1] - sung1[k]) * (x - k)); }
        all += sum;
        if (sum > best) { best = sum; note = i; }
      }
      if (best < 1e-2 || best < 2 * all / 90) { this.follow(0); return; }
      this.follow(this.exact(110 * 2 ** (note / 36) / hz));
      const near = i => scale[i % 36] + 0.7 * (scale[(i + 35) % 36] + scale[(i + 1) % 36]);
      [1, -1].forEach((way, i) => {
        const major = near(note + 36 + 12 * way), minor = near(note + 36 + 9 * way);
        if (major > minor * 1.25) this.major[i] = 1; else if (minor > major * 1.05) this.major[i] = 0;
      });
    }

    // The pitch to within a cent or two, from the loudest of its first harmonics.
    exact(f) {
      const { sung1 } = this;
      let top = 0, at = f;
      for (let h = 1; h < 7; h++) {
        let k = Math.round(f * h);
        for (const n of [k - 1, k + 1]) if (sung1[n] > sung1[k]) k = n;
        if (sung1[k] * h <= top) continue;                           // the higher the harmonic, the finer it tells
        const l = Math.log(sung1[k - 1] + 1e-9), c = Math.log(sung1[k] + 1e-9), r = Math.log(sung1[k + 1] + 1e-9);
        const x = 0.5 * (l - r) / (l - 2 * c + r - 1e-9);
        if (Math.abs(x) < 1) { top = sung1[k] * h; at = (k + x) / h; }
      }
      return at;
    }

    // A sung note is never still: it slides in, leans and trembles.
    follow(f) {
      this.pitch = f;
      let alive = 0;
      if (f) {
        const cents = 1200 * Math.log2(f), { trail } = this;
        if (trail.length && Math.abs(cents - trail[trail.length - 1]) > 90) trail.length = 0;   // a new note
        trail.push(cents);
        if (trail.length > 24) trail.shift();
        if (trail.length > 11) {
          // It has to wander, which a chord beating against itself does not, and to be
          // always on the move, which a tune stepping from key to key is not.
          const mean = trail.reduce((a, b) => a + b) / trail.length;
          const wander = Math.sqrt(trail.reduce((a, b) => a + (b - mean) ** 2, 0) / trail.length);
          const steps = trail.slice(1).map((c, i) => Math.abs(c - trail[i])).sort((a, b) => a - b);
          alive = Math.min(step(7, 14, wander), step(1.2, 2.8, steps[steps.length >> 1]));
        }
      } else this.trail.length = 0;
      this.human += (alive - this.human) * (alive > this.human ? 0.2 : 0.012);     // in at once, out over a phrase
    }

    process(inputs, outputs) {
      const [L, R = L] = inputs[0], [voice, drums, bass, rest, choir] = outputs, n = voice[0].length;
      if (!L) return true;                           // switched off: cost nothing
      for (let i = 0; i < n; i++) {
        this.inL[this.at] = L[i]; this.inR[this.at] = R[i];
        // What a frame finishes is played over the hop that follows it.
        const j = (this.at - DELAY - HOP + RING * 2) % RING;
        const l = this.parts[0][j], r = this.parts[1][j], v = this.parts[2][j], b = this.parts[3][j], c = this.parts[4][j];
        voice[0][i] = v; bass[0][i] = b;
        drums[0][i] = l; drums[1][i] = r;
        rest[0][i] = this.inL[j] - v - l - b; rest[1][i] = this.inR[j] - v - r - b;
        // Major above, minor above, major below, minor below.
        for (let w = 0; w < 2; w++) {
          this.lean[w] += (this.major[w] - this.lean[w]) * 0.001;    // twenty milliseconds, so it never clicks
          choir[w * 2][i] = c * this.lean[w]; choir[w * 2 + 1][i] = c * (1 - this.lean[w]);
        }
        this.at = (this.at + 1) % RING;
        if (this.at % HOP === 0) this.frame();
      }
      return true;
    }
  });
}
