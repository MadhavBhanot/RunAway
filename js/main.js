// ---------------------------------------------------------------------------
// Wiring: one seed in, one moving shot out.
//
// The pencil draws every sprite once, a few milliseconds per frame, while the
// dusk is already up. After that the stage does all the work on the GPU.
// ---------------------------------------------------------------------------
'use strict';

const view = document.getElementById('c');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// A driver that chokes on a shader must not take the controls and the music down with it.
function newStage() {
  try { return createStage(view, reduced); } catch (e) { console.error(e); return null; }
}

let W = 0, H = 0, SEED = 0, MODE = 'walk', RAIN = false;
let stage = newStage();
let SCN = null, next = null;          // the scene on screen, and the one being drawn
let mood = null, last = 0, grow = 0, wet = 0;

function size() {
  W = Math.max(320, window.innerWidth);
  H = Math.max(320, window.innerHeight);
  if (stage) stage.resize(W, H);
  for (const S of [SCN, next]) if (S) frameScene(S, W, H);
  // Turned on its side, a phone needs a different number of plants.
  if (SCN && Math.abs(Math.log(SCN.wide / SCN.plantedWide)) > 0.25) build(SEED);
}

function build(seed) {
  SEED = seed >>> 0;
  const R = mulberry32(SEED);
  setInkTarget(null, { grain: paperGrain(R), w: W, h: H });
  next = buildScene(R, W, H, SEED, MODE);
  mood = mood || next.mood;
}

function draw(dt) {
  if (stage) stage.render(SCN, mood, SCN ? SCN.t : 0, dt, grow, wet);
}

// The old scene keeps running while the new one is drawn in the gaps between frames.
function tick(now) {
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
  last = now;

  const t0 = performance.now();
  while (Q.length && performance.now() - t0 < 8) Q.shift()();
  if (next && !Q.length) {
    const sameWorld = SCN && SCN.seed === SEED;      // only the gait changed: nothing regrows
    if (sameWorld) { for (const k of ['t', 'travelled', 'phase', 'mood']) next[k] = SCN[k]; } else grow = 0;
    next.seed = SEED;
    SCN = next; next = null;
    if (stage) stage.load(SCN);
  }

  if (SCN) mood = melt(mood, SCN.mood, reduced ? 1 : 1 - Math.exp(-dt * 2.6));
  if (SCN && !reduced) updateScene(SCN, dt);
  grow = reduced ? 1 : Math.min(1, grow + (SCN ? dt / 1.8 : 0));
  wet += ((RAIN ? 1 : 0) - wet) * (1 - Math.exp(-dt * 2.6));
  draw(dt);
  requestAnimationFrame(tick);
}

// A phone can take the GPU back while the tab is away.
view.addEventListener('webglcontextlost', e => { e.preventDefault(); stage = SCN = null; });
view.addEventListener('webglcontextrestored', () => { stage = newStage(); size(); build(SEED); });

// ---------------------------------------------------------------------------
function seedFromUrl() {
  const v = new URLSearchParams(location.search).get('seed');
  const n = v === null ? NaN : parseInt(v, 10);
  return Number.isFinite(n) ? n >>> 0 : randSeed();
}

function go(seed, replace) {
  const u = new URL(location.href);
  u.searchParams.set('seed', String(seed >>> 0));
  history[replace ? 'replaceState' : 'pushState']({}, '', u);
  build(seed);
}

// Collapsible Actions Drawer (Draw another / Save frame)
const bActionsToggle = document.getElementById('bActionsToggle');
const uiActionsGroup = document.getElementById('ui-actions-group');
if (bActionsToggle && uiActionsGroup) {
  bActionsToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = uiActionsGroup.classList.toggle('open');
    bActionsToggle.setAttribute('aria-expanded', String(isOpen));
  });

  document.addEventListener('click', (e) => {
    if (!uiActionsGroup.contains(e.target)) {
      uiActionsGroup.classList.remove('open');
      bActionsToggle.setAttribute('aria-expanded', 'false');
    }
  });
}

document.getElementById('bNext').addEventListener('click', () => {
  if (uiActionsGroup) {
    uiActionsGroup.classList.remove('open');
    if (bActionsToggle) bActionsToggle.setAttribute('aria-expanded', 'false');
  }
  if (typeof window !== 'undefined' && typeof window.va === 'function') {
    try { window.va('event', { name: 'draw_another' }); } catch (e) {}
  }
  go(randSeed(), false);
});

document.getElementById('bSave').addEventListener('click', async () => {
  if (uiActionsGroup) {
    uiActionsGroup.classList.remove('open');
    if (bActionsToggle) bActionsToggle.setAttribute('aria-expanded', 'false');
  }
  if (typeof window !== 'undefined' && typeof window.va === 'function') {
    try { window.va('event', { name: 'save_frame' }); } catch (e) {}
  }

  const filename = 'runaway-' + SEED + '.png';
  draw(0);                                         // the canvas is only readable right after a draw

  // 1. If Web Share API with File support is available (iOS Chrome, iOS Safari, Android)
  if (navigator.share && navigator.canShare && typeof view.toBlob === 'function') {
    try {
      view.toBlob(async (blob) => {
        if (!blob) {
          fallbackDownload(filename);
          return;
        }
        try {
          const file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: 'RunAway - ' + SEED,
              text: 'RunAway frame ' + SEED
            });
            return;
          }
        } catch (err) {
          if (err.name === 'AbortError') return; // User simply closed the iOS share sheet
        }
        fallbackDownload(filename);
      }, 'image/png');
      return;
    } catch (e) {}
  }

  fallbackDownload(filename);
});

function fallbackDownload(filename) {
  try {
    draw(0);
    const dataUrl = view.toDataURL('image/png');
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (isIOS) {
      // On iOS WebKit, window.open or rendering to a tab allows direct long-press "Save to Photos"
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(`
          <!DOCTYPE html>
          <html>
            <head>
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <title>${filename}</title>
              <style>
                body { margin: 0; background: #1a1714; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; font-family: -apple-system, sans-serif; color: #fff; text-align: center; }
                img { max-width: 95vw; max-height: 85vh; border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
                p { margin-top: 14px; font-size: 14px; opacity: 0.7; }
              </style>
            </head>
            <body>
              <img src="${dataUrl}" alt="${filename}">
              <p>Touch and hold the image to save to Photos</p>
            </body>
          </html>
        `);
        return;
      }
    }

    const a = document.createElement('a');
    a.download = filename;
    a.href = dataUrl;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 200);
  } catch (err) {
    console.warn('Fallback download error:', err);
  }
}

const bRain = document.getElementById('bRain');
const rainVolBar = document.getElementById('rain-vol-bar');
const rainVolFill = document.getElementById('rain-vol-fill');
const rainVolLabel = document.getElementById('rain-vol-label');

if (bRain) {
  bRain.addEventListener('click', () => {
    RAIN = !RAIN;
    bRain.setAttribute('aria-pressed', String(RAIN));
    if (typeof window !== 'undefined' && typeof window.setRainAudio === 'function') {
      window.setRainAudio(RAIN);
    }
    if (typeof window !== 'undefined' && typeof window.va === 'function') {
      try { window.va('event', { name: 'toggle_rain', active: RAIN }); } catch (e) {}
    }
  });
}

if (rainVolBar) {
  rainVolBar.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10) || 0;
    if (rainVolFill) rainVolFill.style.width = val + '%';
    if (rainVolLabel) rainVolLabel.textContent = val + '%';
    if (typeof window !== 'undefined' && typeof window.setRainVolume === 'function') {
      window.setRainVolume(val);
    }
  });
}
for (const btn of document.querySelectorAll('#modes button')) {
  btn.addEventListener('click', () => {
    if (btn.dataset.mode === MODE) return;
    MODE = btn.dataset.mode;
    for (const b of document.querySelectorAll('#modes button')) b.setAttribute('aria-pressed', String(b === btn));
    if (typeof window !== 'undefined' && typeof window.va === 'function') {
      try { window.va('event', { name: 'change_gait', mode: MODE }); } catch (e) {}
    }
    build(SEED);                                 // same seed: same world, different gait
  });
}
window.addEventListener('popstate', () => build(seedFromUrl()));

window.addEventListener('resize', size);

size();
go(seedFromUrl(), true);
requestAnimationFrame(tick);
