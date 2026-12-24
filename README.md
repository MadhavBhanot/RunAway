# RunAway 🌾

> An endless, procedurally generated hand-drawn sketchbook animation: a pencil-drawn runner and meadow, under a turning WebGL2 sky, accompanied by the soulful music of Kaavish, infinite YouTube radio mixes, and soothing ambient rain.

![RunAway Screenshot](screenshot.png)

---

## ✨ Features

- **Pencil and Watercolor Sprites**: Every plant and every step of the run is drawn once at load with a procedural pencil and wash, then played back on the GPU.
- **A Sky in Four Shader Passes** (the same light as [the portfolio](https://github.com/MadhavBhanot/MadhavSBhanot)):
  - **Flow**: the pointer leaves a little wind behind it that bends the light and the plants.
  - **Long exposure**: the runner and the flower heads glow and smear like an open shutter.
  - **Field**: clouds, horizon and one fire, computed small because they are smooth.
  - **Develop**: brightness becomes color through a four-stop ramp, with film grain in the ramp itself.
- **The Phases of the Sky**: golden hour, fire, last light, blue hour, night, small hours and dawn turn over in about six and a half minutes, a little longer than a song. The sun sinks and comes back up as the moon, at a different phase each night, with a milky way, falling stars and fireflies.
- **Biomechanical Forward Kinematics Rig**: Realistic 3-gait motion system (`Run`, `Walk`, `Stumble`) with secondary spine, arm, and head sway dynamics.
- **Shadows Away From the Fire**: the runner and every plant cast their own drawn silhouette toward the viewer, which becomes a reflection when it rains.
- **Infinite YouTube Radio Mixes**:
  - **`∞` Endless Autoplay**: Seamlessly branches into YouTube's algorithmic endless radio mix (`RD<videoId>`) when the album completes, or at any time on demand.
  - **Track-Level Mix Launch**: Individual **`✦ Mix`** buttons next to every song in the playlist drawer to branch into a station seeded by that track.
  - **Live Dynamic Metadata**: Real-time track marquee, artist display, spinning CD artwork disk, and duration syncing directly from YouTube.
  - **One-Click Return**: Floating drawer banner to jump back to the original 17-track Kaavish album anytime.
- **Your Own Song, Slowed with Reverb**:
  - Drop an audio file anywhere, or pick one from the playlist drawer. It is streamed from the visitor's device and never uploaded.
  - Speed (0.6x to 1x, the pitch falling with it), bass, reverb and choir have their own sliders. A bright, slowly drifting plate reverb sits around it all, with the bass kept out of it.
  - **The Screen as a Room**: the song is split live into voice, choir, bass, drums and music, each a light to drag around the runner, or tap to switch off. At his head it sounds as it was mixed; left and right are his ears, up the screen goes far into the reverb, down comes close, sharp and dry. Best on headphones.
  - **Choir**: two more voices made from the singer's own, each a third or a fifth above or below (+3, +5, −3, −5) or off, each with its own light. They follow only a note that moves like a sung one, so instruments get none, and they listen to the song to choose the major or the minor third for every note.
  - The split is signal processing on the audio thread (no model, nothing to download, about 6% of one laptop core), so it leaks more than an AI separation would.

- **Web Audio API Ambient Rain Engine**:
  - Pure Web Audio API procedural synthesis generating soothing pink/brown noise rain acoustics with dynamic filtering and volume controls.
  - Zero audio focus conflicts on iOS Safari and Android Chrome, allowing music and rain to play simultaneously without interruption.
  - The sky turns indigo and wine, with one ember at the end of the road that he never reaches.
  - Standing water reflects the sky, the flowers and the runner; torn petals blow through; silent lightning blooms inside the cloud.
- **Apple-esque Glassmorphism Music Player**:
  - Embedded YouTube player streaming the complete **17-track Kaavish collection** seamlessly.
  - Spinning vinyl/CD artwork disk with authentic groove texture and radial light sheen.
  - Collapsible down to a floating **squared album artwork tile** (and click to expand).
  - Searchable glassmorphic playlist drawer with live animated audio equalizer bars.
- **Performance**:
  - Nothing is uploaded and nothing is sorted per frame: the vertex shader places every plant from the distance travelled.
  - A frame is about 20 draw calls, rain included.
  - Drops resolution, never frame rate, on slow machines.
  - Zero external frameworks, zero dependencies, 100% self-contained static web application.

---

## 🛠️ Tech Stack & Architecture

- **Rendering**: WebGL2 for every frame, Canvas 2D for drawing the sprites once.
- **Core Logic**: Vanilla JavaScript (ES6+), modular zero-dependency architecture.
- **Mathematics & Procedural Generation**:
  - `Mulberry32` deterministic PRNG for infinite seeded worlds.
  - 2D value noise for the tooth of the paper the pencil skips on.
  - `Chaikin` algorithm for smooth curve subdivision.
  - Euler forward kinematics 3D rig.
- **UI & Styling**: Vanilla CSS with hardware-accelerated glassmorphism (`backdrop-filter: blur(28px)`), custom range sliders, responsive flexbox layout, and spring-like cubic-bezier transitions.
- **Audio Architecture**:
  - YouTube IFrame API for high-fidelity music streaming and dynamic mix playlist management.
  - Web Audio API `AudioContext` multi-node procedural rain audio generator.

---

## 📁 Code Tree

```text
RunAway/
├── index.html          # Main HTML entrypoint with glassmorphic UI controls & infinity toggle
├── style.css           # Vanilla CSS: Glassmorphism panels, player capsule & responsive layouts
├── favicon.svg         # Minimalist vector stickman silhouette favicon (light/dark adaptive)
├── screenshot.png      # High-resolution screenshot of the animated scene
├── serve.js            # Zero-dependency local development HTTP server
├── build.js            # Production bundler (inlines assets into a single standalone HTML file)
├── test.js             # Automated unit test suite (394 tests covering PRNG, rig, draw order, sky, sound & scene)
└── js/                 # Modular engine source files
    ├── rng.js          # Mulberry32 deterministic PRNG and seed utilities
    ├── geom.js         # Geometry, Chaikin curve subdivision, vector math & bounding boxes
    ├── v3.js           # 3D vector operations, camera projection & field of view calculations
    ├── ink.js          # Pencil graphite simulation, pressure taper & paper grain interaction
    ├── wash.js         # Multi-layer watercolor wash accumulation & pigment edge bleeding
    ├── paper.js        # The paper's tooth, shared by pencil and wash
    ├── letter.js       # Hand-drawn stroke alphabet (not loaded by the page)
    ├── flora.js        # Procedural Australian grassland species generator (8 native botanicals)
    ├── figure.js       # Stickman biomechanical forward kinematics rig & gait animation cycles
    ├── scene.js        # The phases of the sky, the meadow, the runner's drawings & far-to-near draw order
    ├── stage.js        # WebGL2: flow, long exposure, field, develop, plants, runner & rain
    ├── splitter.js     # Takes the song apart as it plays, on the audio thread
    ├── slowed.js       # A visitor's own song: speed, bass, plate reverb, choir, near and far
    ├── room.js         # The lights you drag around the runner
    ├── player.js       # YouTube music player, infinite mix engine & Web Audio rain synthesizer
    └── main.js         # Main loop, frame draining, input wiring & canvas lifecycle
```

---

## 🎵 Shoutouts & Credits

- **Music Soundtrack**: Special thanks to **[Kaavish](https://www.youtube.com/playlist?list=PLN-LsoAwRtHPvU81LsBTyN6o9cuxLIcfs)** for their timeless melodies and acoustic arrangements (*Faasle*, *Tere Pyaar Main*, *Nindiya Re*, and more).
- **Ambient Rain Soundscape**: Ambient rain acoustics powered by the Web Audio API synthesizer.

---

## 🚀 Getting Started

### 1. Run Locally
No installation or build tools required. Simply start the local server:

```bash
node serve.js
```
Open **`http://localhost:5173`** in your browser.

### 2. Run Tests
```bash
node test.js
```

### 3. Build Standalone Bundle
```bash
node build.js
```
Generates a single self-contained file at `dist/index.html` (217 KB).

---

## 📄 License

MIT License © [Madhav Bhanot](https://github.com/MadhavBhanot)
