'use strict';

const CONFIG = {
  // Your own Supabase project introduces the two devices to each other. This key is made to be public.
  supabaseUrl: 'https://bmjwmteytlpoengbixfj.supabase.co',
  supabaseKey: 'sb_publishable_GCOw-7Wn434_9Rp3tsTHiQ_-nZ675Pa',
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
    // Networks that block direct calls need a relay. Add it here once you have one:
    // { urls: 'turn:relay.example.com:3478', username: '...', credential: '...' },
  ],
  beatEvery: 20 * 1000,
  refreshEvery: 30 * 60 * 1000,
  checkInEvery: 4 * 60 * 60 * 1000,
  driftEvery: 60 * 1000,
  cameraSlow: 15 * 1000,
};

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const onTV = /SMART-?TV|Tizen/i.test(navigator.userAgent);
const screens = ['choose', 'home-setup', 'home-stage', 'caller-setup', 'caller-ready', 'caller-stage'];
const show = (name) => { if (name !== 'home-setup') closePreview(); screens.forEach((s) => { $(s).hidden = s !== name; }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Other pages on this site share the same storage, so these names carry a prefix.
const saved = {
  get: (name) => localStorage.getItem(`petcall-${name}`) || '',
  set: (name, value) => localStorage.setItem(`petcall-${name}`, value),
  clear: (name) => localStorage.removeItem(`petcall-${name}`),
};
const readSaved = (name, other) => { try { return JSON.parse(saved.get(name)) ?? other; } catch { return other; } };
const keepSaved = () => navigator.storage?.persist?.().catch(() => {}); // Asks the browser not to clear the codes by itself.
// Lets home tell a phone that lost its connection from somebody else calling.
const deviceId = () => { if (!saved.get('device')) saved.set('device', randomHex(8)); return saved.get('device'); };

/* ---------- The code, and the keys made from it ---------- */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (s) => Uint8Array.from(String(s).match(/[0-9a-f]{2}/g) || [], (h) => parseInt(h, 16));
const randomHex = (n) => toHex(crypto.getRandomValues(new Uint8Array(n)));
const makeCode = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => ALPHABET[b & 31]).join('');
const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const prettyCode = (c) => c.match(/.{1,4}/g).join('-');
const validCode = (c) => c.length === 16 && [...c].every((ch) => ALPHABET.includes(ch));

// One part becomes the address the phone calls. The other stays secret and proves who is calling.
async function deriveKeys(code) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('pet-call-v2'), iterations: 250000 }, base, 384));
  return {
    room: toHex(bits.slice(0, 16)),
    key: await crypto.subtle.importKey('raw', bits.slice(16), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
  };
}

// Only a scrambled form of the password is kept.
async function scramble(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: 250000 }, base, 256)));
}

/* ---------- Signaling over Supabase Realtime: stays connected and reconnects by itself ---------- */

class Signal {
  constructor({ room, id, onMessage, onOnline }) {
    Object.assign(this, { topic: `realtime:petcall-${room}`, id, onMessage, onOnline });
    this.online = false; this.stopped = false; this.delay = 1000; this.refs = 0;
    this.receiving = Promise.resolve();
    this.wake = () => { this.delay = 1000; this.connect(); };
    addEventListener('online', this.wake);
    this.connect();
  }
  // Also refreshes a working connection.
  connect() {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.drop();
    const query = new URLSearchParams({ apikey: CONFIG.supabaseKey, vsn: '1.0.0' });
    const ws = this.ws = new WebSocket(`${CONFIG.supabaseUrl.replace(/^http/, 'ws')}/realtime/v1/websocket?${query}`);
    this.opening = setTimeout(() => this.lost(ws), 12000);
    ws.onopen = () => this.push('phx_join', { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } });
    ws.onmessage = (e) => { if (ws === this.ws) this.receive(ws, e.data); };
    ws.onclose = ws.onerror = () => this.lost(ws);
  }
  receive(ws, raw) {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const { topic, event, payload, ref } = msg;
    if (topic === 'phoenix') { clearTimeout(this.silence); return; }
    if (topic !== this.topic) return;
    if (event === 'phx_reply' && ref === this.joinRef) {
      if (payload.status !== 'ok') { console.warn('Could not join:', payload.response?.reason); this.lost(ws); return; }
      clearTimeout(this.opening); this.delay = 1000;
      this.beat = setInterval(() => this.heartbeat(ws), CONFIG.beatEvery);
      this.setOnline(true);
    } else if (event === 'phx_close' || event === 'phx_error') {
      this.lost(ws);
    } else if (event === 'broadcast' && payload.payload?.to === this.id) {
      const { type, body, from } = payload.payload;
      this.receiving = this.receiving
        .then(() => this.onMessage(type, body, from))
        .catch((err) => console.warn('Message ignored:', err.message));
    }
  }
  // An unanswered heartbeat means the link is dead, even if it still looks open.
  heartbeat(ws) {
    this.push('heartbeat', {}, 'phoenix');
    clearTimeout(this.silence); this.silence = setTimeout(() => this.lost(ws), CONFIG.beatEvery / 2);
  }
  push(event, payload, topic = this.topic) {
    const ref = String(++this.refs);
    if (event === 'phx_join') this.joinRef = ref;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ topic, event, payload, ref, join_ref: topic === this.topic ? this.joinRef : null }));
  }
  send(type, to, body) { if (this.online) this.push('broadcast', { type: 'broadcast', event: 'call', payload: { type, to, from: this.id, body } }); }
  setOnline(value) { if (this.online !== value) { this.online = value; this.onOnline?.(value); } }
  drop() {
    clearTimeout(this.opening); clearTimeout(this.silence); clearInterval(this.beat);
    const ws = this.ws; this.ws = null;
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; ws.close(); }
  }
  lost(ws) {
    if (ws !== this.ws) return;
    this.drop(); this.setOnline(false);
    if (this.stopped) return;
    this.retry = setTimeout(() => this.connect(), this.delay);
    this.delay = Math.min(this.delay * 2, 60000);
  }
  stop() { this.stopped = true; clearTimeout(this.retry); removeEventListener('online', this.wake); this.drop(); this.setOnline(false); }
}

/* ---------- One video link, checked with the code before any picture or sound is sent ---------- */

const OTHER = { home: 'caller', caller: 'home' };

// Every certificate fingerprint in a description. Both sides sign them, so a swapped certificate is caught.
const prints = (d) => [...new Set((d.sdp.match(/^a=fingerprint:.*$/gm) || []).map((s) => s.trim().toLowerCase()))].sort().join();

class Link {
  constructor({ role, callId, key, sendIce, onReady, onBye, onState, onView }) {
    Object.assign(this, { role, callId, key, sendIce, onReady, onBye, onState, onView });
    this.early = []; this.held = []; this.announced = false; this.ready = false; this.closed = false;
    this.nonce = randomHex(16); this.remote = new MediaStream();
    // Messages can arrive a moment before the browser reports the descriptions they are checked against, so they wait.
    this.hearing = new Promise((go) => { this.described = go; });
    const pc = this.pc = new RTCPeerConnection({
      iceServers: CONFIG.iceServers, iceTransportPolicy: params.has('relay') ? 'relay' : 'all',
    });
    // No tracks yet. attach() adds them after the code check.
    if (role === 'caller') for (const kind of ['audio', 'video']) pc.addTransceiver(kind, { direction: 'sendrecv' });
    const ctl = this.ctl = pc.createDataChannel('ctl', { negotiated: true, id: 0 });
    ctl.onopen = () => this.say({ t: 'hello', nonce: this.nonce });
    ctl.onclose = () => { if (!this.closed) this.onState('failed'); };
    ctl.onmessage = (e) => {
      this.hearing = this.hearing.then(() => this.hear(JSON.parse(e.data))).catch((err) => console.warn('Check failed:', err.message));
    };
    pc.onicecandidate = ({ candidate: c }) => {
      if (!c?.candidate) return;
      if (this.announced) this.sendIce(c.toJSON()); else this.held.push(c.toJSON());
    };
    pc.ontrack = (e) => this.remote.addTrack(e.track);
    pc.onconnectionstatechange = () => this.onState(pc.connectionState);
  }
  settle() { if (this.pc.localDescription && this.pc.remoteDescription) this.described(); }
  // The offer or answer has to go out before the network routes that belong to it.
  announce(send) { send(); this.announced = true; this.held.splice(0).forEach((c) => this.sendIce(c)); this.settle(); }
  async setRemote(description) {
    await this.pc.setRemoteDescription(description);
    this.settle();
    for (const c of this.early.splice(0)) await this.pc.addIceCandidate(c);
  }
  async addIce(candidate) {
    if (this.pc.remoteDescription) await this.pc.addIceCandidate(candidate);
    else this.early.push(candidate);
  }
  attach(stream) {
    return Promise.all(this.pc.getTransceivers().map((t) =>
      t.sender.replaceTrack(stream.getTracks().find((x) => x.kind === t.receiver.track.kind) || null)));
  }
  say(msg) { if (this.ctl.readyState === 'open') this.ctl.send(JSON.stringify(msg)); }
  transcript(role) {
    const mine = [this.nonce, prints(this.pc.localDescription)];
    const theirs = [this.theirNonce, prints(this.pc.remoteDescription)];
    const sides = this.role === 'caller' ? [mine, theirs] : [theirs, mine];
    return new TextEncoder().encode(JSON.stringify(['pet-call-v2', role, this.callId, ...sides]));
  }
  async hear(msg) {
    if (this.closed) return;
    if (msg.t === 'hello' && !this.theirNonce) {
      this.theirNonce = String(msg.nonce);
      const mac = await crypto.subtle.sign('HMAC', this.key, this.transcript(this.role));
      this.say({ t: 'proof', mac: toHex(new Uint8Array(mac)) });
    } else if (msg.t === 'proof' && this.theirNonce && !this.ready) {
      const good = await crypto.subtle.verify('HMAC', this.key, fromHex(msg.mac), this.transcript(OTHER[this.role]));
      if (this.closed) return;
      if (!good) { this.onState('refused'); return; }
      this.ready = true; this.onReady();
    } else if (msg.t === 'view' && this.ready) {
      this.onView?.(Number(msg.shape));
    } else if (msg.t === 'bye') {
      this.onBye(msg.why);
    }
  }
  close(bye) {
    if (this.closed) return;
    if (bye) this.say({ t: 'bye', why: bye });
    this.closed = true;
    const { pc, ctl } = this;
    pc.onconnectionstatechange = pc.onicecandidate = pc.ontrack = ctl.onopen = ctl.onclose = ctl.onmessage = null;
    if (bye) setTimeout(() => pc.close(), 250); else pc.close(); // Leaves the goodbye time to go out.
  }
}

/* ---------- Shared helpers ---------- */

async function playVideo(el, stream) {
  if (el.srcObject !== stream) el.srcObject = stream;
  try { await el.play(); }
  catch (err) { if (err.name === 'NotAllowedError') { el.muted = true; await el.play().catch(() => {}); } }
}

function mediaProblem(err) {
  if (err.name === 'NotAllowedError') return 'The camera or microphone is blocked. Allow both for this site in Settings, then try again.';
  if (err.name === 'NotFoundError') return 'No camera or microphone was found on this device.';
  if (err.name === 'NotReadableError') return 'Another app is using the camera. Close it, then try again.';
  return `The camera could not start (${err.name}).`;
}

let wakeLock = null; let wantAwake = false;
async function keepAwake(on) {
  wantAwake = on;
  if (!on) { wakeLock?.release().catch(() => {}); wakeLock = null; return; }
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (err) { console.warn('Wake lock refused:', err.name); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (wantAwake) keepAwake(true);
  if (home.running && !home.link && !home.next) home.signal?.connect();
});

/* ---------- The device that stays home ---------- */

// "next" is a call still being checked. It becomes "link" only once the phone proves it has the code.
const home = { stream: null, signal: null, key: null, link: null, next: null, seen: new Set(), refresh: 0, checkInTimer: 0, drift: 0, running: false, recovering: false };

const PICTURE = { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24 } };
const SOUND = { echoCancellation: true, noiseSuppression: false, autoGainControl: true }; // Noise suppression would hide purring and whining.
const isSilent = (stream) => !stream.getAudioTracks().length;
// Browsers refuse both when one is missing, so a camera without a microphone gets a try of its own.
async function homeMedia(needSound = false) {
  try { return await navigator.mediaDevices.getUserMedia({ video: PICTURE, audio: SOUND }); }
  catch (err) {
    if (needSound || (!onTV && err.name !== 'NotFoundError')) throw err;
    try { return await navigator.mediaDevices.getUserMedia({ video: PICTURE }); }
    catch { return navigator.mediaDevices.getUserMedia({ video: true }); }
  }
}
// Says what the browser can see, so a missing webcam and a browser that hides it are easy to tell apart.
async function homeProblem(err) {
  if (!onTV && err.name !== 'NotFoundError') return mediaProblem(err);
  const kinds = await navigator.mediaDevices.enumerateDevices().then((list) => list.map((d) => d.kind), () => []);
  const sees = `${onTV ? 'The TV browser' : 'This browser'} sees ${kinds.includes('videoinput') ? 'a camera' : 'no camera'} and ${kinds.includes('audioinput') ? 'a microphone' : 'no microphone'}.`;
  if (err.name === 'NotFoundError') return `${sees} ${onTV ? 'Plug the webcam straight into the TV, restart the TV and try again. If this stays the same, the TV does not let its browser use a camera.' : 'Plug one in, then try again.'}`;
  if (err.name === 'NotAllowedError') return `${sees} The TV blocked the camera. If it never asked you to allow it, its browser cannot use one.`;
  return `${sees} ${mediaProblem(err)}`;
}
// Supabase pauses free projects whose database looks unused, so home makes a tiny request a few times a day.
const checkIn = () => fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/check_in`, {
  method: 'POST', headers: { apikey: CONFIG.supabaseKey, 'content-type': 'application/json' }, body: '{}',
}).catch(() => {});
const homeLive = (on) => home.stream?.getTracks().forEach((t) => { t.enabled = on; });

// The camera stays reserved between calls, because nobody is there to tap Allow again.
async function openHomeCamera(needSound) {
  home.stream = takePreview() || await homeMedia(needSound);
  homeLive(false);
  home.stream.getTracks().forEach((t) => { t.onended = recoverHomeCamera; });
}
async function recoverHomeCamera() {
  if (!home.running || home.recovering) return;
  home.recovering = true;
  const hadSound = home.stream && !isSilent(home.stream);
  for (let tries = 0; home.running; tries++) {
    try {
      home.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
      await openHomeCamera(hadSound && tries < 6); // Gives a microphone that was there half a minute to come back.
      if (home.link) { homeLive(true); await home.link.attach(home.stream); }
      break;
    } catch (err) { console.warn('Camera retry:', err.name); await wait(5000); }
  }
  home.recovering = false; homeState();
}
// A microphone that shows up later joins in by itself.
let plugged = 0;
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  clearTimeout(plugged);
  plugged = setTimeout(async () => {
    if (!home.running || home.recovering || !home.stream || !isSilent(home.stream)) return;
    if ((await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'audioinput')) recoverHomeCamera();
  }, 1500);
});

// Some browsers never answer when they cannot use a camera, so say something while waiting.
async function askCamera(open) {
  const slow = setTimeout(() => { $('home-note').textContent = 'Still waiting for the camera. If nothing on the screen asks you to allow it, this browser cannot use a camera.'; }, CONFIG.cameraSlow);
  try { return await open(); } finally { clearTimeout(slow); }
}

// The setup screen can show what the camera sees, which helps to aim it. Starting then takes over the same camera.
let preview = null;
function takePreview() {
  const stream = preview; preview = null;
  if (stream?.getTracks().every((t) => t.readyState === 'live')) return stream;
  stream?.getTracks().forEach((t) => t.stop());
  return null;
}
function closePreview() {
  preview?.getTracks().forEach((t) => t.stop()); preview = null;
  $('camera-view').srcObject = null; $('camera-view').hidden = true; $('camera-check').hidden = false;
}
async function openPreview() {
  $('camera-check').disabled = $('home-start').disabled = true; $('home-note').textContent = 'Starting the camera';
  try {
    preview = await askCamera(() => homeMedia());
    if ($('home-setup').hidden) closePreview();
    else { $('camera-view').srcObject = preview; $('camera-view').hidden = false; $('camera-check').hidden = true; $('home-note').textContent = isSilent(preview) ? 'The camera works, but there is no microphone. You will see him and he will hear you, but you will not hear him.' : setupNote(); }
  } catch (err) { $('home-note').textContent = await homeProblem(err); }
  $('camera-check').disabled = $('home-start').disabled = false;
}

function homeState() {
  $('home-state').textContent = home.next ? 'Connecting your call' : home.signal?.online ? `Waiting for calls${home.stream && isSilent(home.stream) ? ' (no microphone)' : ''}` : 'Offline, reconnecting';
}

// He should see a face as big as the screen allows. Filling a wide screen from an upright phone would cut off
// the forehead and chin, so at least this much of the picture's height stays visible.
const KEEP_HEIGHT = 0.45;
function fitFace() {
  const video = $('home-remote'); const { clientWidth, clientHeight } = $('home-stage');
  if (!video.videoWidth || !clientHeight) return;
  const width = Math.min(clientWidth, clientHeight * video.videoWidth / video.videoHeight / KEEP_HEIGHT);
  video.style.width = `${width}px`;
  home.link?.say({ t: 'view', shape: width / clientHeight }); // The phone's small preview then shows what he sees.
}
for (const type of ['loadedmetadata', 'resize']) $('home-remote').addEventListener(type, fitFace);
addEventListener('resize', fitFace);
// On a Mac or TV this hides the browser's bars, so the picture gets the whole screen. Touch screens skip it.
let filling = null;
const fillScreen = () => {
  if ((onTV || matchMedia('(pointer: fine)').matches) && !document.fullscreenElement) filling = document.documentElement.requestFullscreen?.().catch(() => {});
};
// A camera can fail before the screen has finished filling, so this waits for that first.
const leaveFullScreen = async () => { await filling; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };

function dropHomeLink(link, bye) {
  clearTimeout(link.timer); link.close(bye);
  if (home.next === link) home.next = null;
  if (home.link === link) {
    home.link = null; homeLive(false);
    $('home-remote').srcObject = null; $('home-idle').hidden = false;
  }
  homeState();
}

async function onHomeMessage(type, payload, from) {
  const callId = payload.connectionId;
  if (type === 'CANDIDATE') {
    const link = [home.next, home.link].find((l) => l?.callId === callId);
    if (link?.from === from) await link.addIce(payload.candidate);
    return;
  }
  if (type !== 'OFFER' || !callId || home.seen.has(callId)) return;
  home.seen.add(callId);
  // One watcher at a time. Only the device that is already watching may call again, to repair its own call.
  if (home.link && home.link.from !== from) { home.signal?.send('BUSY', from, { connectionId: callId }); return; }
  if (home.next) dropHomeLink(home.next);
  const link = home.next = new Link({
    role: 'home', callId, key: home.key,
    sendIce: (candidate) => home.signal?.send('CANDIDATE', from, { candidate, connectionId: callId }),
    onReady: () => { // The only place the camera turns on.
      clearTimeout(link.timer);
      if (home.link) dropHomeLink(home.link, 'moved');
      home.next = null; home.link = link;
      homeLive(true); link.attach(home.stream);
      playVideo($('home-remote'), link.remote);
      $('home-idle').hidden = true;
    },
    onBye: () => dropHomeLink(link),
    onState: (state) => {
      clearTimeout(link.timer);
      if (['failed', 'closed', 'refused'].includes(state)) dropHomeLink(link);
      else if (state !== 'connected' || !link.ready) link.timer = setTimeout(() => dropHomeLink(link), state === 'disconnected' ? 12000 : 20000);
    },
  });
  link.from = from;
  link.timer = setTimeout(() => dropHomeLink(link), 20000);
  homeState();
  await link.setRemote(payload.sdp);
  link.pc.getTransceivers().forEach((t) => { t.direction = 'sendrecv'; });
  await link.pc.setLocalDescription(await link.pc.createAnswer());
  if (link.closed) return;
  link.announce(() => home.signal?.send('ANSWER', from, { sdp: link.pc.localDescription.toJSON(), connectionId: callId }));
}

// Two tabs answering with the same code would confuse the phone, so only one at a time may wait.
let leaveSeat = () => {};
const takeSeat = () => new Promise((got) => {
  if (!navigator.locks) { got(true); return; }
  navigator.locks.request('petcall-home', { ifAvailable: true }, (seat) => {
    got(!!seat);
    return seat && new Promise((leave) => { leaveSeat = leave; });
  }).catch(() => got(true));
});

// Returns what went wrong, or nothing once it is waiting for calls.
async function startHome() {
  $('home-start').disabled = true; $('home-note').textContent = 'Starting';
  fillScreen();
  const giveUp = (note) => { leaveFullScreen(); $('home-note').textContent = note; $('home-start').disabled = false; };
  if (!await takeSeat()) { giveUp('Another tab on this device is already waiting for calls. Use that one, or close it.'); return 'Taken'; }
  home.running = true;
  try { await askCamera(() => openHomeCamera()); }
  catch (err) { home.running = false; leaveSeat(); giveUp(await homeProblem(err)); return err.name; }
  saved.set('waiting', 'yes'); keepSaved();
  const { room, key } = await deriveKeys(saved.get('code'));
  home.key = key;
  home.signal = new Signal({ room, id: 'home', onMessage: onHomeMessage, onOnline: homeState });
  // Nobody is home to notice a stuck connection, so renew it regularly while idle.
  home.refresh = setInterval(() => { if (!home.link && !home.next) home.signal.connect(); }, CONFIG.refreshEvery);
  checkIn(); home.checkInTimer = setInterval(checkIn, CONFIG.checkInEvery);
  // The waiting text wanders, so it cannot leave a mark on a screen that stays on for days.
  const wander = (range, unit) => `${((Math.random() - 0.5) * range).toFixed(1)}${unit}`;
  home.drift = setInterval(() => { $('home-idle').style.transform = `translate(${wander(20, 'vw')}, ${wander(60, 'vh')})`; }, CONFIG.driftEvery);
  $('home-start').disabled = false; $('home-note').textContent = '';
  $('home-stop').textContent = hasKeyboard() ? 'Type quit to stop' : 'Press and hold for 3 seconds to stop';
  show('home-stage'); homeState(); keepAwake(true);
  return '';
}

// After a refresh nobody may be home to press Start, so a device that was waiting goes back to it by itself.
async function resumeHome() {
  while (saved.get('waiting') && !$('home-setup').hidden) {
    const inUse = $('home-start').disabled || preview || !$('lock').hidden;
    const problem = inUse ? 'InUse' : await startHome();
    if (!problem || problem === 'NotAllowedError') return;
    await wait(3000);
  }
}

function stopHome() {
  saved.clear('waiting'); leaveSeat();
  home.running = false; clearInterval(home.refresh); clearInterval(home.checkInTimer); clearInterval(home.drift);
  for (const link of [home.next, home.link]) if (link) dropHomeLink(link, true);
  home.signal?.stop(); home.signal = null;
  home.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); }); home.stream = null;
  leaveFullScreen(); keepAwake(false); $('home-exit').hidden = true; openHomeSetup();
}

// Paws press trackpads, so a computer stops only when someone types the word.
const hasKeyboard = () => !onTV && matchMedia('(pointer: fine)').matches;
let typed = ''; let typedAt = 0;
addEventListener('keydown', (e) => {
  if ($('home-stage').hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key?.length !== 1) return;
  typed = ((e.timeStamp - typedAt > 3000 ? '' : typed) + e.key.toLowerCase()).slice(-4); typedAt = e.timeStamp;
  if (typed === 'quit') { typed = ''; stopHome(); }
});
// Swiping on a trackpad can go back a page, and pinching zooms. Neither may happen here.
$('home-stage').addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

// Phones, tablets and TVs have no keys, so there it takes a long hold and then a second tap.
let holdTimer = 0; let exitTimer = 0;
$('home-stage').addEventListener('pointerdown', (e) => {
  if (hasKeyboard() || e.target.closest('#home-exit')) return;
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    $('home-exit').hidden = false;
    clearTimeout(exitTimer); exitTimer = setTimeout(() => { $('home-exit').hidden = true; }, 8000);
  }, 3000);
});
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) $('home-stage').addEventListener(type, () => clearTimeout(holdTimer));
$('home-stage').addEventListener('contextmenu', (e) => e.preventDefault());
// A camera question or the Esc key can bring the bars back. One click hides them again.
$('home-stage').addEventListener('click', () => { if (home.running && $('home-exit').hidden) fillScreen(); });

const setupNote = () => (onTV ? 'Set Auto Power Off to Off in the TV settings, or the TV will switch itself off.'
  : 'wakeLock' in navigator ? '' : 'This device cannot keep itself awake. Set Auto-Lock to Never in Settings.');
function openHomeSetup() {
  if (!validCode(saved.get('code'))) saved.set('code', makeCode());
  $('home-code').textContent = prettyCode(saved.get('code'));
  $('home-note').textContent = setupNote();
  $('new-code').textContent = readSaved('lock', null) ? 'Make a new code' : 'Set a password';
  $('lock').hidden = true;
  show('home-setup');
}

// A new code cuts off every phone that has the old one, so it takes a password.
function openLock() {
  const isSet = !!readSaved('lock', null);
  $('lock-title').textContent = isSet ? 'Enter the password to make a new code' : 'Choose a password';
  $('lock-help').textContent = isSet ? 'The old code stops working. Your phone will need the new one.' : 'You will need it to make a new code. Write it down, because this page cannot show it again.';
  $('lock-ok').textContent = isSet ? 'Make a new code' : 'Save password';
  $('lock-twice-row').hidden = isSet; $('lock-word').value = $('lock-twice').value = $('lock-note').textContent = '';
  $('lock').hidden = false; $('lock-word').focus();
}
async function submitLock() {
  const kept = readSaved('lock', null); const word = $('lock-word').value;
  const problem = kept ? '' : word.length < 4 ? 'Use at least 4 letters or numbers.' : word !== $('lock-twice').value ? 'The two passwords are not the same.' : '';
  $('lock-note').textContent = problem;
  if (problem) return;
  $('lock-ok').disabled = true;
  try {
    const salt = kept?.salt || randomHex(16); const print = await scramble(word, salt);
    if (kept && print !== kept.print) { await wait(1000); $('lock-note').textContent = 'Wrong password. The code has not changed.'; return; }
    if (kept) saved.set('code', makeCode()); else saved.set('lock', JSON.stringify({ salt, print }));
    keepSaved(); openHomeSetup();
    $('home-note').textContent = kept ? 'New code made. The old one no longer works.' : 'Password saved. The code has not changed.';
  } finally { $('lock-ok').disabled = false; }
}

/* ---------- The phone you travel with ---------- */

// Every device at home has its own code, so the phone keeps one entry per room.
const rooms = () => readSaved('rooms', []);
const saveRooms = (list) => { saved.set('rooms', JSON.stringify(list)); keepSaved(); };
const sameRoom = (a, b) => a.toLowerCase() === b.toLowerCase();

const caller = {
  room: '', stream: null, signal: null, key: null, link: null, serial: 0,
  active: false, tries: 0, answered: false, wasLive: false, redial: 0, onlineLimit: 0,
};
const callStatus = (text) => { $('call-status').textContent = text; $('call-status').classList.toggle('fine', text === 'Connected'); };
// Hiding covers only what you see on the phone. Your picture is still sent.
const clearView = (on) => $('caller-stage').classList.toggle('clear', on);
function hideMe(on) {
  $('caller-stage').classList.toggle('no-self', on);
  $('hide-me').textContent = on ? 'Show me' : 'Hide me';
}
const lockRooms = (on) => document.querySelectorAll('#rooms button').forEach((b) => { b.disabled = on; });

function previewAs(shape) {
  if (!(shape > 0.2 && shape < 5)) return;
  $('self').style.aspectRatio = shape; $('self').classList.toggle('wide', shape > 1);
}

function openCaller(note = '') {
  const list = rooms();
  if (!list.length) { openRooms(); return; }
  $('rooms').replaceChildren(...list.map((room) => {
    const button = document.createElement('button');
    button.className = 'primary'; button.textContent = `Call ${room.name}`; button.onclick = () => startCall(room);
    return button;
  }));
  $('call-note').textContent = note; show('caller-ready');
}

function openRooms(note = '') {
  const list = rooms();
  $('room-input').value = ['Living room', 'Bedroom'].find((name) => !list.some((r) => sameRoom(r.name, name))) || '';
  $('code-input').value = ''; $('code-note').textContent = note;
  $('saved-rooms').replaceChildren(...list.map((room) => {
    const row = document.createElement('div'); const name = document.createElement('span'); const remove = document.createElement('button');
    row.className = 'row saved'; name.textContent = room.name;
    remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove ${room.name}`);
    remove.onclick = () => { saveRooms(rooms().filter((r) => !sameRoom(r.name, room.name))); openRooms(`${room.name} removed.`); };
    row.append(name, remove); return row;
  }));
  $('rooms-done').hidden = !list.length; show('caller-setup');
}

function dropCallerLink(bye) {
  const link = caller.link; caller.link = null;
  if (link) { clearTimeout(link.timer); link.close(bye); }
}

function endCall(note = '') {
  caller.active = false;
  clearTimeout(caller.redial); clearTimeout(caller.onlineLimit);
  dropCallerLink(true);
  caller.signal?.stop(); caller.signal = null;
  caller.stream?.getTracks().forEach((t) => t.stop()); caller.stream = null;
  $('caller-remote').srcObject = null; $('self').srcObject = null;
  keepAwake(false); openCaller(note);
}

function retryCall() {
  if (!caller.active) return;
  dropCallerLink();
  if (caller.tries >= (caller.wasLive ? 8 : 2)) {
    endCall(caller.wasLive ? 'The call dropped and would not come back. Try again in a minute.'
      : caller.answered ? `${caller.room} answered, but this network blocked the video. Switch between Wi-Fi and mobile data, then call again.`
      : `${caller.room} is not answering. Check that the device is on, online and showing "Waiting for calls", and that the code matches.`);
    return;
  }
  callStatus(caller.wasLive ? 'Reconnecting' : 'Still trying');
  clearTimeout(caller.redial); caller.redial = setTimeout(dial, 1500);
}

async function dial() {
  if (!caller.active) return;
  dropCallerLink();
  caller.tries += 1;
  const callId = `mc_${randomHex(8)}`;
  const link = caller.link = new Link({
    role: 'caller', callId, key: caller.key,
    sendIce: (candidate) => caller.signal?.send('CANDIDATE', 'home', { candidate, connectionId: callId }),
    onReady: () => {
      clearTimeout(link.timer);
      caller.tries = 0; caller.wasLive = true;
      link.attach(caller.stream);
      playVideo($('caller-remote'), link.remote);
      callStatus('Connected');
    },
    onBye: (why) => endCall(why === 'moved' ? 'This call moved to another window on this device.' : `${caller.room} stopped taking calls.`),
    onView: previewAs,
    onState: (state) => {
      if (state === 'failed' || state === 'closed') retryCall();
      else if (state === 'refused') endCall('The device that answered does not have your code, so the call was stopped.');
      else if (state === 'disconnected') { callStatus('Weak connection'); clearTimeout(link.timer); link.timer = setTimeout(retryCall, 6000); }
      else if (state === 'connected' && link.ready) { clearTimeout(link.timer); callStatus('Connected'); }
    },
  });
  link.timer = setTimeout(retryCall, 8000); // Nobody answered.
  await link.pc.setLocalDescription(await link.pc.createOffer());
  if (link.closed) return;
  link.announce(() => caller.signal?.send('OFFER', 'home', { sdp: link.pc.localDescription.toJSON(), connectionId: callId }));
}

async function onCallerMessage(type, payload) {
  const link = caller.link;
  if (!link || payload.connectionId !== link.callId) return;
  if (type === 'ANSWER' && !link.pc.remoteDescription) {
    caller.answered = true;
    clearTimeout(link.timer); link.timer = setTimeout(retryCall, 15000); // Answered, so now the video has to get through.
    await link.setRemote(payload.sdp);
  } else if (type === 'CANDIDATE') {
    await link.addIce(payload.candidate);
  } else if (type === 'BUSY') {
    endCall(`Cannot connect. Someone is watching ${caller.room} right now.`);
  }
}

async function startCall({ name, code }) {
  const serial = ++caller.serial;
  lockRooms(true); $('call-note').textContent = 'Starting your camera';
  try {
    caller.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) { lockRooms(false); $('call-note').textContent = mediaProblem(err); return; }
  Object.assign(caller, { room: name, active: true, tries: 0, answered: false, wasLive: false });
  $('mute').setAttribute('aria-pressed', 'false'); $('mute').textContent = 'Mute me';
  clearView(false); hideMe(!!saved.get('hide-me'));
  previewAs(0.75); callStatus(`Calling ${name}`); show('caller-stage'); keepAwake(true);
  playVideo($('self'), caller.stream);
  const { room, key } = await deriveKeys(code);
  if (!caller.active || serial !== caller.serial) return;
  caller.key = key;
  let dialed = false;
  caller.signal = new Signal({
    room, id: `phone-${deviceId()}`, onMessage: onCallerMessage,
    onOnline: (on) => { if (on && !dialed) { dialed = true; clearTimeout(caller.onlineLimit); dial(); } },
  });
  caller.onlineLimit = setTimeout(() => endCall('This phone could not get online. Check your connection, then call again.'), 20000);
}

addEventListener('pagehide', () => caller.link?.close(true));

/* ---------- Buttons and start-up ---------- */

$('pick-home').onclick = () => { saved.set('role', 'home'); openHomeSetup(); };
$('pick-caller').onclick = () => { saved.set('role', 'caller'); openCaller(); };
$('home-start').onclick = startHome;
$('exit-yes').onclick = stopHome;
$('exit-no').onclick = () => { $('home-exit').hidden = true; };
$('new-code').onclick = openLock;
$('lock').onsubmit = (e) => { e.preventDefault(); if (!$('lock-ok').disabled) submitLock(); };
$('lock-cancel').onclick = () => { $('lock').hidden = true; };
$('camera-check').onclick = openPreview;
$('copy-code').onclick = async () => {
  try { await navigator.clipboard.writeText($('home-code').textContent); $('home-note').textContent = 'Code copied.'; }
  catch { $('home-note').textContent = 'Copying is blocked. Press and hold the code to copy it.'; }
};
$('save-code').onclick = () => {
  const name = $('room-input').value.trim().replace(/\s+/g, ' ');
  const code = cleanCode($('code-input').value);
  const list = rooms();
  const twin = list.find((r) => r.code === code && !sameRoom(r.name, name));
  const problem = !name ? 'Give the room a name, such as Living room.'
    : !validCode(code) ? 'That code is not right. It has 16 letters and numbers, and never uses I, O, 0 or 1.'
    : twin ? `That is the code for ${twin.name}. Each device at home shows its own code.` : '';
  $('code-note').textContent = problem;
  if (problem) return;
  const at = list.findIndex((r) => sameRoom(r.name, name)); // Saving a room again replaces its code.
  list.splice(at < 0 ? list.length : at, 1, { name, code });
  saveRooms(list); openCaller(`${name} saved.`);
};
$('edit-rooms').onclick = () => openRooms();
$('rooms-done').onclick = () => openCaller();
$('hang-up').onclick = () => endCall();
$('hide-me').onclick = () => {
  if (saved.get('hide-me')) saved.clear('hide-me'); else saved.set('hide-me', 'yes');
  hideMe(!!saved.get('hide-me'));
};
// A tap on the picture clears everything off it, and another tap brings it back.
$('caller-stage').addEventListener('click', (e) => { if (!e.target.closest('#call-bar')) clearView(!$('caller-stage').classList.contains('clear')); });
$('mute').onclick = () => {
  const muted = $('mute').getAttribute('aria-pressed') !== 'true';
  caller.stream?.getAudioTracks().forEach((t) => { t.enabled = !muted; });
  $('mute').setAttribute('aria-pressed', String(muted)); $('mute').textContent = muted ? 'Unmute me' : 'Mute me';
};
document.querySelectorAll('[data-reset]').forEach((b) => {
  b.onclick = () => { saved.clear('role'); saved.clear('waiting'); $('choose-note').textContent = ''; show('choose'); };
});

(function init() {
  const problem = !window.isSecureContext ? 'Video calls need a secure (https) address.'
    : !navigator.mediaDevices?.getUserMedia ? 'This browser does not let websites use a camera. Use a phone, tablet or computer instead.'
    : !window.RTCPeerConnection ? 'This browser cannot make video calls. Use a phone, tablet or computer instead.' : '';
  if (problem) {
    $('choose-note').textContent = problem;
    $('pick-home').disabled = $('pick-caller').disabled = true;
    show('choose');
    return;
  }
  const role = saved.get('role');
  if (role === 'home') { openHomeSetup(); resumeHome(); }
  else if (role === 'caller') openCaller();
  else show('choose');
})();
