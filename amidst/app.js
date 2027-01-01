// reysan.ca/amidst (AV Studio Creation): make a story in three steps. Design characters (from words or
// a photo), have Claude write the script, then review it, record it as a video and
// get a timed script for the voice. The backend holds the API key and checks each
// person's login.
import { createPlayer } from './engine.js?v=3';
import { SAMPLE } from './sample.js?v=1';

const API = 'https://reysan-ca-backend-77ah.vercel.app/api/me?action=amidst';
const SUPABASE_URL = 'https://kuxukkknasjlfpahcled.supabase.co';
const SUPABASE_KEY = 'sb_publishable_-fVzlBpMI2AoynUYjOyvwA_0FkivXts'; // meant to be public
const NAME_KEY = 'amidst:name';
const CAD_PER_USD = 1.4;
const IDEAS = [
  'A giant wakes up under the village because someone is baking cinnamon buns',
  'A cat gets hired at a coffee shop and takes the job far too seriously',
  'A snowman tries to keep his cool on the first warm day in Edmonton',
  'A kid builds a rocket out of boxes and it actually works'
];

const $ = (id) => document.getElementById(id);
let player = null;
let raf = 0;
let userId = '';
let projects = [];
let project = null; // the open story
let draft = null; // a character that has been made but not added
let photo = ''; // base64 JPEG, kept only until the page closes
let recorder = null;
let toastTimer = 0;
let video = null; // the recorded file, once there is one

function say(message, bad = false, where = 'toast') {
  $(where).textContent = message;
  $(where).classList.toggle('bad', bad);
  if (where !== 'toast') return;
  // Good news fades; errors and a running recording stay up.
  clearTimeout(toastTimer);
  if (message && !bad) toastTimer = setTimeout(() => { if (!recorder) $('toast').textContent = ''; }, 6000);
}

// Private browsing can block storage; the page still works without it.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
};

function chips(list) {
  $('chips').replaceChildren(...list.map((idea) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = idea;
    b.onclick = () => { $('prompt').value = idea; project.prompt = idea; keep(); };
    return b;
  }));
}

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

/* ---------- player ---------- */
function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
  document.querySelectorAll('.cue.now').forEach((c) => c.classList.remove('now'));
}
function run({ done, each, loop } = {}) {
  stop();
  let start = null;
  let drawn = -1;
  const tick = (now) => {
    if (start === null) start = now;
    const t = Math.min((now - start) / 1000, player.duration);
    // 30 frames a second is what gets recorded, and it is easier on a phone.
    if (t - drawn >= 1 / 31 || t >= player.duration) { player.draw(t); drawn = t; each?.(t); }
    if (t < player.duration) raf = requestAnimationFrame(tick);
    else if (loop) { start = now; drawn = -1; raf = requestAnimationFrame(tick); }
    else { raf = 0; done?.(); }
  };
  raf = requestAnimationFrame(tick);
}

// There is one 3D screen; it moves to the step that needs it.
function screenIn(id) {
  $(id).append($('screen'));
  $('screen').hidden = false;
}

function snapshot(time, width) {
  player.draw(time);
  const c = el('canvas', { width, height: Math.round(width * 16 / 9) });
  c.getContext('2d').drawImage($('screen'), 0, 0, c.width, c.height);
  return c;
}

/* ---------- stories ---------- */
const key = () => 'amidst:stories:' + userId;
function save() {
  if (!store.set(key(), JSON.stringify(projects))) say('This browser is out of space, so changes are not being saved. Delete an old story.', true);
}
function keep() {
  project.updated = Date.now();
  save();
}

const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

const ago = (time) => {
  const min = Math.round((Date.now() - time) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

// A small picture of the story for the home page.
function makeCover(p) {
  player.captions = 'none';
  player.load(p.script);
  // Prefer a shot of the first character the person made.
  const star = p.characters[0]?.id;
  const near = player.beats.filter((x) => ['medium', 'orbit', 'close'].includes(x.shot));
  const b = near.find((x) => x.focus === star) || near[0] || player.beats[0];
  p.cover = snapshot(b.t0 + b.seconds * 0.6, 300).toDataURL('image/jpeg', 0.75);
}

function home() {
  stop();
  project = null;
  dropDraft();
  say('');
  $('story').hidden = true;
  $('home').hidden = false;
  const bare = projects.filter((p) => p.script && !p.cover);
  for (const p of bare) { try { makeCover(p); } catch { p.cover = ''; } }
  if (bare.length) save();
  projects.sort((a, b) => b.updated - a.updated);
  $('search').value = '';
  $('search').hidden = projects.length < 7;
  $('count').textContent = projects.length ? `${projects.length} ${projects.length === 1 ? 'story' : 'stories'}. Open one to carry on.` : '';
  showStories();
  scrollTo(0, 0);
}

function showStories() {
  const find = $('search').value.trim().toLowerCase();
  const list = projects.filter((p) => p.title.toLowerCase().includes(find));
  $('stories').replaceChildren(...list.map((p) => {
    const src = p.cover || p.characters[0]?.thumb;
    const open = el('button', { type: 'button', className: 'open' },
      src ? el('img', { className: 'cover', src, alt: '' }) : el('span', { className: 'cover blank', textContent: 'No picture yet' }),
      el('span', {}, el('b', { textContent: p.title }), el('span', { className: 'muted', textContent: p.script ? 'Ready to review' : p.characters.length ? 'Needs a script' : 'Needs characters' })));
    open.onclick = () => openStory(p);
    const remove = el('button', { type: 'button', className: 'small quiet', textContent: 'Delete', ariaLabel: `Delete ${p.title}` });
    remove.onclick = () => askDelete(p);
    return el('div', { className: 'tale' }, open, el('div', { className: 'foot' }, el('span', { className: 'muted', textContent: ago(p.updated) }), remove));
  }));
  if (list.length) return;
  $('stories').append(el('p', { className: 'muted', textContent: projects.length ? 'No story has that title.' : 'No stories yet. Create your first one, or open the sample to see how it works.' }));
}

let doomed = null; // the story waiting for a password before it is deleted
function askDelete(p) {
  doomed = p;
  $('delete-title').textContent = `Delete “${p.title}”?`;
  $('delete').showModal();
  $('delete-password').focus();
}

async function confirmDelete(event) {
  event.preventDefault();
  const p = doomed;
  const tell = (message, bad = true) => say(message, bad, 'delete-status');
  $('delete-go').disabled = true;
  tell('Checking…', false);
  try {
    const error = await wrongPassword($('delete-password').value);
    if (error) return tell(error);
    if (doomed !== p) return; // closed while checking
    projects = projects.filter((x) => x !== p);
    save();
    $('delete').close();
    home();
    say(`“${p.title}” was deleted.`);
  } finally {
    $('delete-go').disabled = false;
  }
}

// The browser's Back button goes from a story to the home page, and a reload
// stays on the story that was open.
function route() {
  const p = projects.find((x) => x.id === history.state?.story);
  if (p) openStory(p, false); else home();
}

function goHome() {
  if (draft && !confirm(`${draft.name} has not been added to the story. Leave anyway?`)) return;
  if (history.state?.story) history.pushState(null, '');
  home();
}

function newStory(title, more = {}) {
  const p = { id: crypto.randomUUID(), title, characters: [], prompt: '', seconds: 30, script: null, info: '', updated: Date.now(), ...more };
  projects.push(p);
  return p;
}

function openStory(p, push = true) {
  project = p;
  if (push) history.pushState({ story: p.id }, '');
  $('home').hidden = true;
  $('story').hidden = false;
  $('title').value = p.title;
  $('prompt').value = p.prompt;
  $('seconds').value = p.seconds;
  $('character-form').reset();
  clearPhoto();
  dropDraft();
  chips(IDEAS);
  step(p.step || (p.script ? 'review' : 'characters'));
}

function step(name) {
  if (name === 'review' && !project.script) { say('Write the script first.', true); name = 'script'; } else say('');
  stop();
  project.step = name;
  save();
  for (const s of ['characters', 'script', 'review']) $('step-' + s).hidden = s !== name;
  document.querySelectorAll('.steps button').forEach((b) => {
    if (b.dataset.step === name) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  if (name === 'characters') { showCharacters(); if (draft) preview(); }
  if (name === 'script') showBoard();
  if (name === 'review') showReview();
  scrollTo(0, 0);
}

/* ---------- characters ---------- */
const PERSON = { kind: 'person', scale: 1, parts: [] };
const tall = (look) => (look.kind === 'person' ? 3.9 : Math.max(0.6, ...look.parts.map((p) => p.y + p.h / 2))) * (look.scale || 1);

function showCharacters() {
  $('cast-box').hidden = !project.characters.length;
  $('characters').replaceChildren(...project.characters.map((c) => {
    const remove = el('button', { type: 'button', className: 'small', textContent: 'Remove' });
    remove.onclick = () => { project.characters = project.characters.filter((x) => x !== c); keep(); showCharacters(); };
    return el('div', { className: 'card' }, el('img', { src: c.thumb, alt: '' }), el('span', {}, el('b', { textContent: c.name }), el('br'), el('span', { className: 'muted', textContent: c.looks })), remove);
  }));
  const have = new Set(project.characters.map((c) => JSON.stringify(c.look)));
  const others = [];
  for (const c of projects.flatMap((p) => p.characters)) {
    const k = JSON.stringify(c.look);
    if (!have.has(k)) { have.add(k); others.push(c); }
  }
  $('saved-box').hidden = !others.length;
  $('saved').replaceChildren(...others.map((c) => {
    const b = el('button', { type: 'button', textContent: 'Add ' + c.name });
    b.onclick = () => addCharacter(c);
    return b;
  }));
}

function addCharacter({ name, looks, look, thumb }) {
  if (project.characters.length >= 8) { say('A story can have up to 8 characters.', true); return false; }
  let n = 1;
  while (project.characters.some((c) => c.id === 'c' + n)) n++;
  project.characters.push({ id: 'c' + n, name, looks, look, thumb });
  keep();
  showCharacters();
  return true;
}

function dropDraft() {
  draft = null;
  $('result').hidden = true;
  stop();
}

// A few seconds of the new character from different sides.
function preview() {
  const act = (o) => [{ who: 'c', move: 'stay', x: 0, z: 0, gesture: 'none', mood: 'calm', face: 'camera', ...o }];
  const beat = (o, a) => ({ seconds: 2.4, shot: 'medium', focus: 'c', effect: 'none', actions: act(a), ...o });
  player.load({
    title: draft.name, setting: 'park', time: 'day',
    cast: [{ ...PERSON, ...draft.look, id: 'c', name: draft.name, x: 0, z: 0 }],
    beats: [beat({ shot: 'orbit' }, { mood: 'happy' }), beat({ shot: 'close' }, { mood: 'happy' }), beat({}, { face: 'left' }), beat({}, { move: 'walk', x: 3 }), beat({}, { gesture: 'wave', mood: 'happy' })]
  });
  screenIn('slot-character');
  run({ loop: true });
}

async function makeCharacter() {
  const name = $('c-name').value.trim();
  const prompt = $('c-prompt').value.trim();
  if (!name) { $('c-name').focus(); return say('Give the character a name first.', true); }
  if (!prompt && !photo) { $('c-prompt').focus(); return say('Describe the character or add a photo first.', true); }
  const out = await work('Claude is designing ' + name, { mode: 'character', name, prompt, image: photo, model: model() });
  if (!out) return;
  const { looks, ...look } = out.character;
  draft = { name, looks, look };
  $('result').hidden = false;
  $('c-info').textContent = `Cost ${money(out.costUsd)}. Not right? Change the description and tap Regenerate.`;
  preview();
  say('Here is ' + name + '.');
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function addDraft() {
  stop();
  const thumb = snapshot(1.2, 108).toDataURL('image/jpeg', 0.7);
  const name = $('c-name').value.trim() || draft.name;
  if (!addCharacter({ ...draft, name, thumb })) return preview();
  dropDraft();
  $('character-form').reset();
  clearPhoto();
  say(`${name} is in the story. Make another, or go to the script.`);
  scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- photo ---------- */
function clearPhoto() {
  photo = '';
  $('photo').value = '';
  $('photo-row').hidden = true;
}

// Shrinks the photo here, so only a small copy is sent. This also drops hidden
// details in the file, such as where it was taken.
async function pickPhoto() {
  const file = $('photo').files[0];
  if (!file) return clearPhoto();
  try {
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 768 / Math.max(picture.width, picture.height));
    const c = el('canvas', { width: Math.max(1, Math.round(picture.width * k)), height: Math.max(1, Math.round(picture.height * k)) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(picture, 0, 0, c.width, c.height);
    picture.close();
    const url = c.toDataURL('image/jpeg', 0.85);
    photo = url.split(',')[1];
    $('photo-img').src = url;
    $('photo-info').textContent = `Shrunk to ${Math.round(photo.length * 0.75 / 1024)} KB`;
    $('photo-row').hidden = false;
    say('');
  } catch {
    clearPhoto();
    say('This browser could not open that photo. Try a JPG or PNG.', true);
  }
}

/* ---------- script ---------- */
const SHOT_NAMES = { wide: 'Wide shot', medium: 'Medium shot', close: 'Close-up', low: 'Low angle', high: 'High angle', orbit: 'Moving around' };

// Puts the characters, which Claude only knows by description, into the script.
function assemble(story) {
  const places = Object.fromEntries(story.places.map((p) => [p.id, p]));
  const cast = [
    ...project.characters.map((c) => ({ ...c.look, id: c.id, name: c.name })),
    ...story.extras.filter((e) => !project.characters.some((c) => c.id === e.id))
  ].map((c) => ({ ...c, ...places[c.id] }));
  return { ...story, title: project.title, cast };
}

async function generate() {
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); return say('Type how the story goes first, or tap an idea.', true); }
  if (project.script && !confirm('Write a new script? It replaces the one you have.')) return;
  const out = await work('Claude is writing your script', {
    mode: 'story', title: project.title, prompt, seconds: Number($('seconds').value), model: model(),
    characters: project.characters.map((c) => ({ id: c.id, name: c.name, looks: c.looks, height: tall(c.look) }))
  });
  if (!out) return;
  try {
    project.script = player.load(assemble(out.story));
  } catch (e) {
    return say(e.message, true);
  }
  makeCover(project);
  project.info = `This script cost ${money(out.costUsd)}.`;
  keep();
  showBoard();
  say('Your script is ready. Check each shot below.');
  $('board-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showBoard() {
  const names = project.characters.map((c) => c.name);
  $('cast-line').textContent = names.length ? 'In this story: ' + names.join(', ') + '.' : 'No characters added, so Claude will make them up.';
  $('generate').textContent = project.script ? 'Write it again' : 'Write the script';
  $('board-box').hidden = !project.script;
  if (!project.script) return;
  player.captions = 'none';
  project.script = player.load(project.script);
  const field = (label, input) => el('label', { textContent: label }, input);
  const options = (input, pairs, value) => { input.append(...pairs.map(([v, t]) => new Option(t, v, false, v === value))); return input; };
  $('board').replaceChildren(...player.beats.map((b, i) => {
    const narration = el('textarea', { value: b.narration, maxLength: 110, rows: 2 });
    const line = el('textarea', { value: b.line, maxLength: 100, rows: 2 });
    const speaker = options(el('select'), [['', 'Nobody'], ...project.script.cast.map((c) => [c.id, c.name])], b.speaker);
    const shot = options(el('select'), Object.entries(SHOT_NAMES), b.shot);
    const seconds = el('input', { type: 'number', min: 1.2, max: 12, step: 0.1, value: b.seconds });
    const change = () => {
      // Words need a speaker; fall back to whoever the shot is about.
      const who = speaker.value || (line.value.trim() ? (b.focus !== 'all' ? b.focus : project.script.cast[0].id) : '');
      Object.assign(project.script.beats[i], { narration: narration.value, line: line.value, speaker: who, shot: shot.value, seconds: Number(seconds.value) || b.seconds });
      keep();
      const at = document.activeElement?.closest('.shot') ? [...document.activeElement.closest('.shot').querySelectorAll('input,textarea,select')].indexOf(document.activeElement) : -1;
      const row = at >= 0 ? [...$('board').children].indexOf(document.activeElement.closest('.shot')) : -1;
      showBoard();
      if (row >= 0) $('board').children[row].querySelectorAll('input,textarea,select')[at].focus();
    };
    [narration, line, speaker, shot, seconds].forEach((input) => { input.onchange = change; });
    return el('div', { className: 'shot' },
      el('div', { className: 'stack' }, snapshot(b.t0 + b.seconds * 0.6, 216), el('span', { className: 'muted time', textContent: `${clock(b.t0)} to ${clock(b.t1)}` })),
      el('div', { className: 'stack' }, el('b', { textContent: `Shot ${i + 1}` }), el('p', { className: 'muted', textContent: b.note }),
        el('div', { className: 'words' }, field('Narrator says', narration), field('Character says', line), field('Who says it', speaker),
          el('div', { className: 'row' }, field('Camera', shot), field('Seconds', seconds)))));
  }));
}

/* ---------- review ---------- */
// Every line with when it starts, how long to talk and how long to wait after it.
function cues() {
  const names = Object.fromEntries(project.script.cast.map((c) => [c.id, c.name]));
  const list = player.beats.flatMap((b, i) => b.said.map((s) => ({ shot: i + 1, who: s.who ? names[s.who] || 'Voice' : 'Narrator', words: s.words, start: b.t0 + s.start, end: b.t0 + s.end })));
  list.forEach((c, i) => { c.pause = (list[i + 1]?.start ?? player.duration) - c.end; });
  return list;
}

function showReview() {
  player.captions = $('captions').value;
  project.script = player.load(project.script);
  screenIn('slot-review');
  resetSave();
  $('info').textContent = [project.info, 'The video has no sound, so you can add the voice to it.'].filter(Boolean).join(' ');
  const list = cues();
  $('voice-info').textContent = list.length ? `The video is ${player.duration.toFixed(1)} seconds. Wait ${list[0].start.toFixed(1)} seconds, then start. Tap Play to practise: the line to say lights up.` : 'Nobody speaks in this story.';
  $('voice').replaceChildren(...list.map((c) => el('div', { className: 'cue' },
    el('p', {}, el('b', { textContent: c.who }), `: ${c.words}`),
    el('p', { className: 'muted time', textContent: `Start at ${clock(c.start)}, talk for ${(c.end - c.start).toFixed(1)}s, then pause ${c.pause.toFixed(1)}s` }))));
}

function play() {
  const list = cues();
  const rows = [...$('voice').children];
  $('screen').scrollIntoView({ behavior: 'smooth', block: 'start' });
  run({
    each: (t) => list.forEach((c, i) => rows[i].classList.toggle('now', t >= c.start && t < c.end)),
    done: () => rows.forEach((r) => r.classList.remove('now'))
  });
}

function scriptText() {
  const list = cues();
  const out = [project.script.title, `Length: ${player.duration.toFixed(1)} seconds`, ''];
  player.beats.forEach((b, i) => {
    out.push(`SHOT ${i + 1}  ${clock(b.t0)} to ${clock(b.t1)}  ${SHOT_NAMES[b.shot]}`);
    if (b.note) out.push(`  We see: ${b.note}`);
    for (const c of list.filter((x) => x.shot === i + 1)) {
      out.push(`  ${clock(c.start)}  ${c.who.toUpperCase()}: ${c.words}`, `          talk ${(c.end - c.start).toFixed(1)}s, then pause ${c.pause.toFixed(1)}s`);
    }
    out.push('');
  });
  if (project.script.endCard) out.push(`END CARD: ${project.script.endCard}`);
  return out.join('\n');
}

function resetSave() {
  video = null;
  $('save').textContent = 'Download video';
}

/* ---------- saving ---------- */
function videoType() {
  if (!window.MediaRecorder || !$('screen').captureStream) return null;
  return ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || null;
}

function record() {
  const type = videoType();
  if (!type) return say('This browser cannot make a video file. Start your phone’s screen recording, then tap Play.', true);
  stop();
  const chunks = [];
  let stream;
  try {
    stream = $('screen').captureStream(30);
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
  } catch {
    return say('This browser cannot make a video file. Start your phone’s screen recording, then tap Play.', true);
  }
  let cancelled = false;
  const hidden = () => {
    if (!document.hidden || !recorder) return;
    cancelled = true;
    stop();
    recorder.stop();
  };
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    document.removeEventListener('visibilitychange', hidden);
    stream.getTracks().forEach((t) => t.stop());
    recorder = null;
    lock(false);
    if (cancelled || !chunks.length) { resetSave(); return say('Recording stopped. Keep this screen open and try Download again.', true); }
    const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    video = new File(chunks, fileName(ext), { type: type.split(';')[0] });
    const size = `${(video.size / 1e6).toFixed(1)} MB`;
    // A phone only opens its share sheet from a tap, so it needs a second one.
    if (canShare()) { $('save').textContent = 'Save to Photos'; say(`Your video is ready (${size}). Tap Save to Photos.`); } else { download(video); say(`Your video was downloaded (${size}).`); }
  };
  document.addEventListener('visibilitychange', hidden);
  lock(true);
  say(`Recording, about ${Math.ceil(player.duration)} seconds. Keep this screen open.`);
  $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
  player.draw(0);
  recorder.start(1000);
  run({ done: () => setTimeout(() => { if (recorder && recorder.state !== 'inactive') recorder.stop(); }, 300) });
}

const fileName = (ext) => (player.story.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'story') + '.' + ext;
const canShare = () => matchMedia('(pointer: coarse)').matches && Boolean(navigator.canShare?.({ files: [video] }));

function download(file) {
  const a = el('a', { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

async function handOver() {
  if (!canShare()) return download(video);
  try {
    await navigator.share({ files: [video] });
    say('In the share sheet, Save Video puts it in Photos.');
  } catch (e) {
    if (e.name !== 'AbortError') say('Sharing did not work. Try again.', true);
  }
}

function lock(on) {
  $('maker').inert = on;
  $('topbar').inert = on;
  $('maker').classList.toggle('busy', on && !recorder);
}

/* ---------- logging in ---------- */
// Its own storage key, so logging in or out here leaves the other reysan.ca pages alone.
const auth = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'amidst-auth', detectSessionInUrl: false } }).auth;

const plain = (error) => (error.status === 400 ? 'That email or password is not right.'
  : error.status === 429 ? 'Too many tries. Wait a few minutes.'
    : error.status ? error.message : 'Could not connect. Check your internet and try again.');

async function showLogin(message = '', bad = false) {
  stop();
  $('settings').close();
  $('create').close();
  $('delete').close();
  $('topbar').hidden = true;
  $('maker').hidden = true;
  $('login').hidden = false;
  projects = [];
  project = null;
  dropDraft();
  clearPhoto();
  say('');
  $('password').value = '';
  $('change-form').reset();
  say(message, bad, 'login-status');
  say('', false, 'change-status');
  store.remove(NAME_KEY);
  await auth?.signOut({ scope: 'local' });
}

function showMaker(name, id) {
  userId = id;
  try { projects = JSON.parse(store.get(key())) || []; } catch { projects = []; }
  $('who').textContent = `Logged in as ${name}`;
  $('login').hidden = true;
  $('maker').hidden = false;
  $('topbar').hidden = false;
  projects.forEach((p) => { p.id ||= crypto.randomUUID(); });
  route();
}

async function enter(event) {
  event.preventDefault();
  $('enter').disabled = true;
  say('Checking…', false, 'login-status');
  try {
    const { data, error } = await auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) return say(plain(error), true, 'login-status');
    const { name } = await (await post({ mode: 'login' })).json();
    store.set(NAME_KEY, name);
    $('password').value = '';
    say('', false, 'login-status');
    showMaker(name, data.user.id);
  } catch (e) {
    await showLogin(e instanceof TypeError ? plain({}) : e.message, true);
  } finally {
    $('enter').disabled = false;
  }
}

// Checks the password of whoever is logged in. Gives back what went wrong, if anything.
async function wrongPassword(password) {
  const { data: { session } } = await auth.getSession();
  if (!session) { showLogin('Log in again.', true); return 'Log in again.'; }
  const { error } = await auth.signInWithPassword({ email: session.user.email, password });
  return error ? (error.status === 400 ? 'That password is not right.' : plain(error)) : '';
}

async function changePassword(event) {
  event.preventDefault();
  const tell = (message, bad = true) => say(message, bad, 'change-status');
  const [old, fresh, again] = ['old-password', 'new-password', 'new-password-2'].map((id) => $(id).value);
  if (fresh !== again) return tell('The new passwords don’t match.');
  if (fresh === old) return tell('The new password is the same as the current one.');
  $('change-go').disabled = true;
  tell('Changing…', false);
  try {
    const wrong = await wrongPassword(old);
    if (wrong) return tell(wrong);
    const { error } = await auth.updateUser({ password: fresh });
    if (error) return tell(error.message);
    $('change-form').reset();
    tell('Password changed.', false);
  } finally {
    $('change-go').disabled = false;
  }
}

/* ---------- talking to Claude ---------- */
async function post(body) {
  const { data: { session } } = await auth.getSession();
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
    body: JSON.stringify(body)
  });
  if (res.ok) return res;
  const err = await res.json().catch(() => ({}));
  throw Object.assign(new Error(err.error || `The writer is unavailable (${res.status}).`), { status: res.status });
}

// The backend answers with one JSON line at a time, so long writes don't time out.
async function ask(body) {
  let res;
  try {
    res = await post(body);
  } catch (e) {
    if (e.status === 401 || e.status === 403) await showLogin(e.message, true);
    throw e;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split('\n');
    buffer = done ? '' : lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.type === 'error') throw new Error(msg.error);
      if (msg.type === 'done') return msg;
    }
    if (done) throw new Error('The connection dropped before the story arrived. Try again.');
  }
}

const money = (usd) => (usd < 0.01 ? 'under US$0.01' : `about US$${usd.toFixed(2)} (CA$${(usd * CAD_PER_USD).toFixed(2)})`);

const model = () => document.querySelector('.model').value;

// Runs one request with a running clock. Gives back nothing if it failed.
async function work(label, body) {
  lock(true);
  stop();
  const began = Date.now();
  const tick = () => say(`${label}… ${Math.round((Date.now() - began) / 1000)}s. Keep this page open.`);
  tick();
  const timer = setInterval(tick, 1000);
  try {
    return await ask(body);
  } catch (e) {
    say(e instanceof TypeError ? plain({}) : e.message, true);
  } finally {
    clearInterval(timer);
    lock(false);
  }
}

async function suggest() {
  const out = await work('Thinking of ideas', { mode: 'ideas', prompt: $('prompt').value.trim(), characters: project.characters.map((c) => ({ id: c.id, name: c.name, looks: c.looks, height: tall(c.look) })) });
  if (!out) return;
  chips(out.ideas);
  say('Tap an idea to use it.');
}

/* ---------- start ---------- */
async function start() {
  $('new-story').onsubmit = (e) => {
    e.preventDefault();
    const title = $('new-title').value.trim();
    if (!title) return;
    $('new-title').value = '';
    $('create').close();
    openStory(newStory(title));
  };
  $('sample').onclick = () => openStory(projects.find((p) => p.sample) || newStory(SAMPLE.title, { script: SAMPLE, sample: true }));
  $('create-open').onclick = () => $('create').showModal();
  $('create-close').onclick = () => $('create').close();
  $('delete-form').onsubmit = confirmDelete;
  $('delete-close').onclick = () => $('delete').close();
  $('delete').onclose = () => { doomed = null; $('delete-form').reset(); say('', false, 'delete-status'); };
  const root = document.documentElement;
  const nameTheme = () => { $('theme').textContent = root.dataset.theme === 'light' ? 'Dark mode' : 'Light mode'; };
  $('theme').onclick = () => {
    root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
    store.set('amidst:theme', root.dataset.theme);
    nameTheme();
  };
  nameTheme();
  $('search').oninput = showStories;
  $('brand').onclick = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // open in a new tab as usual
    e.preventDefault();
    goHome();
  };
  addEventListener('popstate', () => {
    if ($('maker').hidden) return;
    // Don't leave a story while Claude is writing or a video is being made.
    if ($('maker').inert) { history.pushState({ story: project.id }, ''); return; }
    route();
  });
  $('title').onchange = () => {
    project.title = $('title').value.trim() || project.title;
    $('title').value = project.title;
    if (project.script) project.script.title = project.title;
    if (!$('step-review').hidden) showReview();
    keep();
  };
  document.querySelectorAll('.steps button').forEach((b) => { b.onclick = () => step(b.dataset.step); });
  $('to-script').onclick = () => step('script');
  $('to-review').onclick = () => step('review');
  $('character-form').onsubmit = (e) => { e.preventDefault(); makeCharacter(); };
  $('c-again').onclick = makeCharacter;
  $('c-add').onclick = addDraft;
  $('photo').onchange = pickPhoto;
  $('photo-remove').onclick = clearPhoto;
  document.querySelectorAll('.model').forEach((m, _, all) => { m.onchange = () => all.forEach((x) => { x.value = m.value; }); });
  $('prompt').onchange = () => { project.prompt = $('prompt').value.trim(); keep(); };
  $('seconds').onchange = () => { project.seconds = Number($('seconds').value); keep(); };
  $('generate').onclick = generate;
  $('ideas').onclick = suggest;
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(scriptText()); say('Script copied.'); } catch { say('Copying did not work. Use Download script.', true); }
  };
  $('script-save').onclick = () => download(new File([scriptText()], fileName('txt'), { type: 'text/plain' }));
  $('settings-open').onclick = () => $('settings').showModal();
  $('settings-close').onclick = () => $('settings').close();
  $('settings').onclose = () => { $('change-form').reset(); say('', false, 'change-status'); };
  $('login').onsubmit = enter;
  $('logout').onclick = () => showLogin('You are logged out.');
  $('change-form').onsubmit = changePassword;
  store.remove('amidst:password'); // the old shared password
  store.remove('amidst:login');
  if (!auth) { $('login').hidden = false; $('enter').disabled = true; return say('The login could not load. Check your connection and reopen the page.', true, 'login-status'); }
  if (!window.THREE) { return say('The player could not load. Check your connection and reopen the page.', true); }
  await Promise.race([
    Promise.all([document.fonts.load('700 80px Fredoka'), document.fonts.load('500 40px Fredoka')]),
    new Promise((r) => setTimeout(r, 3000))
  ]).catch(() => {});
  try {
    player = createPlayer($('screen'), window.THREE);
  } catch {
    return say('This browser cannot draw 3D. Open the page in Safari.', true);
  }
  $('play').onclick = play;
  $('save').onclick = () => (video ? handOver() : record());
  $('captions').onchange = showReview;
  const { data: { session } } = await auth.getSession();
  if (session) showMaker(store.get(NAME_KEY) || session.user.email, session.user.id); else showLogin();
}

start();
