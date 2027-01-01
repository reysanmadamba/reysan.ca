// Keeps one person's stories in their account (the amidst_stories table, see
// amidst-stories.sql in the backend) with a copy on this device.
//
// The rule is that work is never lost: an edit is written on this device first,
// then sent to the account, and sent again until that works. Each row has a
// version number. If another device saved a newer version in the meantime, both
// are kept and this device's one is renamed as a copy.
//
// Two tabs of one browser share the copy on this device. A tab takes over what
// the other one wrote there, and never writes over an unsent edit it hasn't seen.
//
// Saved with each story: rev, a new id for every edit, and past, the ids of the
// versions before it. They show whether two versions follow each other.
// Fields that stay on this device:
//   v      the account's version this story is based on, 0 if it isn't there yet
//   dirty  there are changes the account doesn't have
//   sent   the edits sent without hearing back
//   step   the step that was last open
//   old    comes from before stories were saved to accounts
const TABLE = 'amidst_stories';
const SOON = 800;
const RETRY = 20_000;
const STOP = new Error('logged out');

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const clean = ({ v, dirty, sent, old, step, ...data }) => JSON.parse(JSON.stringify(data, (_, x) =>
  // The database refuses these: an empty character, and half an emoji.
  (typeof x === 'string' ? x.replace(/\u0000|\p{Surrogate}/gu, '') : x)));
// Puts other content in the same object, because the page may be holding on to it.
function fill(p, x) {
  Object.keys(p).forEach((k) => delete p[k]);
  Object.assign(p, { characters: [] }, x);
}
// Turns a story into a copy with its own id. That id comes from the edit, so two
// tabs that copy the same thing end up with one copy.
const copyId = (p) => (!p.rev || p.rev.startsWith('old-') ? crypto.randomUUID() : p.rev);
function copyName(p) {
  p.title = `${p.title.slice(0, 53)} (copy)`;
  if (p.script) p.script.title = p.title;
}

// list      the stories, changed in place
// opened    gives the story that is on screen, if any
// busy      true while the story on screen can't be swapped for a newer version
// changed   the list is different now
// updated   the story on screen is different now; true if another device did it
// state     'saved', 'saving', 'waiting' (could not save to the account),
//           'loading' or 'unreached' (could not read the account)
// copied    a story was changed on two devices; the first is now a copy
// signedOut nobody is logged in any more, or (true) someone else is
export function createSync({ db, store, list, opened, busy, changed, updated, state, copied, signedOut }) {
  let me = '';
  let round = 0; // goes up at every login and logout, so that older work stops
  let line = Promise.resolve(); // one request at a time, in order
  let working = 0;
  let timer = 0;
  let again = 0;
  let failed = false; // the last save did not work
  let missed = false; // the last check did not work
  let reached = false; // the account has been read since logging in
  let pulled = 0;
  let before = []; // stories still only in the old place on this device
  const unsafe = new Set(); // ids this device had no room for
  const wrote = new Map(); // what this tab last read or wrote for each id on this device

  const find = (id) => list.find((p) => p.id === id);
  const waiting = () => list.some((p) => p.dirty);
  const tell = () => state(waiting() ? (failed ? 'waiting' : 'saving') : reached ? 'saved' : missed ? 'unreached' : 'loading', waiting() && unsafe.size > 0);

  /* ---------- the copy on this device ---------- */
  const place = () => `amidst:story:${me}:`;
  const spot = (id) => place() + id;
  const oldSpot = () => `amidst:stories:${me}`;

  // Another tab's edit that isn't in the account yet and that this tab hasn't seen.
  function unseen(p) {
    const text = store.get(spot(p.id));
    if (!text || text === wrote.get(p.id)) return null;
    const x = parse(text);
    return x?.dirty && x.rev !== p.rev ? x : null;
  }

  function put(id, text) {
    const ok = store.set(spot(id), text);
    if (ok) wrote.set(id, text);
    return ok;
  }

  function takeAway(p) {
    if (!unseen(p)) store.remove(spot(p.id));
    wrote.delete(p.id);
    unsafe.delete(p.id);
  }

  function keepHere(p) {
    const theirs = unseen(p);
    if (theirs && !p.dirty) return true;
    // From here on it counts as seen: it becomes a copy below, and only once.
    if (theirs) wrote.set(p.id, store.get(spot(p.id)));
    const text = JSON.stringify(p);
    let ok = put(p.id, text);
    if (!ok) {
      // Out of room: let go of stories the account has, oldest first.
      const safe = list.filter((x) => x !== p && !x.dirty && !unseen(x)).sort((a, b) => a.updated - b.updated);
      for (const x of safe) {
        store.remove(spot(x.id));
        wrote.delete(x.id);
        if ((ok = put(p.id, text))) break;
      }
    }
    if (ok) unsafe.delete(p.id); else unsafe.add(p.id);
    if (theirs) {
      // Both tabs changed it without seeing each other: keep both.
      const c = { ...theirs, id: copyId(theirs), v: 0, sent: [] };
      if (!find(c.id)) {
        copyName(c);
        list.push(c);
        keepHere(c);
        changed();
      }
    }
    return ok;
  }

  // Takes over what another tab stored for this story. What is stored has always
  // seen this tab's edits, because of the rule in keepHere.
  function look(id) {
    const text = store.get(spot(id));
    if (!text || text === wrote.get(id) || unsafe.has(id)) return;
    const x = parse(text);
    let p = find(id);
    if (!x?.id) return;
    wrote.set(id, text); // whatever is not taken over below, this tab already has
    const same = Boolean(p) && p.rev === x.rev;
    const newer = (x.v || 0) > (p?.v || 0);
    if (same) {
      if (p.dirty && x.dirty) p.sent = [...new Set([...(p.sent || []), ...(x.sent || [])])];
      // The other tab is still sending something the account already has.
      if (!p.dirty && x.dirty) { keepHere(p); return; }
    }
    if (p && !newer && (same ? x.dirty || !p.dirty : !x.dirty)) return;
    if (!p) { p = {}; list.push(p); }
    fill(p, x);
    if (p.dirty) later(5000); // in case the other tab is gone
    if (same) return;
    if (p === opened()) updated(false); else changed();
  }
  const lookAll = () => store.keys(place()).forEach((key) => look(key.slice(place().length)));

  function trimOld() {
    const left = before.filter((x) => { const p = find(x.id); return p?.old && p.dirty && unsafe.has(x.id); });
    if (left.length === before.length) return;
    before = left;
    if (left.length) store.set(oldSpot(), JSON.stringify(left)); else store.remove(oldSpot());
  }

  function readHere() {
    lookAll();
    const past = parse(store.get(oldSpot()));
    before = Array.isArray(past) ? past.filter(Boolean) : [];
    for (const x of before) {
      x.id ||= crypto.randomUUID();
      const p = find(x.id);
      if (p && !(x.updated > p.updated)) continue;
      // An old page that was still open changed it after it had been moved.
      if (p) { x.id = crypto.randomUUID(); copyName(x); }
      list.push({ ...x, v: 0, dirty: true, old: true, rev: `old-${x.id}-${x.updated}` });
    }
    list.forEach((p) => { p.characters ||= []; });
    list.filter((p) => p.old).forEach(keepHere);
    trimOld();
  }

  function drop(p) {
    const i = list.indexOf(p);
    if (i >= 0) list.splice(i, 1);
    takeAway(p);
    trimOld();
  }

  // Puts the account's version in place of ours.
  function replace(p, row) {
    fill(p, { ...row.data, step: p.step, id: row.id, v: row.version, dirty: false });
    keepHere(p);
  }

  /* ---------- the account ---------- */
  function queue(job) {
    const mine = round;
    working += 1;
    const turn = line.then(async () => {
      if (!me || mine !== round) throw STOP;
      const { data: { session }, error } = await db.auth.getSession();
      if (mine !== round) throw STOP;
      if (!session && error?.name === 'AuthRetryableFetchError') throw error;
      if (session?.user.id !== me) { signedOut(Boolean(session)); throw STOP; }
      return job(async (query) => {
        // Without a limit, one stuck request would hold up everything behind it.
        const res = await (AbortSignal.timeout ? query.abortSignal(AbortSignal.timeout(60_000)) : query);
        if (mine !== round) throw STOP;
        if (res.error) throw res.error;
        return res;
      });
    }).finally(() => { working -= 1; });
    line = turn.catch(() => {});
    return turn;
  }

  const rows = () => db.from(TABLE);

  async function pull(run) {
    const there = new Map();
    const had = new Set(list.filter((p) => p.v && !p.dirty).map((p) => p.id));
    for (;;) {
      const { data, count } = await run(rows().select('id,version', { count: 'exact' }).eq('user_id', me).order('id').range(there.size, there.size + 999));
      data.forEach((r) => there.set(r.id, r.version));
      if (!data.length || there.size >= count) break;
    }
    const want = [...there.keys()].filter((id) => {
      const p = find(id);
      return !p || p.old || (!p.dirty && p.v !== there.get(id));
    });
    let news = false;
    for (let i = 0; i < want.length; i += 20) {
      const { data } = await run(rows().select('id,version,data').eq('user_id', me).in('id', want.slice(i, i + 20)));
      for (const row of data) {
        const p = find(row.id);
        if (!p) { list.push({}); replace(list[list.length - 1], row); news = true; continue; }
        // Already moved to the account by this or another device, and not changed here since.
        const same = p.old && p.rev?.startsWith('old-') && (row.data.updated || 0) >= p.updated;
        if ((p.dirty && !same) || p.v >= row.version) continue;
        // If it can't be swapped now, the next check or save finds out.
        if (p === opened() && busy()) continue;
        replace(p, row);
        if (p === opened()) updated(true); else news = true;
      }
    }
    for (const p of [...list]) {
      if (had.has(p.id) && p.v && !p.dirty && !there.has(p.id) && p !== opened()) { drop(p); news = true; }
    }
    trimOld();
    return news;
  }

  // Looks for what other devices did, and keeps trying until that works.
  async function check() {
    clearTimeout(again);
    pulled = Date.now();
    try {
      const news = await queue(pull);
      reached = true;
      missed = false;
      if (news) changed();
    } catch (e) {
      if (e === STOP) return;
      console.warn('The account could not be read:', e.message);
      pulled = 0;
      missed = true;
      clearTimeout(again);
      again = setTimeout(check, RETRY);
      if (!reached) changed();
    }
    tell();
  }

  async function send(p, run) {
    for (;;) {
      look(p.id);
      if (!p.dirty || !list.includes(p)) return;
      const { rev } = p;
      // Written down before sending, in case the page closes before the answer.
      const sent = p.sent = [...new Set([...(p.sent || []), rev])].slice(-200);
      keepHere(p);
      const { data } = await run(p.v
        ? rows().update({ data: clean(p) }).eq('id', p.id).eq('user_id', me).eq('version', p.v).select('version')
        : rows().upsert({ id: p.id, user_id: me, data: clean(p) }, { onConflict: 'id', ignoreDuplicates: true }).select('version'));
      look(p.id);
      if (data.length) arrived(p, rev, data[0].version); else if (p.dirty) await settle(p, run, sent);
    }
  }

  function arrived(p, rev, version) {
    if (version > (p.v || 0)) p.v = version;
    p.sent = [];
    if (p.rev === rev) p.dirty = false;
    delete p.old;
    keepHere(p);
  }

  // The account has something other than what this story is based on.
  async function settle(p, run, sent) {
    const { data: [row] } = await run(rows().select('id,version,data').eq('id', p.id).eq('user_id', me));
    if (!row) {
      // Deleted on another device while it was being changed here: put it back.
      if (!p.v) throw new Error('it was just deleted'); // tried again later
      p.v = 0;
      p.sent = [];
      keepHere(p);
      return;
    }
    if (row.version === p.v) return; // another tab just caught up with it: send again
    // It was our own save and only the answer got lost, or ours came after it.
    if ([p.rev, ...sent, ...(p.sent || []), ...(p.past || [])].includes(row.data.rev)) { arrived(p, row.data.rev, row.version); return; }
    const copy = copyId(p);
    if (row.data.past?.includes(p.rev) || find(copy)) {
      // The same, and another device has gone on from there. Or another tab has
      // already made the copy.
      replace(p, row);
      if (p === opened()) updated(true); else changed();
      return;
    }
    takeAway(p);
    p.id = copy;
    p.v = 0;
    p.sent = [];
    delete p.old;
    copyName(p);
    keepHere(p);
    const theirs = {};
    list.push(theirs);
    replace(theirs, row);
    copied(p);
  }

  async function push(run) {
    let problem = null;
    for (const p of list.filter((x) => x.dirty)) {
      try { await send(p, run); } catch (e) {
        if (e === STOP) throw e;
        problem = e;
        console.warn('Story not saved to the account yet:', e.message);
      }
    }
    trimOld();
    for (const id of [...unsafe]) { const p = find(id); if (p) keepHere(p); else unsafe.delete(id); }
    if (problem) throw problem;
  }

  function flush() {
    clearTimeout(timer);
    if (!me) return line;
    lookAll();
    clearTimeout(timer);
    if (!waiting()) return line;
    tell();
    return queue(push).then(() => { failed = false; }, (e) => {
      if (e === STOP) return;
      failed = true;
      later(RETRY);
    }).then(() => { if (me) tell(); });
  }

  function later(ms) {
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  }

  function reset(id) {
    clearTimeout(timer);
    clearTimeout(again);
    round += 1;
    me = id;
    line = Promise.resolve();
    failed = missed = reached = false;
    pulled = 0;
    list.length = 0;
    before = [];
    unsafe.clear();
    wrote.clear();
  }

  function refresh() {
    if (!me) return;
    lookAll();
    if (Date.now() - pulled >= 5000) check();
  }

  return {
    // Loads someone's stories. Waits for the account, but not for too long: what
    // comes later is added then.
    async open(id) {
      reset(id);
      const mine = round;
      readHere();
      await Promise.race([check(), new Promise((r) => { setTimeout(r, 8000); })]);
      if (mine !== round) return;
      tell();
      if (waiting()) later(SOON);
    },
    close() {
      if (me) {
        // Leave nothing behind on a shared computer, unless it is the only copy.
        for (const key of store.keys(place())) if (!parse(store.get(key))?.dirty) store.remove(key);
        for (const p of list) if (unsafe.has(p.id)) put(p.id, JSON.stringify(p)); // there may be room now
      }
      reset('');
    },
    // Something in this story changed.
    edited(p) {
      // What is stored is what this edit was made on, unless another tab was first.
      if (!unseen(p)) wrote.set(p.id, store.get(spot(p.id)));
      if (!p.dirty && p.rev) p.past = [...(p.past || []), p.rev].slice(-50);
      p.updated = Date.now();
      p.rev = crypto.randomUUID();
      p.dirty = true;
      keepHere(p);
      later(failed ? 3000 : SOON);
      tell();
    },
    here: keepHere,
    flush,
    refresh,
    // The connection is back.
    online() {
      flush();
      pulled = 0;
      refresh();
    },
    // Another tab of this browser wrote or removed something on this device.
    heard(key, text) {
      if (!me || !key?.startsWith(place())) return;
      if (text) look(key.slice(place().length)); else pulled = 0;
      tell();
    },
    // Is the same person still logged in?
    stillMe() { if (me) queue(async () => {}).catch(() => {}); },
    // Waits for what is going on, but not for long.
    ready: () => (working ? Promise.race([line, new Promise((r) => { setTimeout(r, 2500); })]) : Promise.resolve()),
    // Asks go() right before it, because it may have to wait for its turn. Gives
    // back false if the answer was no.
    remove(p, go = () => true) {
      return queue(async (run) => {
        if (!go()) return false;
        await run(rows().delete().eq('id', p.id).eq('user_id', me));
        store.remove(spot(p.id));
        drop(p);
        return true;
      });
    },
    get reached() { return reached; },
    get waiting() { return list.filter((p) => p.dirty).length; },
    get atRisk() { return list.some((p) => p.dirty && unsafe.has(p.id)); }
  };
}
