// ---------------------------------------------------------------------------
// A visitor's own song, slowed with reverb, live. The file is played straight
// from their device: it is never uploaded, and never read whole into memory.
//
//   song → bass boost → taken apart → voice, choir 1 2, bass, drums L R, music L R
//        ┬→ put back as it was mixed ─────┬→ limit → out
//        ├→ or each where its light is ────┤
//        └→ low cut → plate reverb ───────┘
//
// The bass never goes into the reverb. That is what keeps it deep and not muddy.
// ---------------------------------------------------------------------------
'use strict';

const SLOWED = 0.85;

// One light for each part. `ear` is the side it was mixed on, if it has one, and
// `at` is where it starts, as fractions of the screen.
const PARTS = [
  { name: 'voice', at: [0.50, 0.40] },
  { name: 'bass',  at: [0.50, 0.64] },
  { name: 'drums', ear: 0, at: [0.25, 0.54] },
  { name: 'drums', ear: 1, at: [0.75, 0.54] },
  { name: 'music', ear: 0, at: [0.20, 0.40] },
  { name: 'music', ear: 1, at: [0.80, 0.40] },
  { name: 'choir', voice: 0, at: [0.30, 0.31] },
  { name: 'choir', voice: 1, at: [0.70, 0.31] }
];
// What a choir voice can sing, against the voice: a third or a fifth, up or down. Semitones,
// then the splitter's choir channels to take: a third is major or minor, note by note.
const HARMONIES = { 3: [[4, 0], [3, 1]], 5: [[7, 0, 1]], '-3': [[-4, 2], [-3, 3]], '-5': [[-7, 0, 1]] };
const HEAD = [0.5, 0.4];                                         // the runner's, on any screen

// What a part sounds like from where its light is. At his head it is as it was mixed.
// To the left it is in the left ear. Down the screen it comes close: louder, sharper,
// dry. Up the screen it goes far: quiet, dull, and more and more only the reverb of it.
function heard(part, [x, y]) {
  const sided = part.ear !== undefined;
  const pan = clamp((x - HEAD[0]) / 0.3, -1, 1);
  const near = y > HEAD[1] ? clamp((y - HEAD[1]) / 0.4, 0, 1) : -clamp((HEAD[1] - y) / 0.3, 0, 1);
  const close = Math.max(0, near), far = Math.max(0, -near);
  return {
    near, pan,
    // One ear alone has to do the work of two.
    gain: 10 ** ((5 * close - 15 * far) / 20) * (sided ? 1 : lerp(1, 0.71, Math.abs(pan))),
    sharp: 7 * close - 20 * far,
    send: (1 - close) * (1 + 1.4 * far) * (sided ? 0.71 : 1)
  };
}

// A plate: dense from the first moment, bright, and slow to die, its highs a
// little sooner than the rest. One array per ear, never alike.
function plateImpulse(rate, seconds, R) {
  const gap = Math.round(rate * 0.012), n = Math.round(rate * seconds), rise = rate * 0.004;
  return [0, 1].map(() => {
    const ear = new Float32Array(n);
    let low = 0;
    for (let i = gap; i < n; i++) {
      const u = (i - gap) / (n - gap);
      low += ((R() * 2 - 1) - low) * lerp(0.9, 0.3, Math.sqrt(u));
      ear[i] = low * Math.exp(-6.9 * u) * (1 - u) * Math.min(1, (i - gap) / rise);
    }
    return ear;
  });
}

// Shifts the pitch, live: two tape heads run fast or slow over the last moment of
// sound, and each fades out as it jumps back. Channels: head, fade, head, fade.
function pitchHeads(rate, seconds, ratio) {
  const n = Math.round(rate * seconds / Math.abs(ratio - 1));
  return [0, 0.5].flatMap(offset => {
    const head = new Float32Array(n), fade = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = (i / n + offset) % 1;
      head[i] = (ratio > 1 ? 1 - u : u) * seconds; fade[i] = Math.sin(Math.PI * u) ** 2;
    }
    return [head, fade];
  });
}

// Straight through until it is nearly full, then a curve that never quite reaches 1.
function softCeiling() {
  return Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1, a = Math.abs(x), knee = 0.75;
    return Math.sign(x) * (a < knee ? a : knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
  });
}

// Answers to the same calls as the YouTube player, in seconds as they are heard.
class SlowedDeck {
  constructor(ctx) {
    this.ctx = ctx;
    this.surround = false;
    this.spots = PARTS.map(part => part.at);
    this.off = PARTS.map(() => false);
    const el = this.el = new Audio();
    el.loop = true;
    // Like a record turned by hand: the pitch falls with the speed.
    el.preservesPitch = el.webkitPreservesPitch = el.mozPreservesPitch = false;
    this.setSpeed(SLOWED);

    this.trim = this.gain(1);
    this.low = this.filter('lowshelf', 95);
    this.mud = this.filter('peaking', 260, { Q: 0.9 });
    this.setBass(50);
    const rumble = this.filter('highpass', 30);                  // nobody hears it, and it eats the headroom
    this.song = ctx.createMediaElementSource(el).connect(rumble).connect(this.trim).connect(this.low).connect(this.mud);

    this.whole = this.gain(1);                                   // everything, as it was mixed
    this.flat = this.gain(1);
    this.placed = this.gain(0);
    this.choir = [this.gain(0), this.gain(0)];
    this.sings = [3, 5];
    this.setChoir(35);
    this.wet = this.gain(0);
    this.setReverb(40);
    this.out = this.gain(0);
    const limit = new DynamicsCompressorNode(ctx, { threshold: -9, knee: 6, ratio: 14, attack: 0.002, release: 0.18 });
    // Whatever still gets past the limiter is rounded off, never cut.
    const round = new WaveShaperNode(ctx, { curve: softCeiling(), oversample: '2x' });
    this.song.connect(this.whole).connect(this.flat).connect(limit);
    this.placed.connect(limit);
    limit.connect(this.gain(0.8)).connect(round).connect(this.out).connect(ctx.destination);

    // The shimmer is in the highs, and in two slow drifts of a few cents that keep
    // the plate from ever ringing on one note. Nothing in it is a new pitch.
    this.send = this.gain(1);                                    // as it was mixed
    this.around = this.gain(0);                                  // or each part by its distance, in both ears
    const cut = this.filter('highpass', 240), wide = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.whole.connect(this.send).connect(cut);
    this.around.connect(cut);
    const sides = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    cut.connect(this.filter('highpass', 240, { channelCount: 2, channelCountMode: 'explicit' })).connect(sides);
    [0.47, 0.71].forEach((hz, i) => {
      const drift = new DelayNode(ctx, { maxDelayTime: 0.05, delayTime: 0.008 }), sway = new OscillatorNode(ctx, { frequency: hz });
      sway.connect(this.gain(0.0016)).connect(drift.delayTime);
      sway.start();
      sides.connect(drift, i).connect(wide, 0, i);
    });
    const plate = new ConvolverNode(ctx, { buffer: this.buffer(plateImpulse(ctx.sampleRate, 4.4, Math.random)) });
    wide.connect(plate).connect(this.filter('highshelf', 5200, { gain: 5 })).connect(this.wet).connect(limit);
  }

  gain(v) { return new GainNode(this.ctx, { gain: v }); }
  filter(type, frequency, more) { return new BiquadFilterNode(this.ctx, { type, frequency, ...more }); }
  buffer(channels) {
    const b = this.ctx.createBuffer(channels.length, channels[0].length, this.ctx.sampleRate);
    channels.forEach((c, i) => b.getChannelData(i).set(c));
    return b;
  }

  // The same sound, so many semitones up or down.
  shifted(semitones) {
    const up = this.gain(1), heads = new AudioBufferSourceNode(this.ctx, {
      buffer: this.buffer(pitchHeads(this.ctx.sampleRate, 0.075, 2 ** (semitones / 12))), loop: true });
    const each = new ChannelSplitterNode(this.ctx, { numberOfOutputs: 4 }), sum = this.gain(1);
    heads.connect(each);
    for (const i of [0, 2]) {
      const head = new DelayNode(this.ctx, { maxDelayTime: 0.2, delayTime: 0.004 }), fade = this.gain(0);
      each.connect(head.delayTime, i);
      each.connect(fade.gain, i + 1);
      up.connect(head).connect(fade).connect(sum);
    }
    heads.start();
    return [up, sum];
  }

  // From here on the song goes through its parts. Until then, or if the browser
  // has no audio worklet, it is simply played as it was mixed.
  async buildRoom() {
    // A data: address, because Chrome refuses a blob: one on file://.
    await this.ctx.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent('(' + splitterWorklet + ')()'));
    const { ctx } = this;
    const [voice, drums, bass, rest, sung] = [0, 1, 2, 3, 4];
    const split = new AudioWorkletNode(ctx, 'splitter', { numberOfOutputs: 5, outputChannelCount: [1, 2, 1, 2, 4] });
    const sides = {};
    for (const [name, from] of [['drums', drums], ['music', rest]])
      split.connect(sides[name] = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 }), from);

    const asMixed = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.parts = PARTS.map((part, i) => {
      const light = this.gain(1), sharp = this.filter('highshelf', 2600), dry = this.gain(1), pan = new StereoPannerNode(ctx);
      // In mono, so that what is far off is all around him.
      const send = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' });
      if (part.name in sides) {
        sides[part.name].connect(light, part.ear);
        light.connect(asMixed, 0, part.ear);
      } else {
        if (part.voice === undefined) split.connect(light, part.name === 'voice' ? voice : bass);
        else this.choir[part.voice].connect(light);
        (part.voice === undefined ? light : light.connect(new StereoPannerNode(ctx, { pan: part.voice ? 0.7 : -0.7 }))).connect(this.whole);
        light.channelCount = 2; light.channelCountMode = 'explicit';     // in the middle is full in both ears
      }
      light.connect(sharp).connect(dry).connect(pan).connect(this.placed);
      light.connect(send).connect(this.around);
      return { light, sharp, dry, pan, send };
    });
    asMixed.connect(this.whole);

    // The choir: the voice again, at every harmony, and each choir voice takes one of them.
    const from = new ChannelSplitterNode(ctx, { numberOfOutputs: 4 }), soft = this.choir.map(() => this.filter('lowpass', 6500));
    split.connect(from, sung);
    soft.forEach((s, i) => s.connect(this.choir[i]));
    this.takes = soft.map(() => ({}));
    for (const [harmony, shifts] of Object.entries(HARMONIES)) {
      const takes = soft.map((s, i) => { const g = this.takes[i][harmony] = this.gain(0); g.connect(s); return g; });
      for (const [semitones, ...channels] of shifts) {
        const [up, sum] = this.shifted(semitones);
        for (const c of channels) from.connect(up, c);
        takes.forEach(g => sum.connect(g));
      }
    }
    this.sings.forEach((harmony, i) => this.setHarmony(i, harmony));

    this.spots.forEach((at, i) => this.place(i, at));
    this.song.disconnect(this.whole);
    this.song.connect(split);
  }

  ease(param, v, seconds = 0.04) { param.setTargetAtTime(v, this.ctx.currentTime, seconds); }

  // Stand the parts around him, or put the song back as it was mixed.
  setSurround(on) {
    this.surround = on;
    this.ease(this.flat.gain, on ? 0 : 1);
    this.ease(this.send.gain, on ? 0 : 1);
    this.ease(this.placed.gain, on ? 1 : 0);
    this.ease(this.around.gain, on ? 1 : 0);
    this.setLights();
  }

  place(i, at) {
    this.spots[i] = at;
    const to = heard(PARTS[i], at), part = this.parts[i];
    this.ease(part.pan.pan, to.pan);
    this.ease(part.dry.gain, to.gain);
    this.ease(part.sharp.gain, to.sharp);
    this.ease(part.send.gain, to.send);
  }

  setLight(i, on) {
    this.off[i] = !on;
    this.setLights();
  }
  // With the lights out of sight, nothing stays switched off behind his back.
  setLights() {
    this.parts.forEach(({ light }, i) => this.ease(light.gain, this.surround && this.off[i] ? 0 : 1));
  }

  setSpeed(v) { this.speed = this.el.defaultPlaybackRate = this.el.playbackRate = v; }

  // 0 to 100. More weight below, and a little less of the boxy part just above it.
  setBass(v) {
    this.low.gain.value = v * 0.13;
    this.mud.gain.value = -v * 0.04;
    this.trim.gain.value = 10 ** (-v * 0.05 / 20);               // room for it, so the voice is not squashed
  }

  setReverb(v) { this.ease(this.wet.gain, v / 100); }
  setChoir(v) { for (const { gain } of this.choir) this.ease(gain, v / 100 * 1.1); }
  // One of HARMONIES, or 0 for a choir voice that does not sing.
  setHarmony(i, harmony) {
    this.sings[i] = harmony;
    if (this.takes) for (const h in HARMONIES) this.ease(this.takes[i][h].gain, +h === harmony ? 1 : 0);
  }

  load(file) {
    if (this.url) URL.revokeObjectURL(this.url);
    this.el.src = this.url = URL.createObjectURL(file);
  }

  play() {
    this.ctx.resume();
    return this.el.play();
  }
  pause() { this.el.pause(); }
  seekTo(sec) { this.el.currentTime = sec * this.speed; }
  getCurrentTime() { return this.el.currentTime / this.speed; }
  getDuration() { return (this.el.duration || 0) / this.speed; }
  setVolume(vol) { this.ease(this.out.gain, vol / 100, 0.02); }
}
