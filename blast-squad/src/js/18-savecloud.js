// ---------- Cloud save: accounts that carry progress between devices ----------
// Optional. The game still saves in the browser (18-save.js); a signed-in player's save is also kept
// in the cloud, so logging in on another device continues from the same progress.
//
// Backend: a free Supabase project (https://supabase.com), called through its REST endpoint (no
// SDK, so the game stays one self-contained file). tools/supabase-setup.sql creates two tables and
// five functions there; the game only ever calls those functions (signup, login, load, save,
// logout), which check the password or the session token themselves. Setup steps are in the README
// ("Accounts and cloud save"). Paste the project's two public values here:
const CLOUD_CONFIG = {
  supabaseUrl: 'https://xjyxvarpdefvjquahauh.supabase.co', // Supabase dashboard -> Project Settings -> Data API -> Project URL (https://xxxx.supabase.co)
  supabaseKey: 'sb_publishable_JsxNvmelHyFgZSnCn7WJ6w_IeItHKKq', // Supabase dashboard -> Project Settings -> API Keys -> Publishable key (sb_publishable_...)
  // Alternative backend: a Firebase project (Authentication with email + password, and one
  // Firestore document per account, saves/{uid}). Used when the two values above are empty.
  apiKey: '', // Firebase console -> Project settings -> General -> Web API key
  projectId: '', // Firebase console -> Project settings -> General -> Project ID
};
// (window.BLAST_CLOUD = { supabaseUrl, supabaseKey, apiKey, projectId, ... } replaces it; tests use that.)
//
// Hosted as a Claude artifact (a claude.ai link) the page cannot reach Firebase. There the accounts
// live in the artifact's own database, inside the private area of whoever is signed in to Claude
// (data/users/<claude id>/acct-<game id>): the player still creates an ID with a password, logs in
// and logs out, and an ID works on every device that opens the link with the same Claude account.
// Nobody else can read that area, the page's owner included, so the password check (a salted
// PBKDF2 hash stored with the account) is a lock between people sharing one Claude account, not
// the thing that protects the data. That store has no conditional write, so each upload re-reads
// the version first (see putClaude).
//
// With Supabase (and as an artifact) players sign up with an ID and a password; a forgotten
// password cannot be reset. With Firebase an email address works too: a plain ID is stored as
// <id>@CLOUD_ID_DOMAIN, since Firebase accounts are keyed by email, and only a real email address
// can reset its password.
//
// What is synced: everything in SAVE except `settings` (sound, button size... belong to the device)
// and `pending` (a match in progress belongs to the device playing it).
// How: after every saveGame() the save is uploaded a moment later. Each upload names the cloud
// version it was based on (Firestore's updateTime precondition), so two devices can never silently
// overwrite each other: the one that is behind downloads first. If both have new progress (one
// played offline), the player picks which one to keep.
//   Cloud.start()                     at boot: resume the session and sync
//   Cloud.signup(id, pw) / login(id, pw) / logout(force) / resetPassword(email) / syncNow()
//   Cloud.info() -> { configured, signedIn, expired, label, status, last, error }
//   Cloud.touch()                     called by saveGame()        Cloud.poke()   called when the lobby shows
//   Cloud.onChange = () => {}         status changed (UI repaints)
//   Cloud.onAdopt = () => {}          SAVE was replaced by the cloud copy (UI and settings refresh)
//   Cloud.canSwap = () => bool        is it a good moment to replace SAVE / show a question?
//   Cloud.ask = (local, cloud) => Promise<'local' | 'cloud'>   the player settles a conflict
const CLOUD_KEY = 'blastsquad.cloud';
const CLOUD_ID_DOMAIN = 'blastsquad.example';

class CloudError extends Error {
  constructor(code, http, status, detail) { super(code); this.code = code; this.http = http || 0; this.status = status || ''; this.detail = detail || ''; }
}

const Cloud = (() => {
  const C = { onChange: null, onAdopt: null, canSwap: null, ask: null };
  // session: { uid, email, refresh, id, exp, base, sig, sentSig, dirty, last }
  //   refresh '' = the session ended (password changed elsewhere...): log in again to continue
  //   base: updateTime of the cloud version this device last matched; sig: signature of that content
  //   sentSig: signature of the last upload attempted (its answer may have been lost on page close)
  let st = null;
  let status = 'idle'; // idle | syncing | synced | offline | waiting | error
  let lastError = '';
  let timer = 0;
  let chain = Promise.resolve();
  // Claude artifact mode: the viewer's own document in the artifact database, once it is known.
  const hosted = typeof window !== 'undefined' && !!window.claude && typeof window.claude.use === 'function';
  let cdoc = null; // the logged-in account's document
  let cdb = null, cuid = ''; // the database and the viewer's Claude id, once known
  let hostedState = hosted ? 'connecting' : ''; // connecting | ready | unavailable | readonly

  const cfg = () => {
    const o = (typeof window !== 'undefined' && window.BLAST_CLOUD) || {};
    // an override replaces CLOUD_CONFIG as a whole (tests pick one backend that way)
    const base = typeof window !== 'undefined' && window.BLAST_CLOUD ? {} : CLOUD_CONFIG;
    return {
      supabaseUrl: String(o.supabaseUrl || base.supabaseUrl || '').trim().replace(/\/+$/, ''),
      supabaseKey: String(o.supabaseKey || base.supabaseKey || '').trim(),
      apiKey: o.apiKey || base.apiKey,
      projectId: o.projectId || base.projectId,
      authUrl: o.authUrl || 'https://identitytoolkit.googleapis.com/v1/',
      tokenUrl: o.tokenUrl || 'https://securetoken.googleapis.com/v1/token',
      storeUrl: o.storeUrl || 'https://firestore.googleapis.com/v1/',
    };
  };
  const supa = () => { if (hosted) return false; const c = cfg(); return !!(c.supabaseUrl && c.supabaseKey); };
  const idOnly = () => hosted || supa(); // no email addresses, no password reset
  const configured = () => { if (hosted || supa()) return true; const c = cfg(); return !!(c.apiKey && c.projectId); };
  const signedIn = () => !!(st && st.refresh) && (!hosted || !!cdoc);
  const docUrl = () => { const c = cfg(); return `${c.storeUrl}projects/${encodeURIComponent(c.projectId)}/databases/(default)/documents/saves/${encodeURIComponent(st.uid)}`; };

  function persist() {
    try {
      if (st) localStorage.setItem(CLOUD_KEY, JSON.stringify(st)); else localStorage.removeItem(CLOUD_KEY);
    } catch (e) { /* storage blocked */ }
  }
  function setStatus(s, err) {
    status = s;
    lastError = err || '';
    if (C.onChange) { try { C.onChange(); } catch (e) { /* UI not ready */ } }
  }

  // ---- what is uploaded ----
  function payload() {
    const o = Object.assign({}, SAVE);
    delete o.settings;
    delete o.pending;
    return JSON.stringify(o);
  }
  const sigOf = (s) => s.length + ':' + hashStr(s);
  // A save nobody has played on: the cloud copy replaces it without asking.
  function isFresh(s) {
    return !(s.stats && s.stats.played) && !s.road && !(s.pass && (s.pass.xp || s.pass.claimed)) && Object.keys(s.brawlers || {}).length <= 1 && !s.hiTotal;
  }
  function summary(s, at) {
    let tro = 0;
    const bs = s.brawlers || {};
    for (const k in bs) tro += Math.max(0, bs[k].tro | 0);
    return { name: String(s.name || ''), trophies: tro, brawlers: Object.keys(bs).length, played: (s.stats && s.stats.played) | 0, coins: s.coins | 0, at: at || 0 };
  }

  // ---- HTTP ----
  async function http(method, url, body, o) {
    o = o || {};
    const headers = {};
    if (body != null) headers['Content-Type'] = o.form ? 'application/x-www-form-urlencoded' : 'application/json';
    if (o.token) headers.Authorization = 'Bearer ' + o.token;
    if (o.apikey) headers.apikey = o.apikey;
    let res;
    try {
      res = await fetch(url, { method, headers, body: body == null ? undefined : o.form ? body : JSON.stringify(body), keepalive: !!o.keepalive, cache: 'no-store' });
    } catch (e) { throw new CloudError('offline'); }
    let j = null;
    try { j = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      const er = (j && j.error) || {};
      const m = String(er.message || er.status || res.status);
      if (o.apikey) throw new CloudError(j && /^PGRST20[25]$|^42883$/.test(String(j.code)) ? 'nosetup' : res.status === 401 || res.status === 403 ? 'badkey' : 'server', res.status, String((j && j.code) || ''), String((j && j.message) || ''));
      throw new CloudError(m.split(/[ :]/)[0] || 'error', res.status, String(er.status || ''), m);
    }
    return j || {};
  }

  // Sign-in tokens last an hour; the refresh token renews them.
  async function idToken(force) {
    if (!signedIn()) throw new CloudError('signedout');
    if (!force && st.id && st.exp - Date.now() > 60000) return st.id;
    const c = cfg();
    let j;
    try {
      j = await http('POST', c.tokenUrl + '?key=' + encodeURIComponent(c.apiKey), 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(st.refresh), { form: true });
    } catch (e) {
      if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|MISSING_REFRESH_TOKEN|INVALID_GRANT_TYPE/.test(e.code)) { st.refresh = ''; st.id = ''; persist(); throw new CloudError('expired'); }
      throw e;
    }
    st.id = j.id_token;
    st.refresh = j.refresh_token || st.refresh;
    st.exp = Date.now() + (+j.expires_in || 3600) * 1000;
    persist();
    return st.id;
  }
  // A Firestore call; a rejected token is renewed once.
  async function store(method, query, body, keepalive) {
    const url = docUrl() + (query ? '?' + query : '');
    try {
      return await http(method, url, body, { token: await idToken(), keepalive });
    } catch (e) {
      if (e.http !== 401) throw e;
      return http(method, url, body, { token: await idToken(true), keepalive });
    }
  }

  // ---- Supabase: the functions of tools/supabase-setup.sql ----
  async function rpc(fn, args, keepalive) {
    const c = cfg();
    const j = await http('POST', `${c.supabaseUrl}/rest/v1/rpc/${fn}`, args, { apikey: c.supabaseKey, keepalive });
    if (j && j.error) {
      if (j.error === 'session') { if (st) { st.refresh = ''; persist(); } throw new CloudError('expired'); }
      throw new CloudError({ taken: 'EMAIL_EXISTS', wrong: 'INVALID_LOGIN_CREDENTIALS', weak: 'WEAK_PASSWORD', badid: 'badid', locked: 'TOO_MANY_ATTEMPTS_TRY_LATER', conflict: 'conflict', toobig: 'quota' }[j.error] || 'server');
    }
    return j || {};
  }
  async function fetchSupa() {
    const j = await rpc('bs_load', { p_token: st.refresh });
    if (typeof j.data !== 'string' || !j.data) return null;
    return { data: j.data, time: String(j.rev || 0), at: +j.at || 0 };
  }

  // ---- Claude artifact database ----
  const dbErr = (e) => {
    if (e instanceof CloudError) return e;
    const c = String((e && e.code) || '');
    return new CloudError(c === 'invalid_argument' || c === 'transform_error' ? 'readonly' : c === 'quota_exceeded' ? 'quota' : c === 'revoked' || c === 'not_granted' ? 'revoked' : 'offline');
  };
  // A store call that may never answer while offline: give up after 10 s.
  const timed = (p) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new CloudError('offline')), 10000);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(dbErr(e)); });
  });
  async function fetchClaude() {
    const snap = await timed(cdoc.get());
    const d = snap && snap.exists ? snap.data() : null;
    if (!d || typeof d.data !== 'string' || !d.data) return null;
    return { data: d.data, time: String(d.rev || ''), at: +d.at || 0 };
  }
  // Writes are last-writer-wins there, so look first: a version other than the one this device was
  // based on is a conflict. Each version gets a counter plus a random tail, so two devices can never
  // produce the same one.
  async function putClaude(p, sm) {
    const cur = await fetchClaude();
    if ((cur ? cur.time : '') !== st.base) throw new CloudError('conflict');
    const rev = ((parseInt(st.base, 10) || 0) + 1) + ':' + Math.random().toString(36).slice(2, 10);
    await timed(cdoc.update({ data: p, rev, at: Date.now(), name: sm.name, trophies: sm.trophies })); // keeps salt and hash
    return rev;
  }
  // Password -> hex digest. PBKDF2 where the browser offers it; a plain iterated hash otherwise.
  async function pwHash(pw, salt, kdf) {
    if (kdf === 'pbkdf2') {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100000 }, key, 256);
      return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h = salt + ':' + pw;
    for (let i = 0; i < 2000; i++) h = hashStr(h + i) + ':' + hashStr(i + h + salt);
    return h;
  }
  const acctDoc = (id) => cdb.collection('data/users/' + cuid).doc('acct-' + id);
  async function enterHosted(action, id, pw) {
    if (!cdb) throw new CloudError(hostedState === 'readonly' ? 'readonly' : 'unconfigured');
    const name = toEmail(id).split('@')[0];
    if (String(pw || '').length < 6) throw new CloudError('WEAK_PASSWORD');
    const doc = acctDoc(name);
    const snap = await timed(doc.get());
    const cur = snap && snap.exists ? snap.data() : null;
    if (action === 'signUp') {
      if (cur) throw new CloudError('EMAIL_EXISTS');
      const kdf = typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined' ? 'pbkdf2' : 'plain';
      const salt = netSalt();
      await timed(doc.set({ kdf, salt, hash: await pwHash(String(pw), salt, kdf), created: Date.now() }));
    } else {
      if (!cur || !cur.salt) throw new CloudError('INVALID_LOGIN_CREDENTIALS');
      let h = '';
      try { h = await pwHash(String(pw), cur.salt, cur.kdf); } catch (e) { throw new CloudError('nocrypto'); }
      if (h !== cur.hash) throw new CloudError('INVALID_LOGIN_CREDENTIALS');
    }
    clearTimeout(timer);
    timer = 0;
    const keep = st && st.hosted && st.uid === cuid && st.acct === name ? st : null;
    st = { hosted: true, uid: cuid, acct: name, email: name, refresh: 'claude', id: '', exp: 0, base: keep ? keep.base : '', sig: keep ? keep.sig : '', sentSig: keep ? keep.sentSig : '', dirty: true, last: keep ? keep.last : 0 };
    cdoc = doc;
    persist();
    setStatus('idle');
    await sync();
    return true;
  }
  const netSalt = () => { let x = ''; for (let i = 0; i < 4; i++) x += Math.random().toString(36).slice(2, 10); return x; };

  async function fetchDoc() {
    if (hosted) return fetchClaude();
    if (supa()) return fetchSupa();
    let d;
    try { d = await store('GET'); } catch (e) { if (e.http === 404) return null; throw e; }
    const f = d.fields || {};
    const data = f.data && typeof f.data.stringValue === 'string' ? f.data.stringValue : '';
    if (!data) return null;
    return { data, time: d.updateTime || '', at: f.at ? +f.at.integerValue || 0 : 0 };
  }

  // Uploads the save on top of the cloud version this device last matched. Throws 'conflict' when the
  // cloud has moved on since.
  async function push(keepalive) {
    if (!signedIn() || !st.dirty) return;
    if (SAVE.pending) return; // a trophy match is running: upload once it is settled
    const p = payload(), s = sigOf(p), sm = summary(SAVE);
    st.sentSig = s;
    persist();
    let time;
    if (hosted) time = await putClaude(p, sm);
    else if (supa()) time = String((await rpc('bs_save', { p_token: st.refresh, p_data: p, p_base: parseInt(st.base, 10) || 0 }, keepalive)).rev);
    else {
      const pre = st.base ? 'currentDocument.updateTime=' + encodeURIComponent(st.base) : 'currentDocument.exists=false';
      let d;
      try {
        d = await store('PATCH', pre, { fields: {
          data: { stringValue: p },
          at: { integerValue: String(Date.now()) },
          name: { stringValue: sm.name },
          trophies: { integerValue: String(sm.trophies) },
        } }, keepalive);
      } catch (e) {
        if (e.http === 409 || e.http === 404 || /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED|NOT_FOUND/.test(e.status + ' ' + e.code)) throw new CloudError('conflict');
        throw e;
      }
      time = d.updateTime;
    }
    st.base = time || st.base;
    st.sig = s;
    st.dirty = sigOf(payload()) !== s; // the player may have earned something meanwhile
    st.last = Date.now();
    persist();
    if (st.dirty) schedule();
  }

  // Replaces this device's save with the cloud copy (the device keeps its own settings).
  function adopt(remote) {
    let d;
    try { d = JSON.parse(remote.data); } catch (e) { throw new CloudError('baddata'); }
    if (!d || typeof d !== 'object') throw new CloudError('baddata');
    d.settings = SAVE.settings;
    d.pending = null;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); } catch (e) { throw new CloudError('storage'); }
    loadGame();
    st.base = remote.time;
    st.sig = sigOf(remote.data);
    st.sentSig = st.sig;
    st.dirty = sigOf(payload()) !== st.sig; // a save from an older version gains its new fields: upload them
    st.last = Date.now();
    persist();
    if (C.onAdopt) { try { C.onAdopt(); } catch (e) { /* UI not ready */ } }
    if (st.dirty) schedule();
  }

  const canSwap = () => !SAVE.pending && (!C.canSwap || C.canSwap());

  // Brings this device and the cloud to the same save. Returns true when they match.
  async function reconcile() {
    for (let tries = 0; tries < 3; tries++) {
      const remote = await fetchDoc();
      const ls = sigOf(payload());
      st.dirty = ls !== st.sig;
      try {
        if (!remote) { // nothing in the cloud yet (a new account): this device's save is the first
          st.base = ''; st.sig = ''; st.dirty = true;
          if (SAVE.pending) return false;
          await push();
        } else if (remote.time === st.base) { // the cloud has not changed since this device's last sync
          if (st.dirty) { if (SAVE.pending) return false; await push(); }
        } else {
          const rs = sigOf(remote.data);
          if (rs === ls) { // same content (an upload whose answer was lost)
            st.base = remote.time; st.sig = ls; st.dirty = false; st.last = Date.now();
          } else if (st.base && rs === st.sentSig) { // the cloud holds this device's own last upload
            st.base = remote.time; st.sig = rs; st.dirty = true;
            if (SAVE.pending) return false;
            await push();
          } else if ((st.base && !st.dirty) || (!st.base && isFresh(SAVE))) { // only the cloud is newer
            if (!canSwap()) return false;
            adopt(remote);
          } else { // both changed: the player decides
            if (!canSwap() || !C.ask) return false;
            let rsum;
            try { rsum = summary(JSON.parse(remote.data), remote.at); } catch (e) { rsum = summary({}, remote.at); }
            const pick = await C.ask(summary(SAVE, Date.now()), rsum);
            if (!signedIn()) return false;
            if (pick === 'cloud') adopt(remote);
            else if (pick === 'local') { st.base = remote.time; st.sig = ''; st.dirty = true; await push(); } else return false;
          }
        }
        persist();
        return !st.dirty;
      } catch (e) {
        if (e.code !== 'conflict') throw e;
        // another device uploaded in between: look again
      }
    }
    return false;
  }

  function fail(e) {
    if (e.code === 'readonly' || e.code === 'revoked') { hostedState = 'readonly'; cdoc = null; cdb = null; setStatus('idle'); return; }
    if (e.code === 'offline') setStatus('offline');
    else if (e.code === 'expired' || e.code === 'signedout') setStatus('idle');
    else setStatus('error', message(e));
  }
  // One sync at a time, in order.
  function run(fn) {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  }
  function sync() {
    if (!configured() || !signedIn()) return Promise.resolve(false);
    return run(async () => {
      if (!signedIn()) return false;
      setStatus('syncing');
      try {
        const ok = await reconcile();
        setStatus(ok ? 'synced' : 'waiting');
        return ok;
      } catch (e) { fail(e); return false; }
    });
  }
  // The quick path after a save: upload; only if the cloud has moved on, do a full sync.
  function flush(keepalive) {
    clearTimeout(timer);
    timer = 0;
    if (!configured() || !signedIn() || !st.dirty || SAVE.pending) return Promise.resolve();
    return run(async () => {
      if (!signedIn() || !st.dirty) return;
      setStatus('syncing');
      try {
        await push(keepalive);
        setStatus(st.dirty ? 'waiting' : 'synced');
      } catch (e) {
        if (e.code !== 'conflict') { fail(e); return; }
        try { setStatus((await reconcile()) ? 'synced' : 'waiting'); } catch (e2) { fail(e2); }
      }
    });
  }
  function schedule() {
    if (timer) return;
    timer = setTimeout(() => { timer = 0; flush(); }, 2500);
  }

  // ---- accounts ----
  // An ID or an email address -> the account's email. Throws on a name Firebase would not take.
  function toEmail(id) {
    const v = String(id || '').trim().toLowerCase();
    if (v.includes('@') && !idOnly()) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw new CloudError('INVALID_EMAIL');
      return v;
    }
    if (!/^[a-z0-9][a-z0-9._-]{2,19}$/.test(v)) throw new CloudError('badid');
    return v + '@' + CLOUD_ID_DOMAIN;
  }
  const labelOf = (email) => (email.endsWith('@' + CLOUD_ID_DOMAIN) ? email.slice(0, -CLOUD_ID_DOMAIN.length - 1) : email);

  async function enter(action, id, pw) {
    if (hosted) {
      try { return await enterHosted(action, id, pw); } catch (e) {
        if (e.code === 'readonly' || e.code === 'revoked') { hostedState = 'readonly'; cdb = null; cdoc = null; setStatus('idle'); }
        throw e;
      }
    }
    if (!configured()) throw new CloudError('unconfigured');
    const email = toEmail(id);
    if (String(pw || '').length < 6) throw new CloudError('WEAK_PASSWORD');
    const c = cfg();
    let j;
    if (supa()) {
      const name = email.split('@')[0];
      const r = await rpc(action === 'signUp' ? 'bs_signup' : 'bs_login', { p_id: name, p_pw: String(pw) });
      j = { localId: r.id || name, email: r.id || name, refreshToken: r.token, idToken: '', expiresIn: 0 };
    } else j = await http('POST', `${c.authUrl}accounts:${action}?key=${encodeURIComponent(c.apiKey)}`, { email, password: String(pw), returnSecureToken: true });
    clearTimeout(timer);
    timer = 0;
    // the same account coming back after its session ended keeps its sync position
    const keep = st && st.uid === j.localId ? st : null;
    st = {
      uid: j.localId, email: j.email || email, refresh: j.refreshToken, id: j.idToken, exp: Date.now() + (+j.expiresIn || 3600) * 1000,
      base: keep ? keep.base : '', sig: keep ? keep.sig : '', sentSig: keep ? keep.sentSig : '', dirty: true, last: keep ? keep.last : 0,
    };
    persist();
    setStatus('idle');
    await sync();
    return true;
  }
  C.signup = (id, pw) => enter('signUp', id, pw);
  C.login = (id, pw) => enter('signInWithPassword', id, pw);

  C.resetPassword = async (id) => {
    if (hosted || !configured()) throw new CloudError('unconfigured');
    if (idOnly()) throw new CloudError('noemail');
    const email = toEmail(id);
    if (email.endsWith('@' + CLOUD_ID_DOMAIN)) throw new CloudError('noemail');
    const c = cfg();
    await http('POST', `${c.authUrl}accounts:sendOobCode?key=${encodeURIComponent(c.apiKey)}`, { requestType: 'PASSWORD_RESET', email });
    return true;
  };

  // Logging out uploads what is left, then this device starts over as a guest (the progress stays
  // with the account). Returns false, without logging out, if progress could not be uploaded and
  // `force` is not set.
  C.logout = async (force) => {
    if (!st) return true;
    if (signedIn() && !force) {
      await flush();
      await chain;
      if (signedIn() && st.dirty && sigOf(payload()) !== st.sig) return false;
    }
    clearTimeout(timer);
    timer = 0;
    if (supa() && st.refresh) rpc('bs_logout', { p_token: st.refresh }).catch(() => {}); // end the session on the server too
    st = null;
    cdoc = null;
    persist();
    const settings = SAVE.settings;
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* storage blocked */ }
    loadGame();
    SAVE.settings = settings;
    saveGame();
    setStatus('idle');
    if (C.onAdopt) { try { C.onAdopt(); } catch (e) { /* UI not ready */ } }
    return true;
  };

  C.syncNow = () => sync();
  // Back in the menus: finish a sync that had to wait for a match to end.
  C.poke = () => { if (signedIn() && status === 'waiting') sync(); };
  C.touch = () => {
    if (!signedIn()) return;
    const dirty = sigOf(payload()) !== st.sig;
    if (dirty !== st.dirty) { st.dirty = dirty; persist(); }
    if (dirty) schedule();
  };
  C.info = () => ({
    configured: configured(),
    hosted: hostedState, // '' unless the page is a Claude artifact
    idOnly: idOnly(),
    signedIn: signedIn(),
    expired: !hosted && !!(st && !st.refresh),
    label: st ? labelOf(st.email) : '',
    status: signedIn() ? status : 'idle',
    dirty: !!(st && st.dirty),
    last: st ? st.last : 0,
    error: lastError,
  });

  C.start = () => {
    try { st = JSON.parse(localStorage.getItem(CLOUD_KEY) || 'null'); } catch (e) { st = null; }
    if (st && (typeof st !== 'object' || !st.uid)) st = null;
    if (hosted) { startHosted(); return; }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) flush(true); // leaving: upload now; the request outlives the page
        else sync(); // coming back: another device may have played
      });
    }
    if (typeof addEventListener !== 'undefined') addEventListener('online', () => sync());
    if (signedIn()) sync();
  };
  // Claude artifact: find the viewer's private area, where this Claude account's game IDs are kept.
  async function startHosted() {
    const saved = st;
    st = null;
    let id = null, db = null;
    try {
      const [d, u] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      db = d;
      id = u ? await u.id() : null;
    } catch (e) { /* this view has no database */ }
    if (!db || !id) { hostedState = 'unavailable'; setStatus('idle'); return; }
    cdb = db;
    cuid = id;
    hostedState = 'ready';
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else sync(); });
    addEventListener('online', () => sync());
    // this device was logged in to one of this Claude account's IDs: carry on with it
    if (saved && saved.hosted && saved.uid === id && saved.acct && saved.refresh) {
      try { cdoc = acctDoc(saved.acct); st = saved; } catch (e) { cdoc = null; }
    }
    if (!st) persist();
    setStatus('idle');
    if (signedIn()) sync();
  }

  // ---- wording ----
  function message(e) {
    const c = (e && e.code) || '';
    switch (c) {
      case 'offline': return 'No connection. Try again when you are online.';
      case 'unconfigured': return 'Accounts are not set up for this copy of the game yet.';
      case 'badid': return 'An ID is 3-20 letters, digits, dots, - or _.' + (idOnly() ? '' : ' You can also use an email address.');
      case 'nosetup': return 'The cloud database is not set up yet (run tools/supabase-setup.sql in the Supabase SQL editor).';
      case 'badkey': return 'The cloud settings (project URL or key) are not valid.';
      case 'server': return 'The cloud server did not answer properly. Try again in a minute.';
      case 'nocrypto': return 'This browser cannot check the password. Try another browser.';
      case 'noemail': return 'Only accounts made with an email address can reset their password.';
      case 'EMAIL_EXISTS': return 'That ID is already taken.';
      case 'EMAIL_NOT_FOUND': case 'INVALID_PASSWORD': case 'INVALID_LOGIN_CREDENTIALS': return 'Wrong ID or password.';
      case 'WEAK_PASSWORD': case 'MISSING_PASSWORD': return 'The password needs at least 6 characters.';
      case 'INVALID_EMAIL': case 'MISSING_EMAIL': return 'That ID or email address is not valid.';
      case 'TOO_MANY_ATTEMPTS_TRY_LATER': return 'Too many attempts. Try again later.';
      case 'USER_DISABLED': return 'This account has been disabled.';
      case 'OPERATION_NOT_ALLOWED': case 'CONFIGURATION_NOT_FOUND': case 'ADMIN_ONLY_OPERATION': return 'Email/password sign-in is not turned on in the Firebase project.';
      case 'PERMISSION_DENIED': return 'The cloud refused the save. Check the Firestore rules.';
      case 'expired': case 'signedout': return 'Your session ended. Log in again.';
      case 'quota': return 'The cloud storage for this page is full.';
      case 'readonly': case 'revoked': return 'You can only view this page, so progress stays on this device.';
      case 'storage': return 'This browser blocks saving.';
      case 'baddata': return 'The cloud save could not be read.';
    }
    if (e && (e.status === 'PERMISSION_DENIED' || e.http === 403)) return 'The cloud refused the save. Check the Firestore rules.';
    if (e && /API key|API_KEY|project/i.test(e.detail)) return 'The cloud settings (API key or project ID) are not valid.';
    return 'Something went wrong (' + (c || 'error') + '). Try again.';
  }
  C.message = message;
  return C;
})();
