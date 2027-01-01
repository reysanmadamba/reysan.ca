// reysan.ca/amidst: type an idea, Claude writes the story (through the backend,
// which holds the API key and checks each person's login), this page plays it and
// records it as a video.
import { createPlayer } from './engine.js?v=2';
import { SAMPLE } from './sample.js?v=1';

const API = 'https://reysan-ca-backend-77ah.vercel.app/api/me?action=amidst';
const SAVED_KEY = 'amidst:last';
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
let busy = false;
let recorder = null;
let video = null; // the recorded file, once there is one

function say(message, bad = false, where = 'status') {
  $(where).textContent = message;
  $(where).classList.toggle('bad', bad);
}

// Private browsing can block storage; the page still works without it.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
};

function chips(list) {
  $('chips').replaceChildren(...list.map((idea) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = idea;
    b.onclick = () => { $('prompt').value = idea; };
    return b;
  }));
}

/* ---------- player ---------- */
function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
}
function run(done) {
  stop();
  let start = null;
  let drawn = -1;
  const tick = (now) => {
    if (start === null) start = now;
    const t = Math.min((now - start) / 1000, player.duration);
    // 30 frames a second is what gets recorded, and it is easier on a phone.
    if (t - drawn >= 1 / 31 || t >= player.duration) { player.draw(t); drawn = t; }
    if (t < player.duration) raf = requestAnimationFrame(tick);
    else { raf = 0; done?.(); }
  };
  raf = requestAnimationFrame(tick);
}

function resetSave() {
  video = null;
  $('save').textContent = 'Save video';
}

function show(story) {
  stop();
  player.captions = $('captions').value;
  const s = player.load(story);
  resetSave();
  const names = Object.fromEntries(s.cast.map((c) => [c.id, c.name]));
  const lines = s.beats.flatMap((b) => [b.narration, b.line && `${names[b.speaker] || 'Voice'}: ${b.line}`]).filter(Boolean);
  $('script').replaceChildren(...[s.title, ...lines, s.endCard].filter(Boolean).map((l) => {
    const p = document.createElement('p');
    p.textContent = l;
    return p;
  }));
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
    if (cancelled || !chunks.length) { resetSave(); return say('Recording stopped. Keep this screen open and try Save again.', true); }
    const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
    const name = (player.story.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'story') + '.' + ext;
    video = new File(chunks, name, { type: type.split(';')[0] });
    $('save').textContent = navigator.canShare?.({ files: [video] }) ? 'Save to Photos' : 'Download video';
    say(`Your video is ready (${(video.size / 1e6).toFixed(1)} MB). Tap ${$('save').textContent}.`);
  };
  document.addEventListener('visibilitychange', hidden);
  lock(true);
  say(`Recording, about ${Math.ceil(player.duration)} seconds. Keep this screen open.`);
  $('screen').scrollIntoView({ behavior: 'smooth', block: 'center' });
  player.draw(0);
  recorder.start(1000);
  run(() => setTimeout(() => { if (recorder && recorder.state !== 'inactive') recorder.stop(); }, 300));
}

async function handOver() {
  if (navigator.canShare?.({ files: [video] })) {
    try {
      await navigator.share({ files: [video] });
      say('In the share sheet, Save Video puts it in Photos.');
    } catch (e) {
      if (e.name !== 'AbortError') say('Sharing did not work. Try again.', true);
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(video);
  a.download = video.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

function lock(on) {
  busy = on;
  ['generate', 'ideas', 'play', 'save', 'captions', 'logout'].forEach((id) => { $(id).disabled = on; });
}

/* ---------- logging in ---------- */
// Its own storage key, so logging in or out here leaves the other reysan.ca pages alone.
const auth = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: 'amidst-auth', detectSessionInUrl: false } }).auth;

const plain = (error) => (error.status === 400 ? 'That email or password is not right.'
  : error.status === 429 ? 'Too many tries. Wait a few minutes.'
    : error.status ? error.message : 'Could not connect. Check your internet and try again.');

async function showLogin(message = '', bad = false) {
  stop();
  $('maker').hidden = true;
  $('login').hidden = false;
  $('password').value = '';
  $('change-form').reset();
  say(message, bad, 'login-status');
  say('', false, 'change-status');
  store.remove(NAME_KEY);
  await auth?.signOut({ scope: 'local' });
}

function showMaker(name) {
  $('who').textContent = `Logged in as ${name}`;
  $('login').hidden = true;
  $('maker').hidden = false;
}

async function enter(event) {
  event.preventDefault();
  $('enter').disabled = true;
  say('Checking…', false, 'login-status');
  try {
    const { error } = await auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) return say(plain(error), true, 'login-status');
    const { name } = await (await post({ mode: 'login' })).json();
    store.set(NAME_KEY, name);
    $('password').value = '';
    say('', false, 'login-status');
    showMaker(name);
  } catch (e) {
    await showLogin(e instanceof TypeError ? plain({}) : e.message, true);
  } finally {
    $('enter').disabled = false;
  }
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
    const { data: { session } } = await auth.getSession();
    if (!session) return showLogin('Log in again.', true);
    const check = await auth.signInWithPassword({ email: session.user.email, password: old });
    if (check.error) return tell(check.error.status === 400 ? 'Your current password is not right.' : plain(check.error));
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

async function generate() {
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); return say('Type what should happen first, or tap an idea.', true); }
  lock(true);
  stop();
  const began = Date.now();
  const timer = setInterval(() => say(`Claude is writing your story… ${Math.round((Date.now() - began) / 1000)}s. Keep this screen open.`), 1000);
  say('Claude is writing your story…');
  try {
    const out = await ask({ mode: 'story', prompt, seconds: Number($('seconds').value), model: $('model').value });
    clearInterval(timer);
    show(out.story);
    const info = `This story cost ${money(out.costUsd)}. The videos are silent with captions, so add sound when you post.`;
    $('info').textContent = info;
    store.set(SAVED_KEY, JSON.stringify({ story: out.story, info }));
    say('Done. Tap Play, then Save video.');
    $('screen').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    say(e.message, true);
  } finally {
    clearInterval(timer);
    lock(false);
  }
}

async function suggest() {
  lock(true);
  say('Thinking of ideas…');
  try {
    const out = await ask({ mode: 'ideas', prompt: $('prompt').value.trim() });
    chips(out.ideas);
    say('Tap an idea to use it.');
  } catch (e) {
    say(e.message, true);
  } finally {
    lock(false);
  }
}

/* ---------- start ---------- */
async function start() {
  chips(IDEAS);
  $('generate').onclick = generate;
  $('ideas').onclick = suggest;
  $('login').onsubmit = enter;
  $('logout').onclick = () => showLogin('You are logged out.');
  $('change-form').onsubmit = changePassword;
  store.remove('amidst:password'); // the old shared password
  store.remove('amidst:login');
  if (!auth) { $('login').hidden = false; $('enter').disabled = true; return say('The login could not load. Check your connection and reopen the page.', true, 'login-status'); }
  const { data: { session } } = await auth.getSession();
  if (session) showMaker(store.get(NAME_KEY) || session.user.email); else showLogin();

  if (!window.THREE) { lock(true); return say('The player could not load. Check your connection and reopen the page.', true); }
  await Promise.race([
    Promise.all([document.fonts.load('700 80px Fredoka'), document.fonts.load('500 40px Fredoka')]),
    new Promise((r) => setTimeout(r, 3000))
  ]).catch(() => {});
  try {
    player = createPlayer($('screen'), window.THREE);
  } catch {
    lock(true);
    return say('This browser cannot draw 3D. Open the page in Safari.', true);
  }
  try {
    const saved = JSON.parse(store.get(SAVED_KEY));
    show(saved.story);
    $('info').textContent = saved.info;
  } catch {
    show(SAMPLE);
  }
  $('play').onclick = () => { if (!busy) run(); };
  $('save').onclick = () => { if (!busy) (video ? handOver() : record()); };
  $('captions').onchange = () => { stop(); player.captions = $('captions').value; player.draw(Math.min(1.5, player.duration)); resetSave(); };
}

start();
