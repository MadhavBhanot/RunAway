<a href="https://runaway-jade.vercel.app">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="screenshot.png">
    <img src="art/walk.svg" width="100%" alt="RunAway: a pencil stick figure walks through flowers towards a sun that sinks, turns into the moon, and rises again">
  </picture>
</a>

# RunAway

He keeps walking towards the light. He never gets there.

A pencil stick figure, a field of flowers and a sky that never stops turning, drawn entirely in code, with the music of [Kaavish](https://www.youtube.com/playlist?list=PLN-LsoAwRtHPvU81LsBTyN6o9cuxLIcfs) and rain when you want it. No libraries.

**[Walk with him →](https://runaway-jade.vercel.app)**

## Put your own song around him

<img src="art/room.svg" width="100%" alt="The parts of a song as lights around his head: up is far, down is close, left and right are his ears">

Drop an audio file anywhere on the page. It plays slowed, with reverb, straight from your device: it is never uploaded.

Then press **Place the sound around him**. The song comes apart into lights, and his head is the middle of the room.

| Drag a light | and that part of the song |
|---|---|
| onto his head | sounds as it was mixed |
| left or right | moves into that ear |
| up | goes far away, into the reverb |
| down | comes close, sharp and dry |

Tap a light to switch it off. Speed, bass, reverb and choir have their own sliders. Headphones on.

### How one song becomes five

<img src="art/split.svg" width="100%" alt="One song goes in on the left and comes out as five: voice, choir, bass, drums and music">

It happens live, on the audio thread, with nothing to download. No AI model, just signal processing: steady sounds are notes, sudden ones are drums, and what is the same in both ears is the middle of the mix. It takes about 6% of one laptop core, and it leaks a little more than a model would.

The **choir** is not in your song. It is the singer's own voice, a third or a fifth higher or lower. It follows only notes that move the way a voice does, and listens to the song to choose a major or a minor third for each one.

## The world

- **A day is a little longer than a song.** Golden hour, fire, last light, blue hour, night, small hours, dawn. The sun goes down and comes back as the moon, in a different phase each night, with a milky way, falling stars and fireflies.
- **Rain changes everything.** The sky turns indigo and wine, the ground becomes water that reflects him, lightning blooms inside the clouds, and one ember stays lit at the end of the road.
- **He walks, stumbles or runs**, and leaves a long exposure behind him.
- **Your pointer is the wind.** It bends the light and the flowers.
- **The music does not have to end.** 17 Kaavish tracks, then `∞` carries on into an endless mix. `✦ Mix` starts one from any song.

## How it is drawn

Every flower and every step is drawn once, when the page loads, by a pencil and a watercolour wash written in JavaScript. From then on the graphics card plays them back.

Four WebGL2 passes make the light, the same light as [my portfolio](https://github.com/MadhavBhanot/MadhavSBhanot):

1. **Flow**: the pointer leaves a little wind behind it.
2. **Long exposure**: he and the flower heads glow and smear, like an open shutter.
3. **Field**: clouds, horizon and one fire, computed small because they are smooth.
4. **Develop**: brightness becomes colour through four stops, with the film grain in the ramp itself.

A frame is about 20 draw calls, rain included. On a slow machine it drops resolution before it drops frames. The rain you hear is synthesised too.

The pictures on this page are made of the same things: his own twelve steps, the real sky colours, and the project's hand-drawn alphabet.

## Run it

Nothing to install.

```bash
node serve.js   # http://localhost:5173
node test.js    # 394 tests
node build.js   # one self-contained file, dist/index.html (218 KB)
```

<details>
<summary><b>What is in each file</b></summary>

```text
index.html       the page and its controls
style.css        the player, the panels, the lights
serve.js         a local server, no dependencies
build.js         bakes everything into one file
test.js          394 tests: random numbers, rig, draw order, sky, sound, scene
art/             the pictures on this page
js/
  rng.js         seeded random numbers, so a world can be visited again
  geom.js        curves and boxes
  v3.js          3D vectors and the camera
  ink.js         the pencil: pressure, taper, skips
  wash.js        the watercolour: layers and bleeding edges
  paper.js       the tooth of the paper they share
  letter.js      a hand-drawn alphabet (not loaded by the page)
  flora.js       eight species of Australian grassland plants
  figure.js      the runner's skeleton, and how he walks, stumbles and runs
  scene.js       the phases of the sky, the meadow, his drawings
  stage.js       WebGL2: all four passes, the plants, the runner, the rain
  splitter.js    takes a song apart while it plays
  slowed.js      your own song: speed, bass, reverb, choir, near and far
  room.js        the lights you drag around him
  player.js      the YouTube player, endless mixes, and the sound of rain
  main.js        the main loop
```

</details>

## Thanks

To **[Kaavish](https://www.youtube.com/playlist?list=PLN-LsoAwRtHPvU81LsBTyN6o9cuxLIcfs)**, for *Faasle*, *Tere Pyaar Main*, *Nindiya Re* and the rest.

MIT License © [Madhav Bhanot](https://github.com/MadhavBhanot)
