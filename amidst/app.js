// reysan.ca/amidst (AV Studio Creation): make a story in three steps. Design characters (from words or
// a photo), have Claude write the script, then review it, record it as a video and
// get a timed script for the voice. The backend holds the API key and checks each
// person's login.
import { createPlayer } from './engine.js?v=3';
import { createSync } from './sync.js?v=1';
import { readScript } from './script.js?v=1';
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
const projects = []; // this person's stories, kept in step with their account by sync
let project = null; // the open story
let draft = null; // a character that has been made but not added
let photo = ''; // base64 JPEG, kept only until the page closes
let recorder = null;
let toastTimer = 0;
let video = null; // the recorded file, once there is one
let stopRecording = null; // ends a recording that is running
let playing = false; // the review is playing
let at = 0; // where the review is, in seconds
let lines = []; // the voice script: see cues()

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
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
  keys(start) { try { return Object.keys(localStorage).filter((k) => k.startsWith(start)); } catch { return []; } }
};

let tapped = ''; // the suggestion that was put in the ideas box last
function chips(list) {
  $('chips').replaceChildren(...list.map((idea) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = idea;
    b.onclick = () => {
      // Goes under what someone typed; only another suggestion is replaced.
      const now = $('plan').value.trim();
      const last = [tapped, ...list].find((i) => i && now.endsWith(i)) || '';
      const typed = now.slice(0, now.length - last.length).trim();
      project.plan = $('plan').value = typed ? `${typed}\n${idea}` : idea;
      tapped = idea;
      keep();
    };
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
  playing = false;
  $('play').textContent = 'Play';
  document.querySelectorAll('.cue.now').forEach((c) => c.classList.remove('now'));
}
function run({ done, each, loop, from = 0 } = {}) {
  stop();
  let start = null;
  let drawn = -1;
  const tick = (now) => {
    if (start === null) start = now - from * 1000;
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
const SYNC = { saved: 'Saved to your account', saving: 'Saving…', waiting: 'Not saved to your account yet. It is kept on this device and will be sent when the connection is back.', loading: 'Still loading your stories…', unreached: 'Your account can’t be reached. These are the stories kept on this device. Trying again…' };
// Call after changing the open story.
const keep = () => sync.edited(project);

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
  document.activeElement?.blur(); // finishes what was being typed
  stop();
  project = null;
  dropDraft();
  say('');
  $('story').hidden = true;
  $('home').hidden = false;
  $('search').value = '';
  listStories();
  scrollTo(0, 0);
  sync.refresh();
}

function listStories() {
  for (const p of projects.filter((x) => x.script && !x.cover)) { try { makeCover(p); sync.here(p); } catch { p.cover = ''; } }
  projects.sort((a, b) => b.updated - a.updated);
  $('search').hidden = projects.length < 7;
  if ($('search').hidden) $('search').value = '';
  $('count').textContent = projects.length ? `${projects.length} ${projects.length === 1 ? 'story' : 'stories'}. Open one to carry on.` : '';
  showStories();
}

const progress = (p) => p.script ? 'Ready to review' : p.prompt?.trim() ? 'Ready to generate' : p.made ? 'Script to check' : p.characters.length ? 'Needs a script' : 'Needs characters';

function showStories() {
  const find = $('search').value.trim().toLowerCase();
  const list = projects.filter((p) => p.title.toLowerCase().includes(find));
  $('stories').replaceChildren(...list.map((p) => {
    const src = p.cover || p.characters[0]?.thumb;
    const open = el('button', { type: 'button', className: 'open' },
      src ? el('img', { className: 'cover', src, alt: '' }) : el('span', { className: 'cover blank', textContent: 'No picture yet' }),
      el('span', {}, el('b', { textContent: p.title }), el('span', { className: 'muted', textContent: progress(p) })));
    open.onclick = () => { open.classList.add('opening'); openLatest(p); };
    const remove = el('button', { type: 'button', className: 'small quiet', textContent: 'Delete', ariaLabel: `Delete ${p.title}` });
    remove.onclick = () => askDelete(p);
    return el('div', { className: 'tale' }, open, el('div', { className: 'foot' }, el('span', { className: 'muted', textContent: ago(p.updated) }), remove));
  }));
  if (list.length) return;
  $('stories').append(el('p', { className: 'muted', textContent: projects.length ? 'No story has that title.' : !sync.reached ? 'Your stories could not be loaded yet.' : 'No stories yet. Create your first one, or open the sample to see how it works.' }));
}

// Another device may have changed this story, so check that first.
let opening = false;
async function openLatest(p) {
  if (opening) return;
  opening = true;
  sync.refresh();
  await sync.ready();
  opening = false;
  document.querySelector('.opening')?.classList.remove('opening');
  if (project || $('home').hidden || $('maker').hidden) return;
  if (projects.includes(p)) openStory(p); else say('That story was deleted on another device.', true);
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
    tell('Deleting…', false);
    const gone = await sync.remove(p, () => {
      if (doomed !== p) return false;
      $('delete-close').disabled = true; // from here it is too late to keep it
      return true;
    });
    if (!gone) return;
    $('delete').close();
    $('search').value = '';
    if (project === p) { history.replaceState(null, ''); home(); } else if (!project) listStories();
    say(`“${p.title}” was deleted.`);
  } catch {
    tell('It could not be deleted. Check your internet and try again.');
  } finally {
    $('delete-go').disabled = false;
    $('delete-close').disabled = false;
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
  sync.edited(p);
  return p;
}

function openStory(p, push = true) {
  document.activeElement?.blur();
  project = p;
  $('notice').hidden = true;
  if (push) history.pushState({ story: p.id }, '');
  $('home').hidden = true;
  $('story').hidden = false;
  $('title').value = p.title;
  fillScript();
  $('character-form').reset();
  clearPhoto();
  dropDraft();
  chips(IDEAS);
  step(p.step || (p.script ? 'review' : 'characters'));
  sync.refresh();
}

// Shows the open story again after another device or tab changed it.
let redrawTimer = 0;
function redraw(otherDevice) {
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(() => {
    if (!project || $('maker').hidden) return;
    if ($('maker').inert) return redraw(otherDevice); // after Claude or the recording is done
    const y = scrollY;
    $('title').value = project.title;
    fillScript();
    step(['characters', 'script', 'review'].find((s) => !$('step-' + s).hidden));
    scrollTo(0, y);
    if (otherDevice) say('This story was changed on your other device, so this is the newest version.');
  }, otherDevice && !$('maker').inert ? 0 : 400);
}

function step(name) {
  if (name === 'review' && !project.script) { say('Generate the video first.', true); name = 'script'; } else say('');
  stop();
  project.step = name;
  sync.here(project); // only on this device, so that looking around is not an edit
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

// The database changes the order of the fields, so compare without it.
const sameLook = (look) => JSON.stringify(look, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

function showCharacters() {
  $('cast-box').hidden = !project.characters.length;
  $('characters').replaceChildren(...project.characters.map((c) => {
    const remove = el('button', { type: 'button', className: 'small', textContent: 'Remove' });
    remove.onclick = () => { project.characters = project.characters.filter((x) => x !== c); keep(); showCharacters(); };
    return el('div', { className: 'card' }, el('img', { src: c.thumb, alt: '' }), el('span', {}, el('b', { textContent: c.name }), el('br'), el('span', { className: 'muted', textContent: c.looks })), remove);
  }));
  const have = new Set(project.characters.map((c) => sameLook(c.look)));
  const others = [];
  for (const c of projects.flatMap((p) => p.characters)) {
    const k = sameLook(c.look);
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
  const mine = project;
  const out = await work('Claude is designing ' + name, { mode: 'character', name, prompt, image: photo, model: model() });
  if (!out || project !== mine) return;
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

// How the final script will be understood, read the same way as the server does it.
function understood(text) {
  const names = project.characters.map((c) => c.name);
  const script = readScript(text, names);
  if (!script) return 'This is not a finished script yet, so Claude will write the words for you.';
  const who = new Map();
  for (const s of script.shots) {
    if (s.narration) who.set('narrator', 'Narrator');
    if (s.line) who.set(s.who.toLowerCase(), names.find((n) => n.toLowerCase() === s.who.toLowerCase()) || s.who);
  }
  const list = new Intl.ListFormat('en').format(who.values());
  return `Finished script with ${script.shots.length === 1 ? '1 shot' : script.shots.length + ' shots'}. ${list ? 'Who speaks: ' + list : 'Nobody speaks'}. No words will be changed.`;
}

// project.plan is the rough ideas, project.made the script Claude wrote from them
// and project.prompt the final script that the video is made from.
function fillScript() {
  $('plan').value = project.plan || '';
  $('made').value = project.made || '';
  $('prompt').value = project.prompt;
  $('seconds').value = project.seconds;
  $('made-info').textContent = '';
  $('change').value = '';
  openChange(false);
  scriptState();
}

function scriptState() {
  const final = $('prompt').value.trim();
  $('made-box').hidden = !project.made;
  $('write').textContent = project.made ? 'Write it again' : 'Write my script';
  $('final-info').textContent = final && understood(final);
  $('generate').textContent = project.script ? 'Generate it again' : 'Generate the video';
}

function openChange(open) {
  $('change-box').hidden = !open;
  $('made-change').setAttribute('aria-expanded', open);
  if (open) $('change').focus();
}

const castList = () => project.characters.map((c) => ({ id: c.id, name: c.name, looks: c.looks, height: tall(c.look) }));

// Turns the ideas into a script, or makes one change to the script.
async function writeScript(change = '') {
  const text = $(change ? 'made' : 'plan').value.trim();
  if (!text) { $(change ? 'made' : 'plan').focus(); return say(change ? 'The script box is empty. Tap “Write it again” first.' : 'Write your ideas first, or tap one of the suggestions.', true); }
  if (!change && project.made && !confirm('Write a new script? It replaces the one Claude made before.')) return;
  const mine = project;
  const out = await work(change ? 'Claude is changing your script' : 'Claude is writing your script', { mode: 'script', title: project.title, prompt: text, change, seconds: project.seconds, model: model(), characters: castList() });
  if (!out || project !== mine) return;
  project.made = $('made').value = out.script;
  keep();
  $('change').value = '';
  openChange(false);
  scriptState();
  $('made-info').textContent = `${out.shots} shots, about ${out.seconds} seconds. Cost ${money(out.costUsd)}.`;
  say(change ? 'Changed. Read it again below.' : 'Your script is ready. Read it below.');
  $('made-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// "Yes, use it": moves the script to the final box.
function useScript() {
  const text = $('made').value.trim();
  const now = $('prompt').value.trim();
  if (!text) { $('made').focus(); return say('The script box is empty. Tap “Write it again” first.', true); }
  if (now && now !== text && !confirm('Replace what is in the Final script box?')) return;
  project.prompt = $('prompt').value = text;
  keep();
  scriptState();
  say('It is in the Final script box. Tap Generate the video when you are ready.');
  $('final-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('generate').focus({ preventScroll: true });
}

async function generate() {
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); return say('Put your final script in this box first.', true); }
  if (project.script && !confirm('Generate it again? It replaces the shots you have now.')) return;
  const mine = project;
  const out = await work('Claude is making your shots', { mode: 'story', title: project.title, prompt, seconds: project.seconds, model: model(), characters: castList() });
  if (!out || project !== mine) return;
  try {
    project.script = player.load(assemble(out.story));
  } catch (e) {
    return say(e.message, true);
  }
  makeCover(project);
  project.info = `This video cost ${money(out.costUsd)}.`;
  keep();
  showBoard();
  say('Your shots are ready. Check each one below, then go to Review to play it.');
  $('board-box').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showBoard() {
  const names = project.characters.map((c) => c.name);
  $('cast-line').textContent = names.length ? 'In this story: ' + names.join(', ') + '.' : 'No characters added, so Claude will make them up.';
  scriptState();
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
    const keepShot = () => {
      // Words need a speaker; fall back to whoever the shot is about.
      const who = speaker.value || (line.value.trim() ? (b.focus !== 'all' ? b.focus : project.script.cast[0].id) : '');
      const was = JSON.stringify(project.script.beats[i]);
      Object.assign(project.script.beats[i], { narration: narration.value, line: line.value, speaker: who, shot: shot.value, seconds: Number(seconds.value) || b.seconds });
      if (JSON.stringify(project.script.beats[i]) !== was) keep();
    };
    const change = () => {
      keepShot();
      const at = document.activeElement?.closest('.shot') ? [...document.activeElement.closest('.shot').querySelectorAll('input,textarea,select')].indexOf(document.activeElement) : -1;
      const row = at >= 0 ? [...$('board').children].indexOf(document.activeElement.closest('.shot')) : -1;
      showBoard();
      if (row >= 0) $('board').children[row].querySelectorAll('input,textarea,select')[at].focus();
    };
    [narration, line, speaker, shot, seconds].forEach((input) => { input.oninput = keepShot; input.onchange = change; });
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

function showReview(from = 0) {
  stop();
  player.captions = $('captions').value;
  project.script = player.load(project.script);
  screenIn('slot-review');
  resetSave();
  $('info').textContent = [project.info, 'The video has no sound, so you can add the voice to it.'].filter(Boolean).join(' ');
  const list = lines = cues();
  $('voice-info').textContent = list.length ? `The video is ${player.duration.toFixed(1)} seconds. Wait ${list[0].start.toFixed(1)} seconds, then start. Tap Play to practise: the line to say lights up. Tap Pause to hold it there.` : 'Nobody speaks in this story.';
  $('voice').replaceChildren(...list.map((c) => el('div', { className: 'cue' },
    el('p', {}, el('b', { textContent: c.who }), `: ${c.words}`),
    el('p', { className: 'muted time', textContent: `Start at ${clock(c.start)}, talk for ${(c.end - c.start).toFixed(1)}s, then pause ${c.pause.toFixed(1)}s` }))));
  $('seek').max = player.duration;
  if (from) player.draw(Math.min(from, player.duration));
  moved(Math.min(from, player.duration));
}

// Keeps the slider, the time and the voice script in step with the picture.
function moved(t) {
  at = t;
  $('seek').value = t;
  $('at').textContent = clock(t);
  [...$('voice').children].forEach((row, i) => row.classList.toggle('now', t >= lines[i].start && t < lines[i].end));
}

function playFrom(from) {
  run({ from, each: moved, done: stop });
  playing = true;
  $('play').textContent = 'Pause';
}

function play() {
  if (playing) return pause();
  $('screen').scrollIntoView({ behavior: 'smooth', block: 'start' });
  playFrom(at >= player.duration ? 0 : at);
}

// Holds the picture and the line that is being said.
function pause() {
  cancelAnimationFrame(raf);
  raf = 0;
  playing = false;
  $('play').textContent = 'Play';
}

function seek() {
  const t = Number($('seek').value);
  if (playing) return playFrom(t);
  player.draw(t);
  moved(t);
}

// Everything is saved as it changes; this makes sure of it and goes to the list.
async function saveForLater() {
  const p = project;
  $('later').disabled = true;
  $('later').textContent = 'Saving…';
  await Promise.race([sync.flush(), new Promise((r) => { setTimeout(r, 5000); })]);
  $('later').disabled = false;
  $('later').textContent = 'Save for later';
  if (project !== p) return;
  const copied = $('notice').hidden ? '' : $('notice').textContent;
  goHome();
  if (project) return; // chose to stay
  if (copied) say(copied, true);
  else say(p.dirty ? `“${p.title}” is in your list. ${SYNC.waiting}` : `“${p.title}” is saved. Open it from this list to change it or download the video.`);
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
  stopRecording = () => {
    cancelled = true;
    stop();
    if (recorder.state !== 'inactive') recorder.stop();
  };
  const hidden = () => { if (document.hidden) stopRecording?.(); };
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    document.removeEventListener('visibilitychange', hidden);
    stream.getTracks().forEach((t) => t.stop());
    recorder = null;
    stopRecording = null;
    if ($('maker').hidden) return; // logged out meanwhile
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
  run({ each: moved, done: () => setTimeout(() => { if (recorder && recorder.state !== 'inactive') recorder.stop(); }, 300) });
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
const AUTH_KEY = 'amidst-auth';
const db = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: AUTH_KEY, detectSessionInUrl: false } });
const auth = db?.auth;

let lastState = '';
const sync = createSync({
  db,
  store,
  list: projects,
  opened: () => project,
  busy: () => playing || $('maker').inert,
  changed: () => { if (!$('maker').hidden && !$('home').hidden) listStories(); },
  updated: redraw,
  state(name, risky) {
    const text = risky && name === 'waiting' ? 'Not saved yet. Keep this page open until it is.' : SYNC[name];
    document.querySelectorAll('.sync').forEach((x) => { x.textContent = text; x.classList.toggle('bad', name === 'waiting' || name === 'unreached'); });
    // The line at the top may be off the screen, so say it once.
    if (name === 'waiting' && lastState !== name && !$('maker').inert && !$('maker').hidden) say(text);
    if (name === 'saved' && $('toast').textContent === SYNC.waiting) say('');
    lastState = name;
  },
  copied(p) {
    const text = `This story was also changed on another device, so both were kept. Yours is now “${p.title}”.`;
    if (p === project) {
      history.replaceState({ story: p.id }, '');
      $('title').value = p.title;
      $('notice').textContent = text; // stays there until you leave the story
      $('notice').hidden = false;
    } else if (!$('home').hidden) listStories();
    say(text, true);
  },
  signedOut(someoneElse) {
    if (someoneElse) { sync.close(); location.reload(); } else showLogin('Log in again.', true, false);
  }
});

const plain = (error) => (error.status === 400 ? 'That email or password is not right.'
  : error.status === 429 ? 'Too many tries. Wait a few minutes.'
    : error.status ? error.message : 'Could not connect. Check your internet and try again.');

// end is false when the login has already ended.
let leaving = Promise.resolve();
async function showLogin(message = '', bad = false, end = true) {
  document.activeElement?.blur();
  stop();
  $('settings').close();
  $('create').close();
  $('delete').close();
  $('topbar').hidden = true;
  $('maker').hidden = true;
  $('login').hidden = false;
  $('loading').hidden = true;
  stopRecording?.();
  lock(false);
  sync.close();
  project = null;
  dropDraft();
  clearPhoto();
  say('');
  $('password').value = '';
  $('change-form').reset();
  say(message, bad, 'login-status');
  say('', false, 'change-status');
  store.remove(NAME_KEY);
  if (!end || !auth) return;
  // Forget the login here first, so that it is gone even without a connection,
  // and then end it on the server.
  let was = null;
  try { was = JSON.parse(store.get(AUTH_KEY)); } catch { /* none */ }
  store.remove(AUTH_KEY);
  // Removed again after it, in case the login was just being renewed.
  leaving = auth.signOut({ scope: 'local' }).catch(() => {}).then(() => store.remove(AUTH_KEY));
  await leaving;
  if (was?.access_token) auth.admin.signOut(was.access_token, 'local').catch(() => {});
}

async function showMaker(name, id) {
  $('who').textContent = `Logged in as ${name}`;
  $('login').hidden = true;
  $('loading').hidden = false;
  await sync.open(id);
  if ($('loading').hidden) return; // logged out meanwhile
  $('loading').hidden = true;
  $('maker').hidden = false;
  $('topbar').hidden = false;
  route();
}

async function logOut() {
  $('logout').disabled = true;
  $('logout').textContent = 'Saving and logging out…';
  await Promise.race([sync.flush(), new Promise((r) => { setTimeout(r, 5000); })]);
  const left = sync.waiting;
  $('logout').disabled = false;
  $('logout').textContent = 'Log out';
  const lost = sync.atRisk;
  if (lost && !confirm('Your last changes could not be sent to your account, and there is no room to keep them on this device. Log out and lose them?')) return;
  showLogin(left && !lost ? `You are logged out. ${left === 1 ? 'One story is' : `${left} stories are`} not in your account yet. Log in again on this device to finish saving.` : 'You are logged out.', left > 0 && !lost);
}

async function enter(event) {
  event.preventDefault();
  $('enter').disabled = true;
  say('Checking…', false, 'login-status');
  try {
    await leaving;
    const { data, error } = await auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) return say(plain(error), true, 'login-status');
    const { name } = await (await post({ mode: 'login' })).json();
    store.set(NAME_KEY, name);
    $('password').value = '';
    say('', false, 'login-status');
    history.replaceState(null, ''); // logging in always starts at the list of stories
    await showMaker(name, data.user.id);
  } catch (e) {
    await showLogin(e instanceof TypeError ? plain({}) : e.message, true);
  } finally {
    $('enter').disabled = false;
  }
}

// Checks the password of whoever is logged in. Gives back what went wrong, if anything.
async function wrongPassword(password) {
  const { data: { session }, error: offline } = await auth.getSession();
  if (!session && offline?.name === 'AuthRetryableFetchError') return plain({});
  if (!session) { showLogin('Log in again.', true, false); return 'Log in again.'; }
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
  const out = await work('Thinking of ideas', { mode: 'ideas', prompt: $('plan').value.trim(), characters: castList() });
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
  $('delete').oncancel = (e) => { if ($('delete-close').disabled) e.preventDefault(); };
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
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    route();
  });
  // Typing is saved as it goes, because a phone can close the page at any time.
  const retitle = () => {
    const title = $('title').value.trim() || project.title;
    if (title === project.title) return;
    project.title = title;
    if (project.script) project.script.title = title;
    keep();
  };
  $('title').oninput = retitle;
  $('title').onchange = () => {
    retitle();
    $('title').value = project.title;
    if (!$('step-review').hidden) showReview(at);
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
  $('plan').oninput = () => { project.plan = $('plan').value; keep(); };
  $('made').oninput = () => { project.made = $('made').value; keep(); };
  $('prompt').oninput = () => { project.prompt = $('prompt').value; keep(); scriptState(); };
  $('seconds').onchange = () => { project.seconds = Number($('seconds').value); keep(); };
  $('generate').onclick = generate;
  $('ideas').onclick = suggest;
  $('write').onclick = () => writeScript();
  $('made-use').onclick = useScript;
  $('made-change').onclick = () => openChange($('change-box').hidden);
  $('made-copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('made').value); say('Script copied. Paste it in the Final script box.'); } catch { $('made').select(); say('Copying did not work. The script is selected, so copy it yourself.', true); }
  };
  $('change-box').onsubmit = (e) => {
    e.preventDefault();
    const change = $('change').value.trim();
    if (change) writeScript(change); else $('change').focus();
  };
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(scriptText()); say('Script copied.'); } catch { say('Copying did not work. Use Download script.', true); }
  };
  $('script-save').onclick = () => download(new File([scriptText()], fileName('txt'), { type: 'text/plain' }));
  $('settings-open').onclick = () => $('settings').showModal();
  $('settings-close').onclick = () => $('settings').close();
  $('settings').onclose = () => { $('change-form').reset(); say('', false, 'change-status'); };
  $('login').onsubmit = enter;
  $('logout').onclick = logOut;
  addEventListener('online', () => sync.online());
  addEventListener('focus', () => sync.refresh());
  // Another tab logged in or out, or changed a story.
  addEventListener('storage', (e) => { if (e.key === AUTH_KEY) sync.stillMe(); else sync.heard(e.key, e.newValue); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return sync.refresh();
    if (playing) pause();
    sync.flush();
  });
  addEventListener('beforeunload', (e) => { if (sync.atRisk) { e.preventDefault(); e.returnValue = ''; } });
  $('change-form').onsubmit = changePassword;
  store.remove('amidst:password'); // the old shared password
  store.remove('amidst:login');
  if (!auth) { $('login').hidden = false; $('enter').disabled = true; return say('The login could not load. Check your connection and reopen the page.', true, 'login-status'); }
  if (!window.THREE) { return say('The player could not load. Check your connection and reopen the page.', true); }
  $('loading').hidden = !store.get(AUTH_KEY);
  await Promise.race([
    Promise.all([document.fonts.load('700 80px Fredoka'), document.fonts.load('500 40px Fredoka')]),
    new Promise((r) => setTimeout(r, 3000))
  ]).catch(() => {});
  try {
    player = createPlayer($('screen'), window.THREE);
  } catch {
    $('loading').hidden = true;
    return say('This browser cannot draw 3D. Open the page in Safari.', true);
  }
  $('play').onclick = play;
  $('save').onclick = () => (video ? handOver() : record());
  $('captions').onchange = () => { const on = playing; showReview(at); if (on) playFrom(at); };
  $('seek').oninput = seek;
  $('screen').onclick = () => { if (!$('step-review').hidden) play(); };
  $('later').onclick = saveForLater;
  // Don't wait for the login to be checked, because without a connection that can
  // take a minute. Sync checks it before it does anything.
  let user = null;
  try { user = JSON.parse(store.get(AUTH_KEY)).user; } catch { /* not logged in */ }
  if (user) await showMaker(store.get(NAME_KEY) || user.email, user.id); else showLogin('', false, false);
}

start();
