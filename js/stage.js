// ---------------------------------------------------------------------------
// THE STAGE
//
// The pencil draws every plant and every step of the run once. This puts them
// on the GPU and plays them back inside the same light as the portfolio:
//
//   FLOW     where the pointer has just been, as a little wind
//   LIGHT    a long exposure of the runner and the flower heads
//   FIELD    how bright the dusk is, worked out small because it is smooth
//   DEVELOP  that brightness turned into colour and film grain, full size
//
// Nothing is uploaded per frame. Where each plant stands is a function of how
// far he has run, so the vertex shader works it out.
// ---------------------------------------------------------------------------
'use strict';

const GLSL = {
  screen: `
out vec2 vUv;
void main() { vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`,

  flow: `
in vec2 vUv; out vec4 o;
uniform sampler2D uPrev;
uniform vec2 uPointer, uVelocity;
uniform float uAspect, uDecay;
void main() {
  vec2 v = texture(uPrev, vUv).xy;
  v = texture(uPrev, vUv - v * 0.012).xy * uDecay;
  vec2 d = (vUv - uPointer) * vec2(uAspect, 1.0);
  v += uVelocity * exp(-dot(d, d) * 55.0);
  o = vec4(clamp(v, -3.0, 3.0), 0.0, 1.0);
}`,

  expose: `
in vec2 vUv; out vec4 o;
uniform sampler2D uPrev, uMarks, uFlow;
uniform float uDecay, uGain, uSpread, uTime;
uniform vec2 uTexel;
void main() {
  vec2 uv = vUv - texture(uFlow, vUv).xy * 0.02 - vec2(0.0, 0.0006);
  float sum = texture(uPrev, uv).r * 0.2;
  for (int i = 0; i < 8; i++) {
    float a = uTime * 7.0 + float(i) * 0.7854, r = (i & 1) == 0 ? 1.0 : 0.5;
    sum += texture(uPrev, uv + vec2(cos(a), sin(a)) * uTexel * uSpread * r).r * 0.1;
  }
  o = vec4(sum * uDecay + texture(uMarks, vUv).a * uGain, 0.0, 0.0, 1.0);
}`,

  field: `
in vec2 vUv; out vec4 o;
uniform sampler2D uLight, uFlow;
uniform vec4 uSky;                 // fold amount, fold scale, fold warp, fire
uniform vec2 uAir, uFlash;         // stars and moon; where the lightning is and how bright
uniform vec2 uGlow;                // the fire, in units of half the height
uniform float uTime, uAspect, uHorizon, uRain;
vec2 fold(vec2 p, float warp) {
  float t = uTime * 0.11;
  for (int i = 1; i < 5; i++) {
    float k = float(i);
    p += warp / k * sin(p.yx * k * 1.25 + vec2(t * 1.3 + k * 1.7, -t + k * 2.3));
  }
  return p;
}
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0) - texture(uFlow, vUv).xy * 0.32;
  // Cloud lies flatter the nearer it is to the horizon.
  vec2 q = fold(vec2(p.x * 0.8, (p.y - uHorizon) * 1.7) * uSky.y, uSky.z);
  float folds = 0.5 + 0.5 * sin(q.x * 1.1 + q.y * 0.9);
  float up = p.y - uHorizon;
  float sky = smoothstep(-0.52, 0.10, up + 0.05 * sin(p.x * 1.7 + 0.6));
  float f = sky * (0.36 + uSky.x * (folds - 0.35) - 0.10 * up);
  vec2 g = p - uGlow;
  g.y *= g.y < 0.0 ? 1.25 : 1.0;
  // By moonlight the glow is a halo. In the rain it is an ember a long way off.
  f += uSky.w * (1.0 - 0.12 * uRain) * exp(-dot(g, g) * (4.2 + 5.0 * uAir.y + 6.5 * uRain)) * (0.45 + 0.55 * sky);
  // The milky way: a band across the sky, torn by the same cloud.
  float band = dot(p - vec2(-0.25, 0.5), normalize(vec2(0.55, 1.0)));
  f += uAir.x * (1.0 - uRain) * sky
    * (0.07 * exp(-band * band * 34.0) + 0.05 * exp(-band * band * 7.0)) * smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(q.x * 3.1 + 2.0 * sin(q.y * 4.3 + p.x * 2.0)));
  // Rain comes over in curtains, and now and then the cloud lights up from inside.
  f *= 1.0 - uRain * (0.20 + 0.16 * smoothstep(0.0, 0.9, up));
  f *= 1.0 + uRain * 0.18 * sin(p.x * 3.0 + p.y * 1.3 + uTime * 0.9 + 2.0 * sin(p.x * 1.3 - uTime * 0.35));
  vec2 s = p - vec2(uFlash.x * uAspect, uHorizon + 0.5);
  f += uFlash.y * sky * exp(-dot(s, s) * 1.6) * (0.25 + folds);
  float light = texture(uLight, vUv).r;
  o = vec4(f + 0.30 * light / (1.0 + light * 0.9), 0.0, 0.0, 1.0);
}`,

  // Shared by everything that puts colour on the screen, so it all has one grain.
  film: `
uniform vec3 uRamp[4];
uniform float uGrainTime, uPixel;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 ramp(float f) {
  f = clamp(f, 0.0, 1.0) * 3.0;
  vec3 c = mix(uRamp[0], uRamp[1], smoothstep(0.0, 1.0, f));
  c = mix(c, uRamp[2], smoothstep(1.0, 2.0, f));
  return mix(c, uRamp[3], smoothstep(2.0, 3.0, f));
}
float grain() { return hash(floor(gl_FragCoord.xy / uPixel) + uGrainTime) - 0.5; }`,

  develop: `
in vec2 vUv; out vec4 o;
uniform sampler2D uField;
uniform vec2 uSize, uGlow, uAir;
uniform vec3 uInk;
uniform float uTime, uAspect, uHorizon, uRain, uMoonAge, uRoad, uFocal;
// One layer of stars, turning about a point above the frame.
float stars(vec2 p, float size, float few) {
  float a = uTime * 0.006;
  p -= vec2(0.3, 1.5);
  p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p * size;
  vec2 cell = floor(p);
  float h = hash(cell + 17.0), k = hash(cell.yx + 53.0);
  vec2 d = (fract(p) - 0.2 - 0.6 * vec2(k, fract(h * 37.0))) / size * uSize.y * 0.5;   // in px
  float big = step(few, h) * (0.22 + 1.1 * pow(k, 6.0));
  return big * exp(-dot(d, d) / (0.45 + 2.6 * pow(k, 6.0))) * (0.75 + 0.25 * sin(uTime * (1.0 + 2.0 * k) + h * 90.0));
}
void main() {
  float n = grain(), n2 = hash(floor(gl_FragCoord.yx / uPixel) * 0.5 + 91.7 + uGrainTime) - 0.5;
  // Grain in the ramp, not only on top: that is what breaks the edges up like film.
  float f = texture(uField, vUv).r;
  vec2 p = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  float up = p.y - uHorizon;
  if (uRain > 0.01 && up < 0.0) {
    // Standing water: the sky again, upside down, in pools that come towards us as he runs.
    float z = 3.2 * uFocal / (-up * uSize.y), x = p.x * 0.5 * uSize.y / uFocal * z, y = z + uRoad;
    float pool = 0.5 + 0.28 * sin(x * 1.7 + 1.3 * sin(y * 0.9)) + 0.28 * sin(y * 1.3 + 1.6 * sin(x * 1.1 + 2.0));
    float wave = sin(y * 23.0 + 3.0 * sin(x * 4.0 + uTime * 1.7) + uTime * 2.6) / (1.0 + 0.012 * z * z);
    vec2 at = vec2(vUv.x + wave * 0.006, vUv.y - up + abs(wave) * 0.012);
    float wet = uRain * smoothstep(0.0, -0.10, up) * (0.35 + 0.60 * smoothstep(0.25, 0.75, pool)) * exp(up * 0.35);
    f = mix(f, texture(uField, at).r * 1.05, wet);
  }
  vec3 c = ramp(f + (n + n2 * 0.6) * 0.085);
  float clear = smoothstep(0.0, 0.25, up) * (1.0 - uRain);
  if (clear * uAir.x > 0.01) {
    float open = clear * uAir.x * smoothstep(0.70, 0.32, f);
    float s = 1.3 * stars(p, 14.0, 0.62) + 0.8 * stars(p + 5.0, 34.0, 0.66) + 0.5 * stars(p + 11.0, 80.0, 0.72);
    float band = dot(p - vec2(-0.25, 0.5), normalize(vec2(0.55, 1.0))) + 0.07 * sin(p.x * 5.0 + 2.0 * sin(p.y * 6.0));
    s += 1.1 * exp(-band * band * 26.0) * (stars(p + 23.0, 105.0, 0.30) + 0.8 * stars(p + 31.0, 150.0, 0.25));
    // One falls every so often.
    float beat = floor(uTime / 9.0), life = fract(uTime / 9.0) * 9.0;
    vec2 from = vec2((hash(vec2(beat, 3.0)) * 1.6 - 0.8) * uAspect, 0.55 + 0.4 * hash(vec2(beat, 8.0)));
    vec2 way = normalize(vec2(hash(vec2(beat, 5.0)) - 0.5, -0.32)), q = p - from - way * life * 1.5;
    float along = clamp(dot(q, -way), 0.0, 0.32);
    float line = length(q + way * along) * uSize.y * 0.5;
    s += exp(-line * line / 1.2) * (1.0 - along / 0.32) * smoothstep(0.0, 0.08, life) * smoothstep(0.75, 0.3, life);
    c += uInk * s * open;
  }
  if (uAir.y * clear > 0.01) {
    vec2 d = (p - uGlow) / 0.105;
    float r = length(d);
    if (r < 1.2) {
      d = mat2(0.92, 0.39, -0.39, 0.92) * d;
      float a = (uMoonAge * 2.0 - 1.0) * 2.2, edge = 0.03;
      float lit = smoothstep(-0.06, 0.14, d.x * sin(a) + sqrt(max(0.0, 1.0 - r * r)) * cos(a));
      float seas = 0.5 + 0.5 * sin(d.x * 4.1 + 2.0 * sin(d.y * 2.7 + 0.6)) * sin(d.y * 3.7 + 1.4);
      vec3 face = mix(ramp(0.72), uInk, 0.72 + 0.28 * seas) * (1.0 + n * 0.16);
      float disc = smoothstep(1.0 + edge, 1.0 - edge, r) * uAir.y * clear;
      c = mix(c, mix(c * 0.86, face, lit), disc);
    }
  }
  c += (n * 0.05 + n2 * 0.03) * (0.35 + c);
  c *= 1.0 - 0.28 * smoothstep(0.7, 1.7, length(vUv * 2.0 - 1.0));
  o = vec4(c, 1.0);
}`,

  // uPass: 0 the shadow, 1 the drawing, 2 what it gives to the long exposure
  plantVert: `
layout(location = 0) in vec4 aPlant;  // depth at the start, two random numbers, kind (grass, flower, bird)
uniform vec2 uSize, uGlow;            // screen in CSS px, the fire
uniform vec4 uTrack;                  // near, span, travelled, lap
uniform float uWide, uLane, uFocal, uEye, uHorizon, uFisheye, uTime, uGrow, uRunner, uInPath, uRain;
uniform int uPass;
uniform sampler2D uFlow;
out vec2 vUv;
out vec4 vLook;                       // alpha, warmth of the fire, haze, petals
vec4 hash4(vec3 p) {
  vec4 q = fract(p.xyzx * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
void main() {
  float z = aPlant.x - uTrack.z, lap = uTrack.w;
  if (z < uTrack.x) { z += uTrack.y; lap += 1.0; }
  // Every lap it comes round as a different plant.
  vec4 h = hash4(vec3(aPlant.yz * 977.0, lap)), k = hash4(vec3(aPlant.zy * 613.0, lap + 7.0));
  bool flower = aPlant.w == 1.0, bird = aPlant.w == 2.0;
  bool inPath = flower && k.w < uInPath;
  float x = (h.x * 2.0 - 1.0) * (inPath ? uLane * 0.7 : uWide);
  if (!inPath && !bird && abs(x) < uLane) x += sign(x) * uLane;

  float s = uFocal / z, nx = x * s / (uSize.x * 0.5);
  float far = uTrack.x + uTrack.y;
  vec2 base = vec2(uSize.x * 0.5 + x * s * (1.0 + uFisheye * nx * nx),
                   uHorizon + uEye * s + uFisheye * 46.0 * nx * nx * (1.0 - z / far));
  float tall = bird ? 0.3 + 0.2 * h.y : flower ? (0.85 + 0.7 * h.y) * (0.7 + 0.58 * h.z) : (0.45 + 0.6 * h.y) * (0.7 + 0.58 * h.z);
  float order = 0.6 * clamp((far - z) / uTrack.y, 0.0, 1.0);
  tall *= s * (1.0 + uFisheye * 0.35 * min(1.5, nx * nx)) * smoothstep(order, order + 0.4, uGrow);
  if (bird) base.y -= (2.4 + 2.2 * k.x) * s + 5.0 * sin(uTime * 0.8 + k.y * 6.3);

  // Wind, not a metronome: two slow sines drifting in and out of phase never visibly repeat.
  float gust = 0.55 + 0.45 * sin(uTime * 0.23) * sin(uTime * 0.071 + 1.7);
  float rate = 0.8 + 1.3 * k.y, phase = k.z * 6.283;
  float bend = (sin(uTime * rate + phase) * 0.7 + sin(uTime * rate * 2.3 + phase * 1.6) * 0.3) * gust * (flower ? 0.22 : 0.34);
  if (bird) bend *= 0.3;
  if (inPath) bend += exp(-pow(z - uRunner, 2.0) / 0.35) * 0.7 * sign(x);   // he shoves it aside
  bend += uRain * 0.13 * (0.6 + gust) * (k.x > 0.25 ? -1.0 : 0.4);              // bowed by the rain
  bend += uFisheye * nx * 0.7 * clamp((uRunner - z) / 2.5, 0.0, 1.0);
  bend += clamp(texture(uFlow, vec2(base.x / uSize.x, 1.0 - (base.y - tall * 0.6) / uSize.y)).x, -1.0, 1.0) * 0.8;

  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 q = vec2((c.x - 0.5) * tall, -c.y * tall);
  q = mat2(cos(bend), sin(bend), -sin(bend), cos(bend)) * q;
  vec2 fire = vec2(uSize.x + uGlow.x * uSize.y, uSize.y - uGlow.y * uSize.y) * 0.5;
  // Dry, it is a shadow falling away from the light. Wet, it is a reflection, straight down.
  if (uPass == 0) q = vec2(q.x + q.y * (fire.x - base.x) / uSize.y * 0.7 * (1.0 - uRain), -q.y * mix(0.5, 0.85, uRain));
  vec2 at = base + q;

  float cell = bird ? 30.0 + floor(k.x * 6.0) : flower ? floor(k.x * 24.0) : 24.0 + floor(k.x * 6.0);
  vec2 uv = vec2(h.w < 0.5 ? c.x : 1.0 - c.x, c.y);
  vUv = (vec2(mod(cell, 8.0), floor(cell / 8.0)) + vec2(uv.x, 1.0 - uv.y) * 0.98 + 0.01) / vec2(8.0, 5.0);
  float a = clamp((far - z) / (far * 0.3), 0.0, 1.0) * smoothstep(uTrack.x, uTrack.x + 0.5, z) * (0.82 + 0.18 * k.y);
  if (inPath) a *= mix(0.3, 1.0, smoothstep(uRunner - 1.0, uRunner, z));   // never hides him
  if (bird) a *= smoothstep(0.45 * far, 0.65 * far, z) * 0.6;
  vec2 d = (at - fire) / uSize.y;
  vLook = vec4(a, exp(-dot(d, d) * 5.0), smoothstep(6.0, far, z), flower ? c.y : 0.0);
  if (uPass == 0 && bird) tall = 0.0;
  gl_Position = tall < 1.5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(at.x / uSize.x * 2.0 - 1.0, 1.0 - at.y / uSize.y * 2.0, 0.0, 1.0);
}`,

  plantFrag: `
in vec2 vUv; in vec4 vLook; out vec4 o;
uniform sampler2D uAtlas;
uniform vec3 uInk;
uniform int uPass;
uniform float uTime, uRain;
void main() {
  float ripple = uPass == 0 ? uRain * 0.0022 * sin(vUv.y * 420.0 + uTime * 4.0) : 0.0;
  vec4 t = texture(uAtlas, vUv + vec2(ripple, 0.0));
  float a = smoothstep(0.0, 0.85, t.a) * vLook.x;
  if (a < 0.01) discard;
  vec3 own = t.rgb / max(t.a, 0.001);
  float petals = smoothstep(0.35, 0.7, vLook.w);
  if (uPass == 2) { o = vec4(a * petals * 0.28); return; }
  float lum = dot(own, vec3(0.3, 0.59, 0.11));
  // Seen by the light of this dusk: its own colour is a tint on the ramp, never the other way round.
  float lit = 0.55 + 0.6 * vLook.y;
  vec3 c = mix(ramp(mix(0.02, 0.16, petals) + 1.05 * lum * lit), own * (0.45 + 0.8 * lit), mix(0.14, 0.46, petals));
  c = mix(c, uInk, petals * smoothstep(0.40, 0.90, lum) * 0.6 * lit);
  c = mix(c, ramp(0.30 + 0.45 * vLook.y), vLook.z * 0.6);
  a *= mix(1.0, 0.92, petals);
  c *= 1.0 - 0.38 * uRain * (1.0 - vLook.y);
  c += uRain * petals * own * own * 0.30;                                      // wet colour is deeper colour
  if (uPass == 0) { a *= mix(0.5, 0.34, uRain); o = vec4(mix(uRamp[0] * 0.3, c * 0.8, uRain) * a, a); return; }
  c += grain() * 0.13 * (0.35 + c);
  o = vec4(c * a, a);
}`,

  runnerVert: `
uniform vec2 uSize, uFoot, uFrame;    // screen, where he stands, how big a drawing is
uniform vec2 uGlow;
uniform float uRain;
uniform int uPass;
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 q = (vUv - vec2(0.52, 0.84)) * uFrame;
  if (uPass == 0) q = vec2(q.x + q.y * uGlow.x * 0.35 * (1.0 - uRain), -q.y * mix(0.62, 0.92, uRain));
  vec2 at = uFoot + q;
  gl_Position = vec4(at.x / uSize.x * 2.0 - 1.0, 1.0 - at.y / uSize.y * 2.0, 0.0, 1.0);
}`,

  runnerFrag: `
precision highp sampler2DArray;
in vec2 vUv; out vec4 o;
uniform sampler2DArray uFrames;
uniform float uStep, uAlpha, uTime, uRain;
uniform vec3 uInk;
uniform int uPass;
void main() {
  float ripple = uPass == 0 ? uRain * (0.006 * sin(vUv.y * 70.0 + uTime * 4.0) + 0.004 * sin(vUv.y * 31.0 - uTime * 2.3)) : 0.0;
  float a = smoothstep(0.0, 0.7, texture(uFrames, vec3(vUv.x + ripple, vUv.y, uStep)).r) * uAlpha;
  if (a < 0.01) discard;
  if (uPass == 0) { a *= 0.6; o = vec4(mix(uRamp[0] * 0.3, uInk * 0.8, uRain) * a, a); return; }
  if (uPass == 2) { o = vec4(a); return; }
  o = vec4((uInk + grain() * 0.1) * a, a);
}`,

  // Two thirds of these fall; the rest are rings where a drop has landed.
  rainVert: `
uniform vec2 uSize, uGlow;
uniform float uTime, uHorizon;
out vec2 vAt;
out float vA, vWarm;
flat out int vRing;
float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
void main() {
  float i = float(gl_InstanceID), u = uSize.y / 1080.0;
  float a = h1(i + 1.3), b = h1(i * 1.7 + 71.1), d = h1(i * 2.3 + 191.7);
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vRing = int(gl_InstanceID % 3 == 0);
  vec2 at;
  if (vRing == 1) {
    float beat = uTime * (1.2 + d) + a * 9.0, life = fract(beat), depth = h1(i + floor(beat) * 13.0);
    float r = mix(3.0, 17.0, depth) * u * life;
    at = vec2(h1(i * 3.1 + floor(beat) * 7.0) * uSize.x, mix(uHorizon + 12.0, uSize.y, depth)) + vAt * vec2(r, r * 0.32);
    vA = (1.0 - life) * 0.5;
  } else {
    float near = d * d * d, slant = 0.16 + 0.07 * sin(uTime * 0.21) + 0.04 * sin(uTime * 0.53);
    float len = mix(24.0, 210.0, near) * u, fall = uSize.y + len * 2.0;
    float y = fract(uTime * mix(1200.0, 2700.0, d) * u / fall + a) * fall - len;
    at = vec2(b * 1.4 * uSize.x - slant * y, y) + vec2(vAt.x * mix(0.6, 1.9, near) - vAt.y * slant * 0.5 * len, vAt.y * 0.5 * len);
    vA = mix(0.16, 0.42, d) * mix(1.0, 0.55, near);
  }
  vec2 w = (at - vec2(uSize.x + uGlow.x * uSize.y, uSize.y - uGlow.y * uSize.y) * 0.5) / uSize.y;
  vWarm = exp(-dot(w, w) * 7.0);
  gl_Position = vec4(at.x / uSize.x * 2.0 - 1.0, 1.0 - at.y / uSize.y * 2.0, 0.0, 1.0);
}`,

  rainFrag: `
in vec2 vAt; in float vA, vWarm; flat in int vRing; out vec4 o;
uniform vec3 uInk;
uniform float uRain;
void main() {
  float r = length(vAt);
  float a = vA * uRain * (vRing == 1 ? smoothstep(0.55, 0.85, r) * smoothstep(1.0, 0.9, r) : 0.5 + 0.5 * vAt.y);
  // Each drop carries the light it falls through.
  vec3 c = mix(mix(uInk, ramp(0.5), 0.35), ramp(1.0) * 1.15, vWarm);
  o = vec4(c * a * (1.0 + vWarm), a);
}`,

  // Small things in the air: fireflies on a clear night, torn petals in the rain.
  moteVert: `
uniform vec2 uSize;
uniform vec4 uTrack;
uniform float uTime, uFocal, uEye, uHorizon, uWide, uPetals;
out vec2 vAt;
out vec2 vLife;                       // brightness, which petal
float h1(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
void main() {
  float i = float(gl_InstanceID), a = h1(i + 3.7), b = h1(i * 1.9 + 41.0), c = h1(i * 2.7 + 87.0);
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float reach = 14.0, z = 1.8 + fract(a - uTrack.z / uTrack.y * 2.0) * reach, s = uFocal / z;
  float t = uTime * (0.4 + 0.5 * c) + i;
  vec3 at = uPetals > 0.5
    ? vec3((fract(b - uTime * (0.05 + 0.06 * c)) * 2.0 - 1.0) * uWide * 0.8, 0.2 + 2.4 * fract(c * 7.0 - uTime * 0.09) + 0.2 * sin(t * 2.0), 0.0)
    : vec3((b * 2.0 - 1.0) * uWide * 0.6 + 0.5 * sin(t), 0.35 + 1.3 * c + 0.25 * sin(t * 1.7 + a * 6.0), 0.0);
  float turn = t * 2.4;
  vec2 q = vAt * (uPetals > 0.5 ? vec2(0.055, 0.03 * (0.35 + abs(sin(t * 1.9)))) : vec2(0.075)) * s;
  q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q;
  vec2 px = vec2(uSize.x * 0.5 + at.x * s, uHorizon + (uEye - at.y) * s) + q;
  float seen = smoothstep(1.8, 2.8, z) * smoothstep(1.8 + reach, 1.0 + reach * 0.7, z);
  vLife = vec2(seen * (uPetals > 0.5 ? 1.0 : pow(0.5 + 0.5 * sin(uTime * (0.7 + c) + a * 40.0), 3.0)), c);
  gl_Position = vec4(px.x / uSize.x * 2.0 - 1.0, 1.0 - px.y / uSize.y * 2.0, 0.0, 1.0);
}`,

  moteFrag: `
in vec2 vAt, vLife; out vec4 o;
uniform vec3 uInk;
uniform float uPetals, uMotes;
uniform int uPass;
void main() {
  float r = dot(vAt, vAt);
  if (uPetals > 0.5) {
    float a = smoothstep(1.0, 0.7, r) * vLife.x * uMotes * 0.9;
    o = vec4(mix(ramp(0.62), uInk, vLife.y * 0.6) * (0.8 + 0.3 * vAt.x) * a, a);
    return;
  }
  float a = (exp(-r * 40.0) + 0.22 * exp(-r * 5.0) * (1.0 - r)) * step(r, 1.0) * vLife.x * uMotes;
  o = uPass == 2 ? vec4(a) : vec4(vec3(1.0, 0.86, 0.42) * a, 0.0);              // light, so it only adds
}`
};

// Indigo, wine, and an ember: what the sky turns to when it rains.
const RAIN_RAMP = ['#05030f', '#2a1f8f', '#b8245f', '#ff8a56'].map(hexRgb);
const RAIN_DROPS = 900, FIREFLIES = 70, PETALS = 60;

// Lightning far off and silent: one slow bloom inside the cloud, never a strobe.
// Returns where it is, -1 to 1 across the screen, and how bright.
function lightning(t) {
  const beat = Math.floor(t / 13), R = mulberry32(beat * 7919 + 11);
  const x = R() * 1.6 - 0.8, since = t - beat * 13 - 2 - R() * 8;
  return [x, since < 0 ? 0 : (0.35 + 0.25 * R()) * Math.min(1, since / 0.18) * Math.exp(-since * 1.5)];
}

// Returns null when the browser has no WebGL2; the page keeps its CSS dusk.
function createStage(canvas, still) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const canFloat = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');

  const program = (vert, frag) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, GLSL.film + frag]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + src);
      gl.compileShader(sh);
      gl.attachShader(p, sh);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s)).join('\n') + gl.getProgramInfoLog(p));
    const at = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const u = gl.getActiveUniform(p, i);
      at[u.name] = { loc: gl.getUniformLocation(p, u.name), type: u.type };
    }
    return { p, at };
  };
  const P = {
    flow: program(GLSL.screen, GLSL.flow),
    expose: program(GLSL.screen, GLSL.expose),
    field: program(GLSL.screen, GLSL.field),
    develop: program(GLSL.screen, GLSL.develop),
    plant: program(GLSL.plantVert, GLSL.plantFrag),
    runner: program(GLSL.runnerVert, GLSL.runnerFrag),
    rain: program(GLSL.rainVert, GLSL.rainFrag),
    mote: program(GLSL.moteVert, GLSL.moteFrag)
  };

  // Use a program and set what it has. Anything it does not declare is ignored.
  const use = (prog, values) => {
    gl.useProgram(prog.p);
    let unit = 0;
    for (const name in values) {
      const u = prog.at[name], v = values[name];
      if (!u) continue;
      if (u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_2D_ARRAY) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(u.type === gl.SAMPLER_2D ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY, v);
        gl.uniform1i(u.loc, unit++);
      } else if (u.type === gl.INT) gl.uniform1i(u.loc, v);
      else if (u.type === gl.FLOAT) gl.uniform1f(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else gl.uniform4fv(u.loc, v);
    }
  };
  const smoothTexture = (target, min) => {
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  const target = () => ({ tex: gl.createTexture(), fb: gl.createFramebuffer(), w: 0, h: 0 });
  const setSize = (t, w, h) => {
    t.w = w; t.h = h;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    if (canFloat) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    smoothTexture(gl.TEXTURE_2D, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  };
  const into = t => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null);
    gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height);
  };
  const fill = () => { gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3); };

  let flow = [target(), target()], light = [target(), target()];
  const marks = target(), field = target();
  flow.forEach(t => setSize(t, 96, 54));

  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const plants = gl.createBuffer(), atlas = gl.createTexture();
  gl.bindBuffer(gl.ARRAY_BUFFER, plants);
  gl.vertexAttribDivisor(0, 1);
  let frames = null;

  let W = 1, H = 1, ratio = Math.min(1.5, window.devicePixelRatio || 1), slow = 0, seen = 0;
  function resize(w, h) {
    W = w; H = h;
    canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio);
    const lh = 180, lw = Math.max(64, Math.round(lh * W / H));
    light.concat(marks).forEach(t => setSize(t, lw, lh));
    setSize(field, lw * 2, lh * 2);
  }

  // Hand over a finished set of drawings.
  function load(S) {
    gl.bindBuffer(gl.ARRAY_BUFFER, plants);
    gl.bufferData(gl.ARRAY_BUFFER, S.plants, gl.STATIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, S.atlas);
    gl.generateMipmap(gl.TEXTURE_2D);
    smoothTexture(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR);

    gl.deleteTexture(frames);
    frames = gl.createTexture();
    const { width, height } = S.frames[0];
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, frames);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, width, height, S.frames.length);
    // He is drawn in white and premultiplied, so one channel holds the whole drawing.
    S.frames.forEach((cv, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, width, height, 1, gl.RED, gl.UNSIGNED_BYTE, cv));
    smoothTexture(gl.TEXTURE_2D_ARRAY, gl.LINEAR);
  }

  const pointer = { x: 0.5, y: 0.5, px: 0.5, py: 0.5 };
  if (!still) window.addEventListener('pointermove', e => {
    pointer.x = e.clientX / window.innerWidth; pointer.y = 1 - e.clientY / window.innerHeight;
  }, { passive: true });

  // S is null until the first set of drawings is ready: the dusk is there from the start.
  function render(S, mood, time, dt, grow, rain) {
    const f60 = Math.min(3, dt * 60), aspect = W / H;
    const mix3 = (a, b) => a.map((v, i) => lerp(v, b[i], rain * 0.82));
    const horizon = 1 - 2 * HORIZON;
    const ramp = [].concat(...mood.ramp.map((c, i) => mix3(c, RAIN_RAMP[i])));
    // Whatever the hour, in the rain the light goes down to the end of the road and stays there.
    const inFrame = clamp(mood.glow[0], -0.35 * aspect, 0.35 * aspect);
    const glow = [lerp(inFrame, inFrame * 0.25, rain), horizon + lerp(mood.glow[1], 0.05, rain)];
    const sky = mood.sky.map((v, i) => i === 3 ? lerp(v, Math.max(v, 0.72), rain) : v);
    const common = {
      'uRamp[0]': ramp, uInk: mood.ink, uGlow: glow, uSize: [W, H], uTime: time, uRain: rain, uAspect: aspect,
      uAir: mood.air.map(v => v * (1 - rain)), uFlash: lightning(time).map((v, i) => i ? v * rain : v), uFocal: S ? S.focal : H,
      uMoonAge: S ? (S.moonAge + Math.floor(S.phase / PHASES.length) * 0.13) % 1 : 0,   // a different moon every night
      uRoad: S ? S.travelled % (200 * Math.PI) : 0,   // the pools repeat on whole hundredths, so this never shows
      uGrainTime: still ? 0 : Math.floor(time * 14) % 61, uPixel: Math.max(1, ratio)
    };

    let vx = (pointer.x - pointer.px) * 6, vy = (pointer.y - pointer.py) * 6;
    const v = Math.hypot(vx, vy), hold = v > 0.42 ? 0.42 / v : 1;
    pointer.px = pointer.x; pointer.py = pointer.y;
    into(flow[1]);
    use(P.flow, { uPrev: flow[0].tex, uPointer: [pointer.x, pointer.y], uVelocity: [vx * hold, vy * hold], uAspect: aspect, uDecay: Math.pow(0.95, f60) });
    fill();
    flow.reverse();
    common.uFlow = flow[0].tex;

    let behind = [], front = [];
    if (S) {
      [behind, front] = drawOrder(S.plants, S.near, S.span, S.travelled % S.span, S.zRunner);
      const stand = S.focal / S.zRunner, drawing = FIGURE_M * stand * FRAME_BOX;
      Object.assign(common, {
        uAtlas: atlas, uTrack: [S.near, S.span, S.travelled % S.span, Math.floor(S.travelled / S.span) % 512],
        uWide: S.wide, uLane: LANE, uFocal: S.focal, uEye: S.camY, uHorizon: HORIZON * H, uFisheye: S.fisheyeK,
        uGrow: grow, uRunner: S.zRunner, uInPath: S.inPath,
        uFrames: frames, uStep: Math.floor(S.gaitPhase) % S.frames.length, uAlpha: smooth(clamp(grow * 2, 0, 1)),
        uFoot: [W / 2, HORIZON * H + S.camY * stand], uFrame: [drawing, drawing]
      });
    }
    const drawPlants = (ranges, pass) => {
      if (!ranges.length) return;
      use(P.plant, Object.assign(common, { uPass: pass }));
      gl.enable(gl.BLEND);
      gl.bindBuffer(gl.ARRAY_BUFFER, plants);
      gl.enableVertexAttribArray(0);
      for (const [from, to] of ranges) {
        gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, from * 16);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, to - from);
      }
      gl.disableVertexAttribArray(0);
    };
    const drawMotes = (petals, amount, pass) => {
      if (!S || amount < 0.01) return;
      use(P.mote, Object.assign(common, { uPetals: petals ? 1 : 0, uMotes: amount * grow, uPass: pass }));
      gl.enable(gl.BLEND);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, petals ? PETALS : FIREFLIES);
    };
    const night = smooth(clamp((mood.air[0] - 0.4) / 0.5, 0, 1)) * (1 - rain);
    const drawRunner = pass => {
      if (!S) return;
      use(P.runner, Object.assign(common, { uPass: pass }));
      gl.enable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    // Everything that glows, small, for the long exposure
    into(marks);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawPlants(behind.concat(front), 2);
    drawRunner(2);
    drawMotes(false, night, 2);

    const decay = Math.pow(0.945, f60);
    into(light[1]);
    use(P.expose, {
      uPrev: light[0].tex, uMarks: marks.tex, uFlow: flow[0].tex, uTime: time, uTexel: [1 / marks.w, 1 / marks.h],
      uDecay: decay, uGain: (1 - decay) * 3.4, uSpread: 3.4 * Math.sqrt(f60)
    });
    fill();
    light.reverse();

    into(field);
    use(P.field, Object.assign({}, common, { uLight: light[0].tex, uSky: sky, uHorizon: horizon }));
    fill();

    into(null);
    use(P.develop, Object.assign({}, common, { uField: field.tex, uHorizon: horizon }));
    fill();
    drawPlants(behind.concat(front), 0);
    drawRunner(0);
    drawPlants(behind, 1);
    drawRunner(1);
    drawPlants(front, 1);
    drawMotes(false, night, 1);
    drawMotes(true, rain, 1);
    if (rain > 0.01) {
      use(P.rain, Object.assign({}, common, { uHorizon: HORIZON * H }));
      gl.enable(gl.BLEND);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, RAIN_DROPS);
    }

    // Slow machine: trade sharpness for smoothness, never the other way round.
    if (++seen > 90 && dt > 0.024 && document.hasFocus()) slow++; else slow = Math.max(0, slow - 1);
    if (slow > 45 && ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.75); slow = seen = 0; resize(W, H); }
  }

  return { resize, load, render };
}
