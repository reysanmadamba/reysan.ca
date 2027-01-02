// lib/amidst-script.js
//
// Finished scripts for the story maker. Claude writes one from someone's rough
// ideas, they change what they like, and then the video is made from it word for
// word. This is how one looks:
//
//   Place: A coffee shop, early morning
//
//   SHOT 1 (Wide shot, 3 seconds)
//   We see: Mochi marches in wearing a tiny apron.
//   Narrator: Mochi just got a job.
//   Mochi: I will guard it with my life.
//
// People write these by hand too, and paste back the voice script from the Review
// step, so reading one is forgiving.
//
// reysan.ca/amidst/script.js is an exact copy, so the page can show how a script is
// understood before anything is paid for. Change both together.

export const CAMERAS = { wide: 'Wide shot', medium: 'Medium shot', close: 'Close-up', low: 'Low angle', high: 'High angle', orbit: 'Moving around' };
const CAMERA_WORDS = [['close', /\bclose/i], ['low', /\blow\b/i], ['high', /\b(high|overhead|top|bird)/i], ['orbit', /\b(moving|orbit|around|tracking|pan)/i], ['medium', /\b(medium|mid)\b/i], ['wide', /\b(wide|establishing|full)\b/i]];
const cameraIn = (s) => CAMERA_WORDS.find(([, words]) => words.test(s))?.[0] || '';
const secondsIn = (s) => Number(s.match(/(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/i)?.[1]) || 0;

// The page cuts off anything longer in one shot, so longer lines are shared out.
const MAX_WORDS = 100;
export const MAX_SHOTS = 34;
export const MAX_SECONDS = 180;

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const same = (s) => squash(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const join = (a, b) => [a, squash(b)].filter(Boolean).join(' ');

// The time the words need, the same way engine.js on the page counts it.
export function speechSeconds({ narration, line }) {
  const said = [narration, line].filter(Boolean).map((w) => Math.max(0.7, w.split(' ').length * 0.4 + 0.15));
  return said.length ? 0.5 + said.reduce((a, b) => a + b, 0) + (said.length - 1) * 0.35 : 0;
}
export const shotSeconds = (s) => Math.round(Math.max(s.seconds || 0, speechSeconds(s), 1.2) * 10) / 10;

// Cuts a long line after a sentence if it can, otherwise a comma, otherwise a word.
function pieces(words) {
  const out = [];
  let rest = squash(words);
  while (rest.length > MAX_WORDS) {
    const part = rest.slice(0, MAX_WORDS + 1);
    const at = [/^.*[.!?…]["'”’)]*(?=\s)/u, /^.*[,;:–—-](?=\s)/u, /^.*\S(?=\s)/u].map((r) => part.match(r)?.[0].length || 0).find((n) => n > 25) || MAX_WORDS;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  return rest ? [...out, rest] : out;
}

const SEE = /^(we see|see|action|visuals?|picture|shows?|on screen|description|scene)$/;
const NARRATOR = /^(narrator|narration|voice ?over|v ?o)$/;
const ASIDE = /^(sounds?|sound effects?|sfx|fx|audio|bgm|(background |bg )?music|background|(on screen |screen )?text|text (on|over) ?screen|text overlay|title card|super|notes?|effects?|mood|vibe|tone|place|setting|location|time|props?|transitions?|cut to|fade (in|out|to)|angle|camera (angle|movement|move|shot)|lighting|expressions?|characters?|cast|idea|hook|then|next|after|first|last|finally|ending|tips?)$/;
const SKIP = /^(title|length|total length|total time|caption|captions|hashtags?|cta)$/;
// Nothing but a camera and a time, such as "Close up" or "Wide shot, 3 seconds".
const CAMERA_ONLY = /^(?:(?:extreme )?(?:wide|medium|mid|close|low|high|full|establishing|overhead|tracking|moving)(?: (?:up|shot|angle|around|view))*|\d+(?:\.\d+)? ?(?:s|secs?|seconds?))$/;
const cameraOnly = (s) => { const all = s.split(/[,/]/).map((p) => squash(p.toLowerCase().replace(/[^a-z0-9. ]+/g, ' ')).replace(/\.$/, '')).filter(Boolean); return all.length > 0 && all.every((p) => CAMERA_ONLY.test(p)); };
// "The Coffee Shop Owner" is a name, "He sees a sign" is not.
const isName = (label) => { const all = squash(label).split(' '); return all.length <= 3 || (all.length <= 6 && /^\p{Lu}/u.test(all[0]) && all.every((w) => w.length <= 3 || !/^\p{Ll}/u.test(w))); };

// Reads a finished script. Gives null for anything else, such as a plain idea.
// names are the characters that are already in the story.
export function readScript(text, names = []) {
  const known = new Set(names.map(same));
  const shots = [];
  const about = [];
  let endCard = '';
  let shot = null; // the numbered shot being read; it becomes more than one when its words don't fit in one
  let labelled = false;
  let talk = null; // who is talking and the words so far; they can go on in the next rows
  let at = 0; // where the last shot ended, for scripts that say "3-6s"
  let numbered = false;

  const part = (more) => { const p = { camera: shot.camera, seconds: 0, see: '', narration: '', who: '', line: '', ...more }; shot.parts.push(p); return p; };
  const say = (who, words) => {
    words = squash(words).replace(/^\*([^*]*)\*$/, '$1');
    const act = (note) => { shot.see = join(shot.see, `${who || 'Narrator'}: ${note}.`); return ''; };
    while (/^[([][^)\]]*[)\]]/.test(words)) words = squash(words.replace(/^[([]([^)\]]*)[)\]]/, (_, note) => act(note)));
    words = words.replace(/([.!?…]["”’']?)\s*[([]([^)\].!?]{1,30})[)\]]$/, (_, end, note) => end + act(note));
    for (const piece of pieces(words.replace(/^["“”]([^"“”]*)["“”]$/, '$1'))) {
      let p = shot.parts.at(-1);
      // The narrator is always heard before the line, one of each in a shot.
      if (who ? p.line : p.narration || p.line) p = part();
      if (who) Object.assign(p, { who, line: piece }); else p.narration = piece;
    }
  };

  const finish = () => { const t = talk; talk = null; if (t?.words) say(t.who, t.words); };
  const start = () => { shot = { camera: '', seconds: 0, see: '', parts: [] }; shots.push(shot); };

  const read = (row) => {
    const [, tag, words] = row.match(/^((?:[^:([]|[([][^)\]]*[)\]])+?)\s*:\s*(.*)$/) || [];
    const how = tag?.match(/[([]([^)\]]*)[)\]]/)?.[1];
    const name = squash(tag?.replace(/[([][^)\]]*[)\]]/g, '').replace(/^\W*\*|\*$/g, '')).replace(/\s+(says|said|asks|shouts|whispers|yells|thinks)$/i, '');
    const key = name.length <= 40 && /\p{L}/u.test(name) ? same(name) : '';
    const narrator = NARRATOR.test(key) && !known.has(key);
    if (/^end(ing)? card$/.test(key)) { finish(); endCard = words; return; }
    if (!shot) {
      if (/^(characters?|cast|voices?)$/.test(key)) castList = true;
      if (!(narrator && words && !castList)) { if (!SKIP.test(key)) about.push(row); return; }
      start(); part();
    }
    if (key) {
      if (SEE.test(key)) { finish(); labelled = true; shot.see = join(shot.see, words); return; }
      if (key === 'camera') { finish(); shot.camera = cameraIn(words) || shot.camera; if (!cameraIn(words)) shot.see = join(shot.see, words); return; }
      if (/^(seconds|length|duration)$/.test(key)) { finish(); shot.seconds = parseFloat(words) || shot.seconds; return; }
      if (!known.has(key)) {
        if (SKIP.test(key)) return finish();
        if (ASIDE.test(key)) { finish(); shot.see = join(shot.see, row); return; }
        if (cameraOnly(name)) { finish(); shot.camera ||= cameraIn(name); if (words) read(words); return; }
        if (/^(dialogue|dialog|line|lines)$/.test(key) && /^[^:]{1,40}:/.test(words)) return read(words);
      }
      // "He sees a sign: OPEN" is something we see, not someone talking.
      if (narrator || known.has(key) || isName(name)) {
        finish();
        if (how) shot.see = join(shot.see, `${name}: ${how}.`);
        talk = { who: narrator ? '' : name, words };
        return;
      }
      finish();
    }
    // A name on its own row, with the words under it.
    const alone = squash(row.replace(/[([][^)\]]*[)\]]/g, ''));
    if (known.has(same(alone)) || NARRATOR.test(same(alone))) { finish(); talk = { who: known.has(same(alone)) ? alone : '', words: '' }; return; }
    if (talk && !/^[([]/.test(row) && !(talk.words && [...known].some((n) => same(row).startsWith(n + ' ')))) { talk.words = join(talk.words, row); return; }
    finish();
    shot.see = join(shot.see, row.replace(/^[([](.*)[)\]]$/, '$1'));
  };

  let castList = false;
  for (const raw of String(text || '').split(/\r\n|\r|\n/)) {
    const row = squash(raw.replace(/\*\*|__|`/g, '')).replace(/^(?:[#>•*-]+\s+)+/, '').replace(/^\d+:\d\d(?:\.\d+)?\s+(?=\S)(?![ap]\.?m\b)/i, '');
    if (!row || /^-{3,}$/.test(row)) { if (talk?.words) finish(); continue; }
    if (/^talk [\d.]+s, then pause [\d.]+s$/i.test(row)) continue;

    const head = row.match(/^\W*(?:shot|scene)\s*#?\s*\d+[a-z]?\b[.)\]]*\s*(.*)$/i) || row.match(/^\W*(?:hook|intro|outro)\b\s*((?:[([].*)?)$/i);
    if (head) {
      finish();
      numbered ||= /\d/.test(row);
      start();
      let rest = /[([]/.test(head[1]) ? head[1] : head[1].replace(/[)\]]$/, '');
      const time = rest.match(/(\d+):(\d+(?:\.\d+)?)\s*(?:to|-|–)\s*(\d+):(\d+(?:\.\d+)?)/);
      if (time) {
        shot.seconds = Math.max(0, time[3] * 60 + Number(time[4]) - time[1] * 60 - Number(time[2]));
        rest = squash(rest.replace(time[0], ' '));
      }
      // "3-6s" is a place in the video when it goes on from the shot before, otherwise it is a length.
      const span = rest.match(/(\d+(?:\.\d+)?)\s*s?\s*(?:to|-|–|—)\s*(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)\b/i);
      if (span && Number(span[2]) > Number(span[1]) && (Number(span[1]) === at || (at && Number(span[1]) > at))) {
        at = Number(span[2]);
        rest = rest.replace(span[0], `${Math.round((at - span[1]) * 10) / 10}s`);
      }
      const [, inside, after] = rest.match(/^[\s:.–—-]*[([]([^)\]]*)[)\]][\s:.–—-]*(.*)$/) || (known.has(same(rest.split(':')[0])) && [null, '', rest]) || rest.match(/^[\s–—-]*([^:]{0,40}):\s*(.*)$/) || [null, rest.length < 40 && cameraIn(rest) ? rest : '', rest.length < 40 && cameraIn(rest) ? '' : rest.replace(/^[\s.–—-]+/, '')];
      const named = !inside && cameraOnly(after) ? after : inside;
      shot.camera = cameraIn(named);
      shot.seconds = secondsIn(named) || shot.seconds;
      if (inside && !shot.camera && !secondsIn(inside)) shot.see = join(shot.see, inside + '.');
      part();
      if (after && named !== after) { if (/^[^:]{1,40}:/.test(after)) read(after); else shot.see = join(shot.see, after); }
      continue;
    }
    read(row);
  }
  finish();
  if (!numbered) return null;

  const out = shots.flatMap((s) => s.parts.map((p) => ({ ...p, camera: s.camera, see: s.see.slice(0, 400), seconds: s.parts.length > 1 ? 0 : Math.min(12, s.seconds) }))).filter((s) => s.see || s.narration || s.line);
  // Shots without any words may just be a plan, unless they say what we see.
  if (!out.length || !(labelled || out.some((s) => s.narration || s.line))) return null;
  return { about: about.join(' ').slice(0, 600), endCard: squash(endCard).slice(0, 60), shots: out };
}

// The script as text, for people to read, change and copy.
export function writeScript({ place, shots }) {
  return [
    ...(squash(place) ? [`Place: ${squash(place)}`, ''] : []),
    ...shots.flatMap((s, i) => {
      const clean = { narration: squash(s.narrator), line: squash(s.line), seconds: Math.min(12, Number(s.seconds) || 3) };
      const seconds = Math.ceil(shotSeconds(clean) * 2) / 2;
      return [
        `SHOT ${i + 1} (${CAMERAS[s.camera] || CAMERAS.medium}, ${seconds} seconds)`,
        `We see: ${squash(s.see)}`,
        ...(clean.narration ? [`Narrator: ${clean.narration}`] : []),
        ...(clean.line ? [`${squash(s.speaker).replace(/:/g, '') || 'Voice'}: ${clean.line}`] : []),
        ''
      ];
    })
  ].join('\n').trim();
}

// The same script for Claude, one numbered line for each shot of the video.
export const forDirector = ({ about, shots }) => [
  ...(about ? [about, ''] : []),
  ...shots.map((s, i) => [
    `${i + 1}.`,
    s.camera && `Camera: ${CAMERAS[s.camera]}.`,
    s.seconds && `${shotSeconds(s)} seconds.`,
    s.see && `We see: ${s.see}`,
    s.narration && `Narrator: "${s.narration}"`,
    s.line && `${s.who} says: "${s.line}"`
  ].filter(Boolean).join(' '))
].join('\n');

// Puts the script's own words, cameras and lengths on the shots Claude directed.
export function followScript(story, script, characters) {
  const everyone = [...characters, ...story.extras];
  const ids = new Set(everyone.map((c) => c.id));
  const exact = (name) => everyone.find((c) => same(c.name) === same(name) || same(c.id) === same(name))?.id || '';
  const firstName = (name) => {
    const first = everyone.filter((c) => same(c.name).split(' ')[0] === same(name).split(' ')[0]);
    return first.length === 1 ? first[0].id : '';
  };
  const direct = (tight) => script.shots.flatMap((s, i) => {
    const mine = story.beats.filter((b) => b.number === i + 1);
    const first = mine[0] || { seconds: 3, shot: 'medium', focus: '', note: '', speaker: '', effect: 'none', actions: [] };
    const speaker = s.line ? exact(s.who) || (ids.has(first.speaker) ? first.speaker : '') || firstName(s.who) : '';
    return [
      { ...first, seconds: s.seconds || tight ? shotSeconds(s) : Math.max(shotSeconds(s), Math.min(5, first.seconds || 3)), shot: s.camera || first.shot, focus: first.focus || speaker || 'all', note: s.see || first.note, narration: s.narration, speaker, line: s.line },
      ...(tight ? [] : mine.slice(1)).map((b) => ({ ...b, narration: '', speaker: '', line: '' }))
    ].map(({ number, ...b }) => b);
  });
  // The page stops at its limits, so a long script gets only the time its words need.
  let beats = direct(false);
  if (beats.length > MAX_SHOTS || beats.reduce((sum, b) => sum + b.seconds, 0) > MAX_SECONDS) beats = direct(true);
  return { ...story, beats, endCard: script.endCard };
}
