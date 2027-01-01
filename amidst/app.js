// reysan.ca/amidst: type an idea, Claude writes the story (through the backend,
// which holds the API key and checks the team password), this page plays it and
// records it as a video.
import { createPlayer } from './engine.js?v=2';
import { SAMPLE } from './sample.js?v=1';

const API = 'https://reysan-ca-backend-77ah.vercel.app/api/me?action=amidst';
const SAVED_KEY = 'amidst:last';
const PASSWORD_KEY = 'amidst:password';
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

function say(message, bad = false) {
  $('status').textContent = message;
  $('status').classList.toggle('bad', bad);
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
  ['generate', 'ideas', 'play', 'save', 'captions'].forEach((id) => { $(id).disabled = on; });
}

/* ---------- talking to Claude ---------- */
function forget() {
  store.remove(PASSWORD_KEY);
  $('password').value = '';
  $('password-box').hidden = false;
  $('forget').hidden = true;
}

// The backend answers with one JSON line at a time, so long writes don't time out.
async function ask(body) {
  const password = $('password').value || store.get(PASSWORD_KEY);
  if (!password) {
    $('password-box').hidden = false;
    $('password').focus();
    throw new Error('Type the team password first.');
  }
  const res = await fetch(API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, password })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    if (res.status === 401) forget();
    throw new Error(err.error || `The writer is unavailable (${res.status}).`);
  }
  // The password was accepted, so keep it for next time.
  store.set(PASSWORD_KEY, password);
  $('password-box').hidden = true;
  $('forget').hidden = false;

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
  $('forget').onclick = () => { forget(); say('Password forgotten on this phone.'); };
  if (store.get(PASSWORD_KEY)) { $('password-box').hidden = true; $('forget').hidden = false; }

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
