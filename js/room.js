// ---------------------------------------------------------------------------
// The screen as a room: one light for each part of the song, dragged to where it
// should sound from, and tapped to switch it off. His head is the middle of it.
// ---------------------------------------------------------------------------
'use strict';

function createRoom(deck) {
  const room = document.createElement('div');
  const controls = document.getElementById('sound-control');
  room.id = 'room';
  room.hidden = true;
  PARTS.forEach((part, i) => {
    const light = document.createElement('button');
    const side = ['', 'left ', 'right '][(part.ear ?? -1) + 1], number = part.voice === undefined ? '' : ' ' + (part.voice + 1);
    let at = part.at, grab = null, dragged = false;
    light.type = 'button';
    light.className = 'part part-' + part.name;
    light.textContent = part.name + number + (side && ' ' + side[0].toUpperCase());
    light.title = 'Drag to place it, tap to switch it off';
    light.setAttribute('aria-label', side + part.name + number + '. Arrow keys move it: up is far, down is close.');
    light.setAttribute('aria-pressed', 'true');

    const show = () => {
      const { near } = heard(part, at);
      light.style.left = at[0] * 100 + '%';
      light.style.top = at[1] * 100 + '%';
      light.style.transform = `scale(${1 + 0.35 * near})`;        // far is small, close is big
    };
    const move = (x, y) => {
      const c = controls.getBoundingClientRect();
      x = clamp(x, 0.08, 0.92);
      const top = x * innerWidth > c.left - 40 ? (c.bottom + 26) / innerHeight : 0.1;     // never lost behind them
      at = [x, clamp(y, top, 0.8)];
      show();
      deck.place(i, at);
    };
    light.addEventListener('pointerdown', e => {
      light.setPointerCapture(e.pointerId);
      grab = [e.clientX, e.clientY, ...at];
      dragged = false;
    });
    light.addEventListener('pointermove', e => {
      if (!grab) return;
      const dx = e.clientX - grab[0], dy = e.clientY - grab[1];
      dragged = dragged || Math.hypot(dx, dy) > 6;                // a finger never holds quite still
      if (dragged) move(grab[2] + dx / innerWidth, grab[3] + dy / innerHeight);
    });
    light.addEventListener('lostpointercapture', () => { grab = null; });
    light.addEventListener('click', () => {
      if (dragged) { dragged = false; return; }
      const on = light.getAttribute('aria-pressed') !== 'true';
      light.setAttribute('aria-pressed', String(on));
      deck.setLight(i, on);
    });
    light.addEventListener('keydown', e => {
      if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();  // here they press the light, elsewhere they play
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!way) return;
      e.preventDefault();
      e.stopPropagation();
      move(at[0] + way[0] * 0.03, at[1] + way[1] * 0.03);
    });
    show();
    room.appendChild(light);
  });
  document.body.appendChild(room);
  return room;
}
