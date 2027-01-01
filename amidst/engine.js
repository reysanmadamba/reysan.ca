// Story player: turns a story (plain JSON) into a 3D animation drawn on a
// 1080x1920 canvas, captions included, so the canvas can be recorded as a video.
// It only ever reads data from the story. Nothing in it is run as code.
// Everything you see is built here in code, so there are no asset licences.

export const W = 1080;
export const H = 1920;

const SETTINGS = ['village', 'park', 'street', 'beach', 'snow', 'space', 'hallway', 'classroom', 'bedroom', 'kitchen', 'office', 'stage'];
const OUTDOOR = ['village', 'park', 'street', 'beach', 'snow'];
const SHOTS = ['wide', 'medium', 'close', 'low', 'high', 'orbit'];
const EFFECTS = ['none', 'flash', 'shake', 'confetti', 'papers', 'sparkle', 'hearts', 'smoke'];
const MOVES = ['stay', 'walk', 'run', 'jump', 'appear', 'vanish'];
const GESTURES = ['none', 'wave', 'cheer', 'point', 'shake', 'nod', 'spin', 'fall', 'dance', 'think'];
const MOODS = ['calm', 'happy', 'wow', 'sad', 'angry'];
const FACES = ['camera', 'left', 'right', 'back'];
const HAIR = ['short', 'long', 'buns', 'tall', 'cap', 'none'];
const BEARDS = ['none', 'short', 'long'];
const OUTFITS = ['shirt', 'overalls', 'dress', 'robe', 'armor', 'bare'];
const JOINTS = ['body', 'head', 'eye', 'mouth', 'tail', 'leg1', 'leg2', 'leg3', 'leg4'];
const END_HOLD = 2.2;
const FOV = 46;

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const ease = (x) => x * x * (3 - 2 * x);
const mix = (a, b, k) => a + (b - a) * k;
const num = (v, d, a, b) => (Number.isFinite(Number(v)) ? clamp(Number(v), a, b) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/* When the words in a shot are said, in seconds from the start of the shot.
   Captions, mouths and the voice script all read this, so they always agree. */
export function speech(b) {
  const out = [];
  let t = 0.25;
  for (const [who, words] of [['', b.narration], [b.speaker || 'voice', b.line]]) {
    if (!words) continue;
    const len = Math.max(0.7, words.split(' ').length * 0.4 + 0.15);
    out.push({ who, words, start: t, end: t + len });
    t += len + 0.35;
  }
  return out;
}

/* Make any story safe to play: known values only, sensible sizes. */
export function clean(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const ids = new Set();
  const cast = (Array.isArray(s.cast) ? s.cast : []).slice(0, 10).map((c, i) => {
    let id = text(c?.id, 30) || 'c' + i;
    if (ids.has(id) || id === 'all') id = 'c' + i + '_' + id;
    ids.add(id);
    return {
      id,
      name: text(c?.name, 28) || id,
      kind: pick(c?.kind, ['person', 'creature', 'prop'], 'person'),
      color1: color(c?.color1, '#e0503f'),
      color2: color(c?.color2, '#34406b'),
      skin: color(c?.skin, '#e2a87c'),
      hair: color(c?.hair, '#3a2a1a'),
      hairStyle: pick(c?.hairStyle, HAIR, 'short'),
      beard: pick(c?.beard, BEARDS, 'none'),
      outfit: pick(c?.outfit, OUTFITS, 'shirt'),
      scale: num(c?.scale, 1, 0.3, 7),
      x: num(c?.x, (i % 5) * 1.8 - 2.7, -18, 18),
      z: num(c?.z, 0, -30, 8),
      hidden: Boolean(c?.hidden),
      parts: (Array.isArray(c?.parts) ? c.parts : []).slice(0, 60).map((p) => ({
        shape: pick(p?.shape, ['box', 'ball', 'cylinder', 'cone', 'capsule'], 'box'),
        x: num(p?.x, 0, -5, 5),
        y: num(p?.y, 0.5, -1, 8),
        z: num(p?.z, 0, -5, 5),
        w: num(p?.w, 1, 0.03, 8),
        h: num(p?.h, 1, 0.03, 8),
        d: num(p?.d, 1, 0.03, 8),
        tiltX: num(p?.tiltX, 0, -180, 180),
        tiltZ: num(p?.tiltZ, 0, -180, 180),
        joint: pick(p?.joint, JOINTS, 'body'),
        color: color(p?.color, '#ffffff')
      }))
    };
  });
  let total = 0;
  const beats = [];
  for (const b of (Array.isArray(s.beats) ? s.beats : []).slice(0, 34)) {
    const narration = text(b?.narration, 110);
    const line = text(b?.line, 100);
    // A shot is never shorter than the words said in it.
    const said = speech({ narration, line }).pop();
    const seconds = Math.round(Math.max(num(b?.seconds, 3, 1.2, 12), said ? said.end + 0.25 : 0) * 10) / 10;
    if (total + seconds > 180) break;
    total += seconds;
    beats.push({
      seconds,
      shot: pick(b?.shot, SHOTS, 'wide'),
      focus: ids.has(b?.focus) ? b.focus : 'all',
      note: text(b?.note, 120),
      narration,
      speaker: ids.has(b?.speaker) ? b.speaker : '',
      line,
      effect: pick(b?.effect, EFFECTS, 'none'),
      actions: (Array.isArray(b?.actions) ? b.actions : []).filter((a) => ids.has(a?.who)).slice(0, 12).map((a) => ({
        who: a.who,
        move: pick(a.move, MOVES, 'stay'),
        x: num(a.x, 0, -18, 18),
        z: num(a.z, 0, -30, 8),
        gesture: pick(a.gesture, GESTURES, 'none'),
        mood: pick(a.mood, MOODS, 'calm'),
        face: pick(a.face, FACES, 'camera')
      }))
    });
  }
  if (!cast.length || !beats.length) throw new Error('That story came back empty. Try generating it again.');
  return {
    title: text(s.title, 60) || 'My story',
    setting: pick(s.setting, SETTINGS, 'village'),
    time: pick(s.time, ['day', 'sunset', 'night'], 'day'),
    cast,
    beats,
    endCard: text(s.endCard, 40)
  };
}

/* Where every character is during every beat. */
export function timeline(story) {
  const state = {};
  for (const c of story.cast) state[c.id] = { x: c.x, z: c.z, visible: !c.hidden, mood: 'calm', face: 'camera', fallen: false };
  let t = 0;
  return story.beats.map((b) => {
    const who = {};
    for (const c of story.cast) {
      const s = state[c.id];
      const a = b.actions.find((x) => x.who === c.id);
      const move = a ? a.move : 'stay';
      const from = { x: s.x, z: s.z };
      const moving = move === 'walk' || move === 'run' || move === 'jump';
      const to = moving || move === 'appear' ? { x: a.x, z: a.z } : { ...from };
      const wasVisible = s.visible;
      if (move === 'appear') Object.assign(from, to);
      if (move === 'appear' || moving) s.visible = true;
      // A character who walks in while hidden enters from the nearest side.
      if (!wasVisible && (move === 'walk' || move === 'run')) from.x = to.x < 0 ? -9 : 9;
      if (a && a.gesture === 'fall') s.fallen = true;
      else if (a && (a.gesture !== 'none' || moving)) s.fallen = false;
      if (a) { s.mood = a.mood; s.face = a.face; }
      who[c.id] = {
        from, to, move, mood: s.mood, face: s.face,
        gesture: a ? a.gesture : 'none',
        fallen: s.fallen,
        visible: wasVisible || s.visible
      };
      s.x = to.x; s.z = to.z;
      if (move === 'vanish') s.visible = false;
    }
    const item = { ...b, said: speech(b), t0: t, t1: t + b.seconds, who };
    t += b.seconds;
    return item;
  });
}

/* Split a caption into one or two word pieces. */
export function chunks(words) {
  const out = [];
  for (const w of words.split(' ').filter(Boolean)) {
    const last = out[out.length - 1];
    if (last && (last + ' ' + w).length <= 11 && !/[.!?,]$/.test(last)) out[out.length - 1] = last + ' ' + w;
    else out.push(w);
  }
  return out;
}

export function createPlayer(canvas, THREE) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const glCanvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.2, 900);

  let story, beats, duration, scene, actors, particles, sun, garbage = [];
  let captionStyle = 'words';
  const materials = new Map();
  const geometries = new Map();

  const keep = (x) => { garbage.push(x); return x; };
  const lin = (c) => new THREE.Color(c).convertSRGBToLinear();

  function mat(c, kind = 'soft') {
    const key = kind + c;
    if (!materials.has(key)) {
      let m;
      if (kind === 'flat') m = new THREE.MeshBasicMaterial({ color: lin(c) });
      else if (kind === 'metal') m = new THREE.MeshStandardMaterial({ color: lin(c), roughness: 0.35, metalness: 0.75 });
      else if (kind === 'water') m = new THREE.MeshStandardMaterial({ color: lin(c), roughness: 0.18, metalness: 0.2 });
      else m = new THREE.MeshStandardMaterial({ color: lin(c), roughness: 0.72, metalness: 0 });
      materials.set(key, keep(m));
    }
    return materials.get(key);
  }
  function geo(key, make) {
    if (!geometries.has(key)) geometries.set(key, keep(make()));
    return geometries.get(key);
  }

  /* Box with soft edges. */
  function rounded(w, h, d, r) {
    r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
    return geo(`r${w},${h},${d},${r}`, () => {
      const k = 3;
      const n = 2 * k + 1;
      const g = new THREE.BoxGeometry(w, h, d, n, n, n);
      const pos = g.attributes.position;
      const nor = g.attributes.normal;
      const size = [w, h, d];
      for (let i = 0; i < pos.count; i++) {
        const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        const inner = [0, 0, 0];
        for (let a = 0; a < 3; a++) {
          const half = size[a] / 2;
          const step = Math.round((p[a] + half) / (size[a] / n));
          p[a] = step <= k ? -half + r * (step / k) : half - r * ((n - step) / k);
          inner[a] = clamp(p[a], -half + r, half - r);
        }
        const v = [p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]];
        const len = Math.hypot(...v) || 1;
        pos.setXYZ(i, inner[0] + (v[0] / len) * r, inner[1] + (v[1] / len) * r, inner[2] + (v[2] / len) * r);
        nor.setXYZ(i, v[0] / len, v[1] / len, v[2] / len);
      }
      return g;
    });
  }
  /* Pill shape, total height len + 2r. */
  function capsule(r, len) {
    return geo(`c${r},${len}`, () => {
      const g = new THREE.SphereGeometry(r, 18, 15);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + (pos.getY(i) > 0 ? len / 2 : -len / 2));
      return g;
    });
  }
  const sphere = (r) => geo(`s${r}`, () => new THREE.SphereGeometry(r, 24, 18));
  const cylinder = (a, b, h, sides = 20) => geo(`y${a},${b},${h},${sides}`, () => new THREE.CylinderGeometry(a, b, h, sides));
  const cone = (r, h, sides = 20) => geo(`n${r},${h},${sides}`, () => new THREE.ConeGeometry(r, h, sides));

  function add(geometry, material, x, y, z, parent, shadow = true) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    (parent || scene).add(m);
    return m;
  }
  const box = (w, h, d, c, x, y, z, parent, r = 0.08, kind) => add(rounded(w, h, d, r), mat(c, kind), x, y, z, parent);
  const ball = (r, c, x, y, z, parent, kind) => add(sphere(r), mat(c, kind), x, y, z, parent);

  function instances(geometry, material, count, place, shadow = false) {
    const m = new THREE.InstancedMesh(geometry, material, count);
    const o = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      place(o, i);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.castShadow = shadow;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  /* ---------- painted textures ---------- */
  function painted(w, h, paint, repeat) {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    paint(cv.getContext('2d'), w, h);
    const t = keep(new THREE.CanvasTexture(cv));
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    return t;
  }
  function speckled(base, tones, repeat) {
    return painted(512, 512, (g) => {
      g.fillStyle = base; g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = tones[i % tones.length];
        g.globalAlpha = 0.25 + rnd(i) * 0.35;
        g.beginPath(); g.ellipse(rnd(i + 1) * 512, rnd(i + 2) * 512, 2 + rnd(i + 3) * 9, 2 + rnd(i + 4) * 5, rnd(i + 5) * 3, 0, 7); g.fill();
      }
    }, repeat);
  }
  function stones(gap, tones, repeat) {
    return painted(512, 512, (g) => {
      g.fillStyle = gap; g.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) {
        const i = y * 6 + x;
        const cx = x * 85 + (y % 2 ? 42 : 0) + rnd(i) * 12;
        const cy = y * 64 + rnd(i + 50) * 8;
        for (const wrapX of [0, -512]) {
          g.fillStyle = tones[i % tones.length];
          g.beginPath();
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * 6.283;
            const px = cx + wrapX + 40 + Math.cos(a) * (36 + rnd(i * 9 + k) * 6);
            const py = cy + 32 + Math.sin(a) * (25 + rnd(i * 7 + k) * 6);
            if (k) g.lineTo(px, py); else g.moveTo(px, py);
          }
          g.fill();
        }
      }
    }, repeat);
  }
  function planks(base, line, repeat) {
    return painted(512, 512, (g) => {
      g.fillStyle = base; g.fillRect(0, 0, 512, 512);
      for (let x = 0; x < 8; x++) {
        g.fillStyle = `rgba(0,0,0,${rnd(x) * 0.12})`; g.fillRect(x * 64, 0, 64, 512);
        g.fillStyle = line; g.fillRect(x * 64, 0, 4, 512); g.fillRect(x * 64, rnd(x + 9) * 500, 64, 4);
      }
    }, repeat);
  }
  function tiles(a, b, repeat) {
    return painted(128, 128, (g) => { g.fillStyle = a; g.fillRect(0, 0, 128, 128); g.fillStyle = b; g.fillRect(0, 0, 64, 64); g.fillRect(64, 64, 64, 64); }, repeat);
  }
  function flatPlane(w, d, material, x, y, z) {
    const m = add(geo(`g${w},${d}`, () => new THREE.PlaneGeometry(w, d)), material, x, y, z, null, false);
    m.rotation.x = -Math.PI / 2;
    return m;
  }
  const ground = (texture, w = 300, d = 220, y = 0, z = 0) => flatPlane(w, d, keep(new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 })), 0, y, z);

  function skyDome(top, horizon, cloud, stars) {
    const t = painted(2048, 1024, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h * 0.5);
      grad.addColorStop(0, top); grad.addColorStop(1, horizon);
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      if (cloud) {
        g.fillStyle = cloud;
        for (let i = 0; i < 520; i++) {
          g.globalAlpha = 0.035 + rnd(i + 300) * 0.09;
          g.beginPath(); g.ellipse(rnd(i) * w, h * (0.18 + rnd(i + 900) * 0.3), 30 + rnd(i + 600) * 110, 4 + rnd(i + 700) * 16, -0.12, 0, 7); g.fill();
        }
        g.globalAlpha = 1;
      }
      if (stars) for (let i = 0; i < 900; i++) { g.fillStyle = '#fff'; g.globalAlpha = rnd(i + 5); g.fillRect(rnd(i) * w, rnd(i + 1) * h * 0.55, 2, 2); }
    });
    const m = keep(new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, toneMapped: false }));
    add(geo('sky', () => new THREE.SphereGeometry(420, 48, 24)), m, 0, 0, 0, null, false).receiveShadow = false;
  }

  /* ---------- scenery pieces ---------- */
  function tree(x, z, s, leaf, fruit) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); scene.add(g);
    add(cylinder(0.22, 0.34, 2.2), mat('#7a4f2a'), 0, 1.1, 0, g);
    [[0, 3.1, 0, 1.35], [-0.9, 2.7, 0.2, 0.9], [0.95, 2.8, 0, 0.95], [0.1, 3.9, 0.1, 0.95], [0, 2.9, 0.75, 0.85]].forEach(([a, b, c, r], i) => ball(r, i % 2 ? leaf : '#4f9e3e', a, b, c, g));
    if (fruit) for (let i = 0; i < 9; i++) { const a = rnd(i + x) * 5 - 2.5; ball(0.12, '#e8552f', a * 0.5, 2.5 + rnd(i + 3 + x) * 1.6, 1.25 - Math.abs(a) * 0.18 + rnd(i) * 0.2, g); }
  }
  function pine(x, z, s, snowy) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); scene.add(g);
    add(cylinder(0.2, 0.28, 1), mat('#6b4426'), 0, 0.5, 0, g);
    [[1.5, 2, 1.6], [1.2, 1.8, 2.7], [0.85, 1.6, 3.7]].forEach(([r, h, y]) => add(cone(r, h, 12), mat('#2d6e4a'), 0, y, 0, g));
    if (snowy) add(cone(0.4, 0.6, 12), mat('#ffffff'), 0, 4.35, 0, g);
  }
  function house(x, z, turn, wallColor, roof) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = turn; scene.add(g);
    box(4.6, 3, 3.6, wallColor, 0, 1.5, 0, g, 0.12);
    [-2.25, 0, 2.25].forEach((a) => box(0.18, 3, 0.1, '#6b4426', a, 1.5, 1.84, g, 0.03));
    box(4.7, 0.18, 0.1, '#6b4426', 0, 2.9, 1.84, g, 0.03);
    box(1, 1.7, 0.12, '#7a4f2a', -1.1, 0.85, 1.86, g, 0.06);
    box(1.1, 0.95, 0.1, '#8a5a34', 1.1, 1.65, 1.84, g, 0.04);
    box(0.9, 0.75, 0.1, '#bfe3ff', 1.1, 1.65, 1.88, g, 0.04);
    box(0.08, 0.75, 0.05, '#8a5a34', 1.1, 1.65, 1.95, g, 0.02);
    const top = add(cylinder(0.01, 3.75, 2.4, 4), mat(roof), 0, 4.2, 0, g);
    top.rotation.y = Math.PI / 4;
    top.scale.set(1, 1, 0.82);
    box(0.55, 1.3, 0.55, '#9b5a4a', 1.3, 4.5, -0.3, g, 0.05);
  }
  function fence(x0, x1, z) {
    const n = Math.floor((x1 - x0) / 0.6);
    instances(rounded(0.18, 1, 0.08, 0.04), mat('#f3f1ea'), n, (o, i) => o.position.set(x0 + i * 0.6, 0.55, z), true);
    box(x1 - x0, 0.12, 0.06, '#f3f1ea', (x0 + x1) / 2, 0.75, z - 0.06, null, 0.03);
  }
  function tufts(count, xMin, xMax, zMin, zMax, avoid) {
    instances(cone(0.07, 0.55, 5), mat('#57a63a'), count, (o, i) => {
      let x = mix(xMin, xMax, rnd(i * 3));
      if (avoid && Math.abs(x) < avoid) x = (x < 0 ? -1 : 1) * (avoid + rnd(i * 3 + 7) * 5);
      o.position.set(x, 0.22, mix(zMin, zMax, rnd(i * 3 + 1)));
      o.rotation.set((rnd(i) - 0.5) * 0.5, rnd(i + 2) * 6, (rnd(i + 4) - 0.5) * 0.5);
      const s = 0.6 + rnd(i * 3 + 2) * 0.9; o.scale.set(s, s, s);
    });
  }
  function sea(c, edge) {
    flatPlane(700, 300, mat(c, 'water'), 0, 0.04, edge - 150);
    instances(rounded(4, 0.08, 0.35, 0.03), mat('#e8f6ff'), 70, (o, i) => { o.position.set((rnd(i) - 0.5) * 120, 0.08, edge - 2 - rnd(i + 80) * 90); o.scale.x = 0.4 + rnd(i + 20); });
  }
  function windowAt(x, y, sky) {
    box(3.4, 2.8, 0.2, '#ffffff', x, y, -6.2);
    box(3, 2.4, 0.2, sky, x, y, -6.1, null, 0.04, 'flat');
    box(0.12, 2.4, 0.1, '#ffffff', x, y, -5.98);
  }
  function room(floorTexture, wallColor, trim) {
    ground(floorTexture, 60, 46, 0, 12);
    box(60, 22, 0.5, wallColor, 0, 10, -6.5, null, 0.02);
    box(60, 0.6, 0.3, trim, 0, 0.3, -6.1, null, 0.04);
  }

  /* ---------- sets ---------- */
  function buildSet(name, time) {
    const night = time === 'night';
    const sunset = time === 'sunset';
    const outdoor = OUTDOOR.includes(name);
    const top = night ? '#0a1030' : sunset ? '#5a5aa8' : '#4f86d6';
    const horizon = night ? '#28356b' : sunset ? '#ffb27a' : '#cfe6f6';
    const skyColor = night ? '#1c2a5c' : sunset ? '#f7a972' : '#9fd4e8';
    if (outdoor) {
      skyDome(top, horizon, night ? '#6d7ab0' : sunset ? '#ffd9b8' : '#ffffff', night);
      scene.fog = new THREE.Fog(lin(horizon), 55, 260);
      scene.background = lin(horizon);
    } else {
      scene.background = lin(name === 'space' ? '#050614' : '#2a2740');
    }
    const grass = () => speckled(night ? '#3c6b3f' : '#6cb043', night ? ['#345e38', '#467a48'] : ['#5a9c36', '#86c957', '#4f8f30'], [60, 44]);
    switch (name) {
      case 'village': {
        ground(grass());
        ground(stones(night ? '#4a4438' : '#8d8166', night ? ['#6d685c', '#605b52', '#777064'] : ['#c9bfa8', '#b5ab95', '#d6cdb6'], [2, 12]), 7, 60, 0.02, 10);
        sea(night ? '#1d3e66' : sunset ? '#7a86b8' : '#4d93c4', -22);
        house(-10.5, -6, 0.5, '#f1e2c4', '#c79a4a');
        house(10.8, -7, -0.5, '#e9d3bd', '#5f6b86');
        house(-16, 2, 0.95, '#f3ead6', '#8c4a3c');
        house(16.5, 1, -0.95, '#efe0c0', '#c79a4a');
        fence(-14, -4.6, -2.6); fence(4.6, 14, -2.6);
        tree(-5.6, -8, 1, '#63b54a', true); tree(6, -7.5, 1.1, '#5aa845', true); tree(-13, -11, 1.3, '#63b54a');
        tree(14, -10, 1.2, '#5aa845'); pine(-18, -9, 1.9); pine(19, -12, 2.1); pine(-8, -13, 1.2);
        [[-4.4, -4], [4.5, -4.5], [-7.5, -1], [8, 0], [-4.6, 5], [4.8, 6]].forEach(([x, z], i) => { ball(0.7, '#4f9e3e', x, 0.35, z); ball(0.5, '#63b54a', x + (i % 2 ? 0.6 : -0.6), 0.25, z + 0.2); });
        tufts(900, -20, 20, -12, 18, 3.9);
        break;
      }
      case 'park':
        ground(grass());
        [[-9, -8], [-5, -11], [1, -13], [6.5, -9], [11, -7], [-13, -3], [14, -4], [-18, -14], [19, -15]].forEach(([x, z], i) => tree(x, z, 1 + rnd(i) * 0.3, i % 2 ? '#63b54a' : '#5aa845', i % 3 === 0));
        box(3.4, 0.2, 1, '#a8743f', 5, 1, -4.6); box(3.4, 0.7, 0.18, '#a8743f', 5, 1.8, -5.1); box(0.2, 1, 0.8, '#54607a', 3.6, 0.5, -4.6); box(0.2, 1, 0.8, '#54607a', 6.4, 0.5, -4.6);
        tufts(900, -20, 20, -14, 18, 2.5);
        break;
      case 'street': {
        ground(speckled('#b7b9c0', ['#a6a8b0', '#c6c8ce'], [50, 36]));
        flatPlane(200, 5, mat('#3f434f'), 0, 0.02, -6);
        for (let x = -24; x <= 24; x += 3) box(1.4, 0.04, 0.22, '#ffd23f', x, 0.05, -6);
        [[-19, 12, '#b5604f'], [-13, 9, '#c96b55'], [-7.5, 14, '#5f7fbf'], [-2, 8, '#e0b04f'], [3.5, 13, '#6aa88c'], [9, 10, '#a9699c'], [14.5, 15, '#7d8699'], [20, 11, '#d08a4c']].forEach(([x, h, c]) => {
          box(5, h, 3, c, x, h / 2, -12, null, 0.15);
          box(5.3, 0.35, 3.3, '#e9e4da', x, h + 0.1, -12, null, 0.08);
          for (let y = 2; y < h - 0.5; y += 2.2) for (let dx = -1.4; dx <= 1.4; dx += 1.4) box(0.8, 1.15, 0.1, night ? '#ffe27a' : '#bfe0ff', x + dx, y, -10.45, null, 0.05, night ? 'flat' : 'water');
        });
        break;
      }
      case 'beach': {
        ground(speckled('#ecd295', ['#dcc07f', '#f7e3ae'], [50, 36]));
        sea(night ? '#1d3e66' : '#2fa8c8', -8);
        [[-8, -4.5], [13, -6]].forEach(([x, z]) => {
          add(cylinder(0.25, 0.4, 5.4, 10), mat('#9a6a3a'), x, 2.7, z);
          for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; const leaf = box(3, 0.1, 0.8, '#3f9b52', x + Math.cos(a) * 1.3, 5.3, z + Math.sin(a) * 1.3, null, 0.04); leaf.rotation.set(0, -a, -0.3); }
        });
        add(cylinder(0.08, 0.08, 3), mat('#ffffff'), 6.5, 1.5, -4);
        add(cone(2, 0.9, 16), mat('#ff5a4e'), 6.5, 3.3, -4);
        break;
      }
      case 'snow':
        ground(speckled('#eef4ff', ['#dfe9fa', '#ffffff'], [50, 36]));
        [[-9, -7], [-5, -11], [6, -10], [10, -6], [-13, -4], [14, -3], [1.5, -14], [-19, -12], [19, -13]].forEach(([x, z], i) => pine(x, z, 1 + rnd(i) * 0.5, true));
        [[-60, 60, 34], [0, 80, 46], [58, 56, 30]].forEach(([x, w, h]) => {
          add(cone(w / 2, h, 7), mat('#7f8fb8'), x, h / 2 - 2, -150, null, false);
          add(cone(w / 7.6, h / 3.6, 7), mat('#ffffff'), x, h - 2 - h / 7.2, -149.5, null, false);
        });
        house(-11, -8, 0.5, '#c98d62', '#ffffff');
        break;
      case 'space':
        ground(speckled('#8d8f9e', ['#6f7183', '#a6a8b8', '#5d5f70'], [24, 18]), 90, 70, 0, 8);
        skyDome('#02030c', '#0d1030', null, true);
        [[-6, -3, 0.9], [5, -5, 1.3], [2, -9, 0.7], [-9, -8, 1.1], [9, 1, 0.6]].forEach(([x, z, r]) => { ball(r, '#6f7183', x, r * 0.3, z).scale.y = 0.6; });
        ball(4, '#3f8fe0', 16, 30, -60);
        break;
      case 'hallway':
        room(tiles('#e9e2d0', '#cfc6b1', [14, 11]), '#f3e3b5', '#3a6ea5');
        for (let i = -14; i <= 14; i++) {
          const x = i * 1.35;
          box(1.24, 5, 0.7, i % 2 ? '#2f9c95' : '#37aea6', x, 2.5, -6);
          for (let k = 0; k < 3; k++) box(0.6, 0.07, 0.05, '#1d5f5b', x, 4.3 - k * 0.22, -5.62, null, 0.02);
          box(0.1, 0.4, 0.1, '#dfe7ea', x + 0.36, 2.4, -5.6, null, 0.03, 'metal');
        }
        for (let x = -15; x <= 15; x += 7.5) windowAt(x, 8.6, skyColor);
        break;
      case 'classroom':
        room(planks('#c99a66', '#a97c4c', [8, 6]), '#f4ecd8', '#8a6a48');
        box(8.4, 4, 0.2, '#6b4426', 0, 4.4, -6.2);
        box(7.9, 3.5, 0.2, '#25513f', 0, 4.4, -6.1);
        [-2, -0.4, 1.4].forEach((x, i) => box(1.2 - i * 0.2, 0.1, 0.05, '#e8efe6', x, 5 - i * 0.6, -5.97, null, 0.02));
        windowAt(-7, 4.6, skyColor); windowAt(7, 4.6, skyColor);
        [-6, -3, 3, 6].forEach((x) => { box(2, 0.18, 1.3, '#a8743f', x, 1.4, -4.4); box(0.16, 1.4, 0.16, '#5c5c66', x - 0.8, 0.7, -4.4); box(0.16, 1.4, 0.16, '#5c5c66', x + 0.8, 0.7, -4.4); });
        break;
      case 'bedroom':
        room(planks('#b9885a', '#96683f', [8, 6]), night ? '#5d6aa8' : '#aebde8', '#ffffff');
        windowAt(-2.6, 5.4, skyColor);
        box(4.4, 0.9, 2.6, '#6b4426', 4.4, 0.45, -4.7, null, 0.2);
        box(4.2, 0.5, 2.5, '#ef6aa7', 4.4, 1.1, -4.7, null, 0.22);
        box(1.2, 0.35, 1.8, '#ffffff', 5.8, 1.5, -4.7, null, 0.17);
        box(0.4, 2.6, 2.6, '#6b4426', 6.7, 1.3, -4.7, null, 0.18);
        box(2, 1.8, 1.2, '#8a5a34', -6, 0.9, -5.4);
        add(cone(0.9, 0.9), mat('#ffe9a8'), -6, 2.9, -5.4);
        add(cylinder(0.08, 0.08, 0.9), mat('#6b4426'), -6, 2.2, -5.4);
        box(1.8, 2.2, 0.15, '#ffd23f', 1.6, 6, -6.2);
        break;
      case 'kitchen':
        room(tiles('#eef1f3', '#cfd9df', [16, 12]), '#ffe6c2', '#c2703e');
        for (let x = -12; x <= 12; x += 2.4) { box(2.3, 2, 1.3, '#4f8f86', x, 1, -5.6, null, 0.12); box(2.4, 0.18, 1.4, '#f4f4f4', x, 2.1, -5.6); box(2.2, 1.6, 0.8, '#5aa59a', x, 5.6, -5.9, null, 0.1); }
        box(2.4, 5, 1.5, '#e8edf0', -6, 2.5, -5.3, null, 0.25, 'metal');
        box(0.12, 1.4, 0.12, '#8a939c', -5.1, 3.2, -4.5, null, 0.05, 'metal');
        break;
      case 'office':
        room(speckled('#8d93a3', ['#858b9b', '#9ba1b0'], [12, 10]), '#dfe4ea', '#54607a');
        for (let x = -9; x <= 9; x += 6) windowAt(x, 6.4, skyColor);
        [-6, -2, 2, 6].forEach((x) => { box(2.6, 0.18, 1.4, '#a8743f', x, 1.5, -4.8); box(0.2, 1.5, 1.2, '#54607a', x - 1.1, 0.75, -4.8); box(0.2, 1.5, 1.2, '#54607a', x + 1.1, 0.75, -4.8); box(1.4, 0.9, 0.12, '#1c1f30', x, 2.3, -5); box(1.25, 0.75, 0.05, '#6fd3ff', x, 2.3, -4.9, null, 0.02, 'flat'); });
        break;
      default: /* stage */
        room(planks('#8a5a34', '#5f3c20', [10, 8]), '#3b1f4d', '#ffd23f');
        for (let i = -9; i <= 9; i++) add(capsule(0.45, 13), mat(i % 2 ? '#b3263b' : '#9a1f32'), i * 0.9 + (i < 0 ? -4.6 : 4.6), 7, -5.9);
        for (let i = -8; i <= 8; i++) add(capsule(0.5, 0.8), mat('#9a1f32'), i * 0.92, 10.4, -5.6);
        for (let x = -7; x <= 7; x += 1.75) ball(0.16, '#ffd23f', x, 0.14, -4.8, null, 'flat');
    }
    scene.add(new THREE.HemisphereLight(lin(night ? '#8fa4e8' : '#dff0ff'), lin(outdoor ? '#6f7a4c' : '#7a6a60'), night ? 0.75 : 0.95));
    sun = new THREE.DirectionalLight(lin(sunset ? '#ffb070' : night ? '#9fb6ff' : '#fff0d4'), night ? 0.8 : 1.9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(lin(sunset ? '#ff8a5c' : '#b9d8ff'), night ? 0.7 : 0.55);
    rim.position.set(-8, 10, -12);
    scene.add(rim);
  }

  /* ---------- characters ---------- */
  function person(c) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const bare = c.outfit === 'bare';
    const long = c.outfit === 'dress' || c.outfit === 'robe';
    const metal = c.outfit === 'armor' ? 'metal' : 'soft';
    const top = bare ? c.skin : c.color1;

    const legs = [-0.32, 0.32].map((x) => {
      const p = new THREE.Group(); p.position.set(x, 1.22, 0); body.add(p);
      add(capsule(0.25, 0.62), mat(long ? c.skin : c.color2, metal), 0, -0.52, 0, p);
      box(0.54, 0.3, 0.78, '#33261f', 0, -1.06, 0.1, p, 0.14);
      return p;
    });
    add(rounded(1.28, 1.34, 0.74, 0.3), mat(top, metal), 0, 1.9, 0, body);
    if (c.outfit === 'overalls') {
      box(0.84, 0.72, 0.1, c.color2, 0, 1.72, 0.36, body, 0.05);
      box(1.3, 0.34, 0.78, c.color2, 0, 1.32, 0, body, 0.16);
      [-0.34, 0.34].forEach((x) => { box(0.16, 0.62, 0.08, c.color2, x, 2.28, 0.37, body, 0.03); ball(0.06, '#ffd23f', x, 2.04, 0.43, body, 'metal'); });
    } else if (long) {
      const robe = c.outfit === 'robe';
      add(cylinder(0.56, robe ? 0.9 : 0.98, robe ? 1.45 : 0.9), mat(c.color1), 0, robe ? 0.92 : 1.2, 0, body);
      box(1.32, 0.18, 0.8, c.color2, 0, 1.66, 0, body, 0.08);
    } else {
      box(1.3, 0.2, 0.76, c.color2, 0, 1.32, 0, body, 0.08);
      if (c.outfit === 'shirt') box(0.46, 0.14, 0.1, '#ffffff', 0, 2.5, 0.34, body, 0.04);
    }
    if (c.outfit === 'armor') [-0.72, 0.72].forEach((x) => add(sphere(0.36), mat(c.color2, 'metal'), x, 2.46, 0, body).scale.set(1, 0.7, 1));
    if (bare) [-0.3, 0.3].forEach((x) => add(sphere(0.34), mat(c.skin), x, 2.22, 0.24, body).scale.set(1, 0.72, 0.6));

    const arms = [-1, 1].map((s) => {
      const p = new THREE.Group(); p.position.set(s * 0.84, 2.38, 0); body.add(p);
      add(capsule(0.22, 0.52), mat(top, metal), s * 0.02, -0.32, 0, p);
      add(capsule(0.17, 0.2), mat(c.skin), s * 0.03, -0.78, 0, p);
      ball(0.22, c.skin, s * 0.03, -1.02, 0.02, p);
      return p;
    });

    const head = new THREE.Group(); head.position.y = 3.16; body.add(head);
    add(cylinder(0.22, 0.24, 0.24), mat(c.skin), 0, -0.56, 0, head);
    add(rounded(1.16, 1.1, 1.06, 0.4), mat(c.skin), 0, 0, 0, head);
    [-0.6, 0.6].forEach((x) => ball(0.14, c.skin, x, -0.02, 0, head));
    const eyes = [-0.24, 0.24].map((x) => {
      const e = new THREE.Group(); e.position.set(x, 0.08, 0.5); head.add(e);
      add(sphere(0.15), mat('#ffffff'), 0, 0, 0, e, false).scale.set(1, 1.15, 0.5);
      add(sphere(0.082), mat('#241a14'), 0, -0.01, 0.07, e, false).scale.set(1, 1.15, 0.5);
      add(sphere(0.026), mat('#ffffff', 'flat'), 0.03, 0.04, 0.115, e, false);
      return e;
    });
    const brows = [-0.24, 0.24].map((x) => box(0.3, 0.07, 0.08, c.hair, x, 0.33, 0.54, head, 0.03));
    ball(0.085, c.skin, 0, -0.1, 0.56, head);
    const mouths = new THREE.Group(); mouths.position.set(0, -0.28, 0.54); head.add(mouths);
    const arc = geo('arc', () => new THREE.TorusGeometry(0.17, 0.035, 8, 20, Math.PI));
    const smile = add(arc, mat('#6b1f1f'), 0, 0.08, 0, mouths, false); smile.rotation.z = Math.PI;
    const frown = add(arc, mat('#6b1f1f'), 0, -0.09, 0, mouths, false);
    const flat = box(0.28, 0.06, 0.06, '#6b1f1f', 0, 0, 0, mouths, 0.025);
    const open = add(sphere(0.13), mat('#4a1214'), 0, -0.01, -0.01, mouths, false);

    const h = c.hairStyle;
    if (h !== 'none') {
      // A cap covers the top of the head, so only the hair below it is needed.
      if (h !== 'cap') box(1.26, 0.42, 1.18, c.hair, 0, 0.5, -0.03, head, 0.2);
      box(1.22, h === 'long' ? 1.75 : h === 'cap' ? 0.6 : 0.9, 0.34, c.hair, 0, h === 'long' ? -0.24 : h === 'cap' ? 0 : 0.14, -0.5, head, 0.16);
    }
    if (h === 'short') box(0.8, 0.22, 0.24, c.hair, -0.18, 0.48, 0.5, head, 0.1).rotation.z = 0.12;
    if (h === 'long') [-0.62, 0.62].forEach((x) => add(capsule(0.17, 1.15), mat(c.hair), x, -0.28, -0.08, head));
    if (h === 'buns') [-0.68, 0.68].forEach((x) => ball(0.32, c.hair, x, 0.5, -0.1, head));
    if (h === 'tall') [[-0.3, 0.92, 0.3], [0.05, 1.08, 0], [0.36, 0.9, -0.3]].forEach(([x, y, r]) => { add(cone(0.3, 0.75), mat(c.hair), x, y, 0, head).rotation.z = r; });
    if (h === 'cap') { add(geo('cap', () => new THREE.SphereGeometry(0.7, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), mat(c.color2), 0, 0.38, -0.02, head).scale.set(1, 0.85, 1); box(0.8, 0.09, 0.55, c.color2, 0, 0.42, 0.72, head, 0.04); }
    if (c.beard === 'short') { box(1.0, 0.36, 0.3, c.hair, 0, -0.5, 0.44, head, 0.16); box(0.46, 0.1, 0.12, c.hair, 0, -0.18, 0.58, head, 0.05); }
    if (c.beard === 'long') {
      add(sphere(0.5), mat(c.hair), 0, -0.98, 0.46, head).scale.set(1.04, 1.45, 0.5);
      box(1.04, 0.34, 0.3, c.hair, 0, -0.46, 0.44, head, 0.15);
      [-0.22, 0.22].forEach((x, i) => { add(capsule(0.08, 0.28), mat(c.hair), x, -0.19, 0.6, head).rotation.z = i ? -1.15 : 1.15; });
    }
    parts(c, body, { head, headY: 3.16 });

    function expression(mood, talking, blink) {
      const wow = mood === 'wow';
      eyes.forEach((e) => e.scale.set(wow ? 1.15 : 1, blink ? 0.12 : mood === 'happy' ? 0.82 : wow ? 1.2 : 1, 1));
      brows.forEach((b, i) => {
        const side = i ? 1 : -1;
        b.rotation.z = mood === 'angry' ? side * 0.38 : mood === 'sad' ? -side * 0.32 : 0;
        b.position.y = wow ? 0.4 : mood === 'angry' ? 0.29 : 0.33;
      });
      open.visible = talking || wow;
      smile.visible = !open.visible && mood === 'happy';
      frown.visible = !open.visible && (mood === 'sad' || mood === 'angry');
      flat.visible = !open.visible && mood === 'calm';
      open.scale.set(wow && !talking ? 1 : 1.25, wow && !talking ? 1.25 : 0.75, 0.4);
    }
    return { root, body, head, arms, legs, height: h === 'tall' ? 4.4 : 3.9, width: 2.3, expression };
  }

  /* Pieces described one by one: creatures, objects, and extras on people. */
  function parts(c, parent, rig = {}) {
    for (const p of c.parts) {
      const m = mat(p.color);
      let mesh;
      const at = rig.joints?.[p.joint] || (rig.head && p.joint === 'head' ? { group: rig.head, x: 0, y: rig.headY, z: 0 } : { group: parent, x: 0, y: 0, z: 0 });
      const put = (g) => add(g, m, p.x - at.x, p.y - at.y, p.z - at.z, at.group);
      if (p.shape === 'box') {
        mesh = put(rounded(p.w, p.h, p.d, Math.min(p.w, p.h, p.d) * 0.22));
      } else if (p.shape === 'capsule') {
        const r = Math.min(p.w, p.d) / 2;
        mesh = put(capsule(r, Math.max(0, p.h - 2 * r)));
        mesh.scale.set(p.w / (2 * r), 1, p.d / (2 * r));
      } else {
        mesh = put(p.shape === 'ball' ? sphere(0.5) : p.shape === 'cylinder' ? cylinder(0.5, 0.5, 1) : cone(0.5, 1));
        mesh.scale.set(p.w, p.h, p.d);
      }
      mesh.rotation.set((p.tiltX || 0) * Math.PI / 180, 0, (p.tiltZ || 0) * Math.PI / 180);
      if (rig.pieces && (p.joint === 'eye' || p.joint === 'mouth')) rig.pieces[p.joint].push({ mesh, h: mesh.scale.y });
    }
  }

  function creature(c) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    const list = c.parts.length ? c.parts : [{ shape: 'ball', joint: 'body', x: 0, y: 0.8, z: 0, w: 1.4, h: 1.4, d: 1.3, color: c.color1 }];
    // Each moving piece turns around the point where it meets the body.
    const joints = {};
    const pieces = { eye: [], mouth: [] };
    const inHead = (p) => p.joint === 'head' || p.joint === 'eye' || p.joint === 'mouth';
    const span = (ps) => {
      const low = (k, s) => Math.min(...ps.map((p) => p[k] - p[s] / 2));
      const high = (k, s) => Math.max(...ps.map((p) => p[k] + p[s] / 2));
      return { x: (low('x', 'w') + high('x', 'w')) / 2, z: (low('z', 'd') + high('z', 'd')) / 2, bottom: low('y', 'h'), top: high('y', 'h'), w: high('x', 'w') - low('x', 'w') };
    };
    const joint = (name, x, y, z) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      body.add(group);
      joints[name] = { group, x, y, z };
    };
    let face = null;
    const headParts = list.filter(inHead);
    if (headParts.some((p) => p.joint === 'head')) {
      const s = span(headParts);
      joint('head', s.x, s.bottom, s.z);
      joints.eye = joints.mouth = joints.head;
      face = { y: (s.bottom + s.top) / 2, h: s.top - s.bottom, w: s.w };
    }
    for (const name of ['leg1', 'leg2', 'leg3', 'leg4']) {
      const ps = list.filter((p) => p.joint === name);
      if (ps.length) { const s = span(ps); joint(name, s.x, s.top, s.z); }
    }
    const tail = list.filter((p) => p.joint === 'tail').sort((a, b) => Math.hypot(a.z, a.x) - Math.hypot(b.z, b.x))[0];
    if (tail) joint('tail', tail.x, tail.y, tail.z);
    parts({ parts: list }, body, { joints, pieces });
    const height = Math.max(0.6, ...list.map((p) => p.y + p.h / 2));
    const width = Math.max(0.8, ...list.map((p) => Math.abs(p.x) * 2 + p.w));
    function expression(mood, talking, blink) {
      const open = blink ? 0.12 : mood === 'wow' ? 1.18 : mood === 'happy' ? 0.85 : 1;
      pieces.eye.forEach((e) => { e.mesh.scale.y = e.h * open; });
      pieces.mouth.forEach((e) => { e.mesh.scale.y = e.h * (talking ? 2.2 : mood === 'wow' ? 1.8 : 1); });
    }
    const paws = ['leg1', 'leg2', 'leg3', 'leg4'].map((n) => joints[n]?.group);
    return { root, body, height, width, face, head: joints.head?.group, tail: joints.tail?.group, paws, expression };
  }

  /* ---------- load a story ---------- */
  function load(raw) {
    story = clean(raw);
    beats = timeline(story);
    duration = beats[beats.length - 1].t1 + (story.endCard ? END_HOLD : 0.6);
    garbage.forEach((g) => g.dispose());
    garbage = [];
    materials.clear();
    geometries.clear();
    scene = new THREE.Scene();
    buildSet(story.setting, story.time);
    actors = story.cast.map((c) => {
      const a = c.kind === 'person' ? person(c) : creature(c);
      a.c = c;
      scene.add(a.root);
      return a;
    });
    particles = Array.from({ length: 70 }, () => add(rounded(1, 1, 1, 0.12), mat('#ffffff', 'flat'), 0, 0, 0, null, false));
    draw(Math.min(1.5, duration));
    return story;
  }

  /* ---------- one frame ---------- */
  function place(a, b, local, t, index) {
    const s = b.who[a.c.id];
    const len = b.seconds;
    const moveLen = s.move === 'run' ? len * 0.55 : s.move === 'jump' ? Math.min(len, 1.1) : len * 0.85;
    const moving = s.move === 'walk' || s.move === 'run' || s.move === 'jump';
    const k = moving ? ease(seg(local, 0, moveLen)) : 1;
    const x = mix(s.from.x, s.to.x, k);
    const z = mix(s.from.z, s.to.z, k);
    const walking = (s.move === 'walk' || s.move === 'run') && local < moveLen && Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z) > 0.2;

    let pop = 1;
    if (s.move === 'appear') pop = local < 0.35 ? ease(seg(local, 0, 0.35)) * 1.12 : mix(1.12, 1, seg(local, 0.35, 0.55));
    if (s.move === 'vanish') pop = 1 - ease(seg(local, 0.2, 0.8));
    a.root.visible = s.visible && pop > 0.01;
    a.root.scale.setScalar(a.c.scale * Math.max(0.01, pop));
    a.root.position.set(x, 0, z);
    a.root.rotation.set(0, s.face === 'left' ? -1.1 : s.face === 'right' ? 1.1 : s.face === 'back' ? Math.PI : 0, 0);
    a.body.position.set(0, 0, 0);
    a.body.rotation.set(0, 0, 0);
    if (a.legs) a.legs.forEach((l) => l.rotation.set(0, 0, 0));
    if (a.arms) { a.arms[0].rotation.set(0, 0, -0.1); a.arms[1].rotation.set(0, 0, 0.1); }
    if (a.tail) a.tail.rotation.set(0, Math.sin(t * (s.mood === 'happy' ? 9 : 3) + index) * 0.3, 0);
    if (a.paws) a.paws.forEach((l) => l?.rotation.set(0, 0, 0));
    if (a.head) a.head.rotation.set(0, Math.sin(t * 0.9 + index * 2) * 0.08, 0);
    const talking = b.speaker === a.c.id && b.said.some((x) => x.who === a.c.id && local >= x.start && local < x.end) && Math.sin(local * 22) > -0.2;
    a.expression(s.mood, talking, (t + index * 1.37) % 3.4 < 0.12);

    // Giants move slowly so they feel heavy.
    const heavy = a.c.scale > 2.5;
    const phase = t * (heavy ? 4 : s.move === 'run' ? 15 : 9) + index;
    if (walking) {
      a.root.rotation.y = Math.atan2(s.to.x - s.from.x, s.to.z - s.from.z);
      const swing = Math.sin(phase) * (s.move === 'run' ? 0.95 : 0.6);
      if (a.legs) { a.legs[0].rotation.x = swing; a.legs[1].rotation.x = -swing; a.arms[0].rotation.x = -swing; a.arms[1].rotation.x = swing; }
      // Opposite corners step together, like a real four-legged walk.
      if (a.paws) a.paws.forEach((l, i) => { if (l) l.rotation.x = i === 0 || i === 3 ? swing : -swing; });
      a.body.position.y = Math.abs(Math.cos(phase)) * (a.legs || a.paws?.some(Boolean) ? 0.12 : 0.3);
    } else if (!s.fallen) {
      a.body.position.y = Math.sin(t * 2.2 + index * 1.7) * 0.03;
    }
    if (s.move === 'jump') {
      const j = Math.sin(seg(local, 0, moveLen) * Math.PI);
      a.body.position.y = j * 1.9;
      if (a.arms) { a.arms[0].rotation.z = -0.1 - j * 1.8; a.arms[1].rotation.z = 0.1 + j * 1.8; }
    }

    const slow = heavy ? 0.45 : 1;
    switch (s.gesture) {
      case 'wave':
        if (a.arms) a.arms[1].rotation.z = 2.4 + Math.sin(t * 12 * slow) * 0.4; else a.body.rotation.z = Math.sin(t * 10) * 0.18;
        break;
      case 'cheer':
        if (a.arms) { a.arms[0].rotation.z = -2.6; a.arms[1].rotation.z = 2.6; }
        a.body.position.y += Math.abs(Math.sin(t * 7 * slow)) * (heavy ? 0.06 : 0.35);
        break;
      case 'point':
        if (a.arms) a.arms[1].rotation.x = -1.55 * ease(seg(local, 0, 0.35)); else a.body.rotation.x = 0.18 * ease(seg(local, 0, 0.35));
        break;
      case 'shake':
        a.body.position.x = Math.sin(t * 38 * slow) * 0.07;
        if (a.head) a.head.rotation.y = Math.sin(t * 13 * slow) * 0.35;
        break;
      case 'nod':
        if (a.head) a.head.rotation.x = Math.abs(Math.sin(t * 7 * slow)) * 0.3; else a.body.rotation.x = Math.abs(Math.sin(t * 7)) * 0.18;
        break;
      case 'spin':
        a.root.rotation.y += ease(seg(local, 0, Math.min(len, 1.2))) * Math.PI * 4;
        break;
      case 'dance':
        a.body.rotation.y = Math.sin(t * 5) * 0.6;
        a.body.position.y += Math.abs(Math.sin(t * 8)) * 0.3;
        if (a.arms) { a.arms[0].rotation.z = -1.5 - Math.sin(t * 8); a.arms[1].rotation.z = 1.5 - Math.sin(t * 8); }
        break;
      case 'think':
        if (a.head) { a.head.rotation.z = 0.2; if (a.arms) a.arms[1].rotation.x = -2.1; } else a.body.rotation.z = 0.14;
        break;
    }
    a.down = s.fallen;
    if (s.fallen) {
      const f = s.gesture === 'fall' ? ease(seg(local, 0, 0.5)) : 1;
      a.body.rotation.z = -Math.PI / 2 * f;
      // Creatures rest on their side, not half in the floor.
      a.body.position.y = (a.legs ? 0.4 : Math.max(0.4, a.width * 0.42)) * f;
    }
  }

  const tallness = (a) => a.height * a.c.scale;

  /* Camera that always fits whoever the shot is about, near or far. */
  function aim(b, local) {
    const shown = actors.filter((a) => a.root.visible);
    const one = b.focus === 'all' ? null : shown.find((a) => a.c.id === b.focus);
    const group = one ? [one] : shown.length ? shown : actors.slice(0, 1);
    const xs = group.map((a) => a.root.position.x);
    let cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const tall = Math.max(...group.map(tallness));
    const tanV = Math.tan((FOV / 2) * Math.PI / 180);
    const tanH = tanV * W / H;
    const p = local / b.seconds;

    let lookY = tall * 0.5;
    let camY = tall * 0.3 + 2.6;
    let pad = 1.25;
    let tight = false;
    let angle = 0;
    if (b.shot === 'close') { lookY = tall * 0.76; camY = lookY + 0.2; tight = Boolean(one); pad = 1; if (one?.face) { lookY = one.face.y * one.c.scale; camY = lookY + 0.2; } }
    else if (b.shot === 'medium' || b.shot === 'orbit') { lookY = tall * 0.6; camY = lookY + 0.9; pad = 1.15; if (b.shot === 'orbit') angle = mix(-0.4, 0.4, p); }
    else if (b.shot === 'low') { lookY = tall * 0.66; camY = 0.6; pad = 1.15; }

    // Someone who has fallen over is lying down, so frame the whole of them low.
    const down = Boolean(one?.down) && b.shot !== 'wide' && b.shot !== 'high';
    if (down) { cx += Math.cos(one.root.rotation.y) * tall * 0.5; lookY = one.width * one.c.scale * 0.5; camY = lookY + 1.4; tight = false; pad = 1.1; }

    // How far back the camera must be (as a z position) to fit each character.
    let camZ = -Infinity;
    for (const a of group) {
      const halfW = tight && a.face ? a.face.w * 0.62 * a.c.scale : tight ? 1.05 * a.c.scale : down ? tall * 0.2 : (a.width * a.c.scale) / 2;
      const halfH = tight && a.face ? a.face.h * 0.95 * a.c.scale : tight ? tallness(a) * 0.36 : down ? lookY + 0.6 : Math.max(tallness(a) - lookY + 0.6, lookY + 0.4);
      const need = Math.max((Math.abs(a.root.position.x - cx) + halfW) / tanH, halfH / tanV) * pad;
      camZ = Math.max(camZ, a.root.position.z + need);
    }
    const front = Math.max(...group.map((a) => a.root.position.z));
    let d = Math.max(camZ - front, b.shot === 'wide' || b.shot === 'high' ? 13 : 3.6);
    if (b.shot === 'high') camY = lookY + d * 0.5;
    d *= 1 - 0.08 * ease(p);
    return { pos: [cx + Math.sin(angle) * d, camY, front + Math.cos(angle) * d], look: [cx, lookY, front] };
  }

  const EFFECT_COLORS = {
    confetti: ['#ff5a4e', '#ffd23f', '#2bd1ff', '#7ee081', '#ef6aa7'],
    papers: ['#ffffff', '#ffffff', '#fff3a0', '#9fe7ff'],
    sparkle: ['#ffd23f', '#fff6b0', '#ffffff'],
    hearts: ['#ff4f7b', '#ff86a6'],
    smoke: ['#d5d8e2', '#b8bccb', '#eef0f6']
  };
  function effects(b, local) {
    const list = EFFECT_COLORS[b.effect];
    const target = actors.find((a) => a.c.id === (b.focus !== 'all' ? b.focus : b.speaker)) || actors.find((a) => a.root.visible) || actors[0];
    const ox = target.root.position.x;
    const oz = target.root.position.z;
    const top = tallness(target);
    const s0 = Math.max(1, target.c.scale * 0.8);
    particles.forEach((p, i) => {
      p.visible = false;
      if (!list) return;
      p.material = mat(list[i % list.length], 'flat');
      p.geometry = b.effect === 'smoke' || b.effect === 'sparkle' ? sphere(0.5) : rounded(1, 1, 1, 0.12);
      const a = rnd(i) * Math.PI * 2;
      const r = rnd(i + 70);
      const d = local - rnd(i + 140) * 0.4;
      if (d < 0) return;
      if (b.effect === 'confetti' || b.effect === 'papers') {
        const vy = (4 + rnd(i + 210) * 6) * Math.sqrt(s0);
        const y = top * 0.6 + vy * d - 5 * d * d;
        const spread = Math.min(d, 1.4) * s0;
        p.position.set(ox + Math.cos(a) * r * 4.5 * spread, Math.max(0.05, y), oz + 0.5 + Math.sin(a) * r * 3 * spread);
        const flat = y <= 0.05;
        p.rotation.set(flat ? 0 : d * 7 * r, a, flat ? 0 : d * 5);
        p.scale.set(b.effect === 'papers' ? 0.34 : 0.16, 0.03, b.effect === 'papers' ? 0.44 : 0.22).multiplyScalar(s0);
      } else if (b.effect === 'sparkle') {
        if (i > 34) return;
        const s = Math.max(0, Math.sin(local * 6 + i * 2.3)) * 0.18 * s0;
        p.position.set(ox + (rnd(i) - 0.5) * 3.4 * s0, rnd(i + 70) * (top + 1.2), oz + (0.6 + (rnd(i + 210) - 0.5)) * s0);
        p.rotation.set(0, 0, Math.PI / 4);
        p.scale.set(s, s, s);
      } else if (b.effect === 'hearts') {
        if (i > 13) return;
        p.position.set(ox + (rnd(i) - 0.5) * 2.4 * s0, top * 0.7 + ((d * 1.3 + r * 2.4) % 2.6) * s0, oz + 0.7 * s0);
        p.rotation.set(0, 0, Math.PI / 4);
        p.scale.set(0.26, 0.26, 0.12).multiplyScalar(s0);
      } else {
        // A puff at the feet, spreading out.
        if (i > 30 || d > 1.3) return;
        const s = (0.3 + r * 0.55) * (1 - d / 1.3) * s0;
        p.position.set(ox + Math.cos(a) * (0.6 + d * 1.8) * s0, 0.2 * s0 + rnd(i + 210) * top * 0.25 + d * 0.6, oz + Math.sin(a) * (0.4 + d) * s0);
        p.rotation.set(a, a, 0);
        p.scale.set(s, s, s);
      }
      p.visible = true;
    });
  }

  /* ---------- captions ---------- */
  function wrap(words, max) {
    const lines = [];
    let line = '';
    for (const word of words.split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }
  function caption(words, y, size, pop, fill = '#ffffff', fromBottom = false) {
    ctx.save();
    ctx.font = `700 ${size}px Fredoka, ui-rounded, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const lines = wrap(words, W * 0.86);
    const step = size * 1.16;
    const first = fromBottom ? y - (lines.length - 1) * step : y;
    const mid = first + ((lines.length - 1) * step) / 2;
    ctx.translate(W / 2, mid);
    ctx.scale(pop, pop);
    ctx.translate(-W / 2, -mid);
    lines.forEach((l, i) => {
      ctx.lineWidth = size * 0.24;
      ctx.strokeStyle = '#0c0c12';
      ctx.strokeText(l, W / 2, first + i * step, W * 0.94);
      ctx.fillStyle = fill;
      ctx.fillText(l, W / 2, first + i * step, W * 0.94);
    });
    ctx.restore();
    return first;
  }

  /* One or two big words at a time, like a reel. */
  function bigWords(b, local) {
    // The last words stay up briefly after they are said.
    const x = b.said.find((s, i) => local >= s.start && local < (b.said[i + 1]?.start ?? s.end + 0.3));
    if (!x) return;
    const pieces = chunks(x.words);
    const total = pieces.reduce((n, w) => n + w.length + 3, 0);
    let at = x.start;
    for (const [i, w] of pieces.entries()) {
      const len = ((w.length + 3) / total) * (x.end - x.start);
      if (local < at + len || i === pieces.length - 1) {
        caption(w, H * 0.68, 150, 1 + 0.22 * (1 - seg(local, at, at + 0.12)), x.who ? '#ffe45c' : '#ffffff');
        const speaker = x.who && story.cast.find((c) => c.id === x.who);
        if (speaker) caption(speaker.name.toUpperCase(), H * 0.68 - 128, 46, 1);
        return;
      }
      at += len;
    }
  }

  function fullLines(b, local) {
    const pop = 1 + 0.16 * (1 - seg(local, 0, 0.22));
    if (b.narration) caption(b.narration, H * 0.14, 80, pop);
    if (b.line) {
      const speaker = story.cast.find((c) => c.id === b.speaker);
      const top = caption(b.line, H * 0.8, 74, pop, '#ffffff', true);
      if (speaker) caption(speaker.name.toUpperCase(), top - 88, 48, pop, '#ffe45c');
    }
  }

  function draw(time) {
    const t = clamp(time, 0, duration);
    const last = beats[beats.length - 1];
    const b = beats.find((x) => t >= x.t0 && t < x.t1) || last;
    const local = Math.min(t - b.t0, b.seconds);
    actors.forEach((a, i) => place(a, b, local, t, i));
    effects(b, local);

    const { pos, look } = aim(b, local);
    const shake = b.effect === 'shake' ? Math.max(0, 1.2 - local) * 0.25 : 0;
    camera.position.set(pos[0] + Math.sin(t * 71) * shake, pos[1] + Math.cos(t * 57) * shake, pos[2]);
    camera.lookAt(look[0], look[1], look[2]);
    // Shadows cover an area that grows with the shot.
    const reach = clamp(Math.hypot(pos[0] - look[0], pos[2] - look[2]) * 0.8, 12, 50);
    sun.position.set(look[0] + reach * 0.5, reach * 1.2, look[2] + reach * 0.7);
    sun.target.position.set(look[0], 0, look[2]);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -reach; sc.right = sc.top = reach; sc.far = reach * 4;
    sc.updateProjectionMatrix();
    renderer.render(scene, camera);
    ctx.drawImage(glCanvas, 0, 0, W, H);

    const shade = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.28, W / 2, H * 0.48, H * 0.66);
    shade.addColorStop(0, 'rgba(10,12,30,0)');
    shade.addColorStop(1, 'rgba(10,12,30,0.34)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);

    if (b.effect === 'flash') { ctx.fillStyle = `rgba(255,247,209,${(1 - seg(local, 0, 0.8)) * 0.92})`; ctx.fillRect(0, 0, W, H); }
    const ending = story.endCard && t >= last.t1;
    if (!ending) {
      if (captionStyle !== 'none') (captionStyle === 'lines' ? fullLines : bigWords)(b, local);
    } else {
      const k = ease(seg(t, last.t1, last.t1 + 0.5));
      ctx.fillStyle = `rgba(13,16,32,${0.72 * k})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = k;
      caption(story.endCard, H * 0.47, 112, 1, '#ffe45c');
      ctx.globalAlpha = 1;
    }
    if (t < 0.4) { ctx.fillStyle = `rgba(13,16,32,${1 - t / 0.4})`; ctx.fillRect(0, 0, W, H); }
  }

  return {
    load,
    draw,
    set captions(style) { captionStyle = style; },
    get duration() { return duration; },
    get beats() { return beats; },
    get story() { return story; }
  };
}
