// Cloud save test: two browser contexts act as two devices sharing one account. The Firebase
// endpoints (sign-up, sign-in, token refresh, the Firestore document with its updateTime
// precondition) are answered by an in-memory fake, so no project or network is needed.
// Usage: NODE_PATH=$(npm root -g) node blast-squad/tools/cloud-test.cjs
const { chromium } = require('playwright');
const path = require('node:path');

const root = path.join(__dirname, '..');
const errors = [];
const fail = (m) => { errors.push(m); console.log('FAIL - ' + m); };
const ok = (m) => console.log('ok - ' + m);
const check = (cond, m) => (cond ? ok(m) : fail(m));

// ---- the fake backend ----
const users = new Map(); // email -> { uid, password }
const docs = new Map(); // uid -> { fields, updateTime }
const stats = { refreshes: 0, writes: 0, rejected: 0 };
let clock = Date.parse('2026-01-01T00:00:00Z');
const stamp = () => new Date((clock += 1000)).toISOString();
const tokenOf = (uid) => 'id.' + uid + '.' + Math.random().toString(36).slice(2);
const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
const err = (route, status, message, st) => json(route, status, { error: { code: status, message, status: st || 'INVALID_ARGUMENT' } });

async function backend(ctx, dev) {
  await ctx.route(/googleapis\.com/, async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (dev.offline) return route.abort('internetdisconnected');
    if (url.host === 'identitytoolkit.googleapis.com') {
      const b = JSON.parse(req.postData() || '{}');
      if (url.pathname.endsWith(':signUp')) {
        if (users.has(b.email)) return err(route, 400, 'EMAIL_EXISTS');
        if ((b.password || '').length < 6) return err(route, 400, 'WEAK_PASSWORD : Password should be at least 6 characters');
        const uid = 'u' + (users.size + 1);
        users.set(b.email, { uid, password: b.password });
        return json(route, 200, { localId: uid, email: b.email, idToken: tokenOf(uid), refreshToken: 'r.' + uid, expiresIn: '3600' });
      }
      if (url.pathname.endsWith(':signInWithPassword')) {
        const u = users.get(b.email);
        if (!u || u.password !== b.password) return err(route, 400, 'INVALID_LOGIN_CREDENTIALS');
        return json(route, 200, { localId: u.uid, email: b.email, idToken: tokenOf(u.uid), refreshToken: 'r.' + u.uid, expiresIn: '3600' });
      }
      if (url.pathname.endsWith(':sendOobCode')) return users.has(b.email) ? json(route, 200, { email: b.email }) : err(route, 400, 'EMAIL_NOT_FOUND');
      return err(route, 404, 'NOT_FOUND');
    }
    if (url.host === 'securetoken.googleapis.com') {
      const rt = new URLSearchParams(req.postData() || '').get('refresh_token') || '';
      if (!rt.startsWith('r.') || dev.revoked) return err(route, 400, 'TOKEN_EXPIRED');
      stats.refreshes++;
      return json(route, 200, { id_token: tokenOf(rt.slice(2)), refresh_token: rt, expires_in: '3600', user_id: rt.slice(2) });
    }
    if (url.host === 'firestore.googleapis.com') {
      const auth = (req.headers().authorization || '').split('.');
      const uid = decodeURIComponent(url.pathname.split('/').pop());
      if (auth[0] !== 'Bearer id') return err(route, 401, 'Missing or invalid authentication.', 'UNAUTHENTICATED');
      if (auth[1] !== uid) return err(route, 403, 'Missing or insufficient permissions.', 'PERMISSION_DENIED');
      const cur = docs.get(uid);
      if (m === 'GET') return cur ? json(route, 200, { name: 'saves/' + uid, fields: cur.fields, updateTime: cur.updateTime }) : err(route, 404, 'Document not found', 'NOT_FOUND');
      if (m === 'PATCH') {
        const want = url.searchParams.get('currentDocument.updateTime'), exists = url.searchParams.get('currentDocument.exists');
        if (exists === 'false' && cur) { stats.rejected++; return err(route, 409, 'Document already exists', 'ALREADY_EXISTS'); }
        if (want && (!cur || cur.updateTime !== want)) { stats.rejected++; return err(route, cur ? 400 : 404, 'the stored version does not match the required base version', cur ? 'FAILED_PRECONDITION' : 'NOT_FOUND'); }
        const d = { fields: JSON.parse(req.postData()).fields, updateTime: stamp() };
        docs.set(uid, d);
        stats.writes++;
        return json(route, 200, { name: 'saves/' + uid, fields: d.fields, updateTime: d.updateTime });
      }
    }
    return err(route, 404, 'NOT_FOUND');
  });
}

(async () => {
  const browser = await chromium.launch();
  const device = async (name, configured) => {
    const dev = { name, offline: false, revoked: false };
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript((on) => { window.BLAST_CLOUD = on ? { apiKey: 'test-key', projectId: 'test-project' } : {}; }, configured !== false); // Firebase only (the built-in Supabase project is replaced)
    await backend(ctx, dev);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => fail(name + ' page error: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) fail(name + ' console error: ' + m.text()); });
    await page.goto('file://' + path.join(root, 'index.html'));
    await page.waitForTimeout(600);
    Object.assign(dev, {
      ctx, page,
      save: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BS.save()))),
      info: () => page.evaluate(() => window.__BS.cloud().info()),
      give: (o) => page.evaluate((o) => window.__BS.give(o), o),
      sync: () => page.evaluate(() => window.__BS.cloud().syncNow()),
      settled: () => page.waitForFunction(() => { const i = window.__BS.cloud().info(); return i.status !== 'syncing'; }),
      form: async (btn, id, pw) => {
        await page.evaluate(() => window.__BS.UI.open('account'));
        await page.fill('#acid', id);
        await page.fill('#acpw', pw);
        await page.click(`[data-${btn}]`);
        await page.waitForTimeout(500);
      },
      text: (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent : ''; }, sel),
    });
    return dev;
  };

  // ---- not configured: the panel says so and nothing is sent ----
  const N = await device('unconfigured', false);
  await N.page.evaluate(() => window.__BS.UI.open('account'));
  check(/not set up/i.test(await N.text('#panel')), 'without a project the account panel explains that accounts are off');
  check(!(await N.info()).configured && !(await N.page.$('#acid')), 'no login form without a project');
  await N.ctx.close();

  // ---- device A: play as a guest, then create an account ----
  const A = await device('A');
  await A.page.evaluate(() => window.__BS.UI.open('settings'));
  check(/Not logged in/.test(await A.text('#panel')), 'settings shows the account row');
  await A.page.screenshot({ path: '/tmp/cloud-settings.png' });
  await A.give({ coins: 4321, gems: 77 });
  await A.page.evaluate(() => { const s = window.__BS.save(); s.stats.played = 12; s.brawlers.nova.tro = 140; s.name = 'Tester'; });
  await A.give({});
  await A.page.evaluate(() => window.__BS.UI.open('account'));
  await A.page.screenshot({ path: '/tmp/cloud-login.png' });
  await A.form('up', 'x', 'secret1');
  check(/3-20/.test(await A.text('#acmsg')), 'a bad ID is refused with a reason');
  await A.form('up', 'tester', '123');
  check(/6 characters/.test(await A.text('#acmsg')), 'a short password is refused');
  await A.form('up', 'Tester', 'secret1');
  await A.settled();
  let ia = await A.info();
  check(ia.signedIn && ia.label === 'tester' && ia.status === 'synced', 'sign-up logs in and saves (status ' + ia.status + ')');
  check(users.has('tester@blastsquad.example'), 'a plain ID becomes an account');
  const up = JSON.parse(docs.get('u1').fields.data.stringValue);
  check(up.coins === 4321 && up.brawlers.nova.tro === 140 && !('settings' in up) && !('pending' in up), 'the guest progress is uploaded, without device settings');
  await A.page.screenshot({ path: '/tmp/cloud-account.png' });

  // ---- device B: logging in continues from A's progress ----
  const B = await device('B');
  await B.form('in', 'tester', 'wrong-pw');
  check(/Wrong ID or password/.test(await B.text('#acmsg')), 'a wrong password is refused');
  await B.form('up', 'tester', 'secret1');
  check(/already taken/.test(await B.text('#acmsg')), 'an ID can be registered once');
  await B.page.evaluate(() => { window.__BS.save().settings.btnSize = 1.4; window.__BS.give({}); });
  await B.form('in', 'tester', 'secret1');
  await B.settled();
  let sb = await B.save();
  check(sb.coins === 4321 && sb.gems === 77 && sb.name === 'Tester' && sb.brawlers.nova.tro === 140, 'a new device continues from the account');
  check(sb.settings.btnSize === 1.4, 'the device keeps its own settings');
  check(!(await B.page.$('#modal.show')), 'a fresh device is not asked anything');
  check(/☁/.test(await B.text('#lobby .prof') + (await B.page.evaluate(() => { window.__BS.UI.showLobby(); return document.querySelector('#lobby .prof').textContent; }))), 'the lobby shows the cloud mark');

  // ---- progress on B reaches A ----
  const w0 = stats.writes;
  await B.give({ coins: 5000 });
  await B.page.waitForTimeout(3200);
  check(stats.writes === w0 + 1 && JSON.parse(docs.get('u1').fields.data.stringValue).coins === 5000, 'a change uploads by itself, once');
  await B.give({});
  await B.page.waitForTimeout(3000);
  check(stats.writes === w0 + 1, 'saving without a change uploads nothing');
  await A.sync();
  check((await A.save()).coins === 5000 && !(await A.page.$('#modal.show')), 'the other device picks the newer save up without a question');

  // ---- a stale device cannot overwrite: it downloads first ----
  await B.give({ coins: 5100 });
  await B.page.waitForTimeout(3200);
  await A.page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await A.page.waitForTimeout(500);
  await A.settled();
  check((await A.save()).coins === 5100, 'coming back to the game syncs');

  // ---- both changed (A played offline): the player picks ----
  A.offline = true;
  await A.give({ coins: 111 });
  await A.page.waitForTimeout(3200);
  check((await A.info()).status === 'offline', 'offline is reported, the save waits');
  await B.give({ coins: 222 });
  await B.page.waitForTimeout(3200);
  A.offline = false;
  await A.page.evaluate(() => { window.__BS.cloud().syncNow(); });
  await A.page.waitForSelector('#modal.show');
  await A.page.screenshot({ path: '/tmp/cloud-conflict.png' });
  check(/Two different saves/.test(await A.text('#modal')), 'two different saves ask the player');
  await A.page.click('#modal [data-mb="1"]');
  await A.settled();
  check((await A.save()).coins === 222 && (await A.info()).status === 'synced', 'keeping the account takes the cloud save');
  // and the other choice
  A.offline = true;
  await A.give({ coins: 333 });
  await B.give({ coins: 444 });
  await B.page.waitForTimeout(3200);
  A.offline = false;
  await A.page.evaluate(() => { window.__BS.cloud().syncNow(); });
  await A.page.waitForSelector('#modal.show');
  await A.page.click('#modal [data-mb="0"]');
  await A.settled();
  await A.page.waitForTimeout(300);
  check(JSON.parse(docs.get('u1').fields.data.stringValue).coins === 333, 'keeping this device uploads it');
  await B.sync();
  check((await B.save()).coins === 333, 'and the other device follows');

  // ---- an upload whose answer was lost (page closed) is not a conflict ----
  await A.page.evaluate(() => { const c = JSON.parse(localStorage.getItem('blastsquad.cloud')); c.base = 'stale'; localStorage.setItem('blastsquad.cloud', JSON.stringify(c)); });
  await A.page.reload();
  await A.page.waitForTimeout(900);
  await A.settled();
  check((await A.info()).status === 'synced' && !(await A.page.$('#modal.show')), 'a lost answer resolves quietly after a restart');

  // ---- the hourly token renews itself ----
  const r0 = stats.refreshes;
  await A.page.evaluate(() => { const c = JSON.parse(localStorage.getItem('blastsquad.cloud')); c.exp = 0; localStorage.setItem('blastsquad.cloud', JSON.stringify(c)); });
  await A.page.reload();
  await A.page.waitForTimeout(900);
  await A.give({ coins: 600 });
  await A.page.waitForTimeout(3200);
  check(stats.refreshes > r0 && JSON.parse(docs.get('u1').fields.data.stringValue).coins === 600, 'an expired token is renewed and the save goes through');

  // ---- a trophy match: nothing is replaced or uploaded while it runs ----
  await B.page.evaluate(() => { const s = window.__BS.save(); s.pending = { cfg: {}, local: 0 }; });
  await B.sync();
  check((await B.save()).coins === 333 && (await B.info()).status === 'waiting', 'a running match holds the sync back');
  await B.page.evaluate(() => { window.__BS.save().pending = null; window.__BS.UI.showLobby(); });
  await B.page.waitForTimeout(500);
  await B.settled();
  check((await B.save()).coins === 600, 'back in the lobby the sync finishes');

  // ---- a session that ended elsewhere asks to log in again and keeps the progress ----
  B.revoked = true;
  await B.page.evaluate(() => { const c = JSON.parse(localStorage.getItem('blastsquad.cloud')); c.exp = 0; localStorage.setItem('blastsquad.cloud', JSON.stringify(c)); });
  await B.page.reload();
  await B.page.waitForTimeout(900);
  let ib = await B.info();
  check(!ib.signedIn && ib.expired && (await B.save()).coins === 600, 'an ended session logs out but keeps the local progress');
  B.revoked = false;
  await B.form('in', 'tester', 'secret1');
  await B.settled();
  check((await B.info()).status === 'synced' && !(await B.page.$('#modal.show')), 'logging in again continues without a question');

  // ---- log out: the device starts over, the account keeps the progress ----
  await A.page.evaluate(() => window.__BS.UI.open('account'));
  await A.page.click('[data-out]');
  await A.page.waitForTimeout(600);
  const sa = await A.save();
  check(!(await A.info()).signedIn && sa.coins === 150 && sa.stats.played === 0, 'logging out leaves a fresh guest save');
  check(JSON.parse(docs.get('u1').fields.data.stringValue).coins === 600, 'the cloud save is untouched by the logout');
  await A.form('in', 'tester', 'secret1');
  await A.settled();
  check((await A.save()).coins === 600, 'logging back in restores everything');

  // ---- logging out with unsaved progress warns first ----
  A.offline = true;
  await A.give({ coins: 700 });
  await A.page.evaluate(() => window.__BS.UI.open('account'));
  await A.page.click('[data-out]');
  await A.page.waitForSelector('#modal.show');
  check(/Not saved yet/.test(await A.text('#modal')) && (await A.info()).signedIn, 'unsaved progress blocks the logout with a warning');
  await A.page.click('#modal [data-mb="0"]');
  A.offline = false;
  await A.sync();
  check(JSON.parse(docs.get('u1').fields.data.stringValue).coins === 700, 'staying logged in saves it once online');

  // ---- a second account is separate ----
  const D = await device('D');
  await D.form('up', 'friend@mail.test', 'hunter22');
  await D.settled();
  check(docs.has('u2') && JSON.parse(docs.get('u2').fields.data.stringValue).coins === 150 && (await D.info()).label === 'friend@mail.test', 'another account has its own save');
  await D.page.evaluate(() => window.__BS.cloud().logout(true));
  await D.page.evaluate(() => window.__BS.UI.open('account'));
  await D.page.fill('#acid', 'friend@mail.test');
  await D.page.click('[data-forgot]');
  await D.page.waitForTimeout(400);
  check(/inbox/.test(await D.text('#acmsg')), 'an email account can ask for a password reset');
  await D.page.fill('#acid', 'tester');
  await D.page.click('[data-forgot]');
  await D.page.waitForTimeout(300);
  check(/email address/.test(await D.text('#acmsg')), 'an ID account is told it cannot');

  // ---- hosted as a Claude artifact: the viewer's Claude sign-in is the account ----
  const cstore = new Map(); // path -> body
  const hostedDevice = async (name, uid, canWrite) => {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.exposeFunction('__dbGet', (p) => (cstore.has(p) ? cstore.get(p) : null));
    await ctx.exposeFunction('__dbSet', (p, d) => { if (canWrite === false) return 'invalid_argument'; cstore.set(p, d); return ''; });
    await ctx.addInitScript((uid) => {
      const doc = (path) => ({
        get: async () => { const d = await window.__dbGet(path); return { exists: !!d, data: () => d || undefined }; },
        set: async (d) => { const e = await window.__dbSet(path, d); if (e) throw { code: e, message: e }; },
        update: async (d) => { const cur = await window.__dbGet(path); if (!cur) throw { code: 'invalid_argument', message: 'missing' }; const e = await window.__dbSet(path, Object.assign({}, cur, d)); if (e) throw { code: e, message: e }; },
      });
      const caps = { db: { collection: (c) => ({ doc: (k) => doc(c + '/' + k) }) }, user: { id: async () => uid } };
      window.claude = { use: (n) => new Promise((r) => setTimeout(() => r(caps[n] || null), 50)) };
    }, uid);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => fail(name + ' page error: ' + e.message));
    await page.goto('file://' + path.join(root, 'index.html'));
    await page.waitForTimeout(900);
    return {
      ctx, page,
      save: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BS.save()))),
      info: () => page.evaluate(() => window.__BS.cloud().info()),
      give: (o) => page.evaluate((o) => window.__BS.give(o), o),
      sync: () => page.evaluate(() => window.__BS.cloud().syncNow()),
      text: (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent : ''; }, sel),
    };
  };
  const hform = async (d, btn, id, pw) => {
    await d.page.evaluate(() => window.__BS.UI.open('account'));
    await d.page.fill('#acid', id);
    await d.page.fill('#acpw', pw);
    await d.page.click(`[data-${btn}]`);
    await d.page.waitForTimeout(900);
  };
  const acct = (uid, id) => cstore.get('data/users/' + uid + '/acct-' + id);
  const H1 = await hostedDevice('H1', 'viewer1');
  let ih = await H1.info();
  check(ih.hosted === 'ready' && !ih.signedIn, 'as an artifact the game starts logged out');
  await H1.page.evaluate(() => window.__BS.UI.open('account'));
  check((await H1.page.$('#acid')) && !(await H1.page.$('[data-forgot]')), 'the artifact shows the ID form, without password reset');
  await H1.page.screenshot({ path: '/tmp/cloud-hosted.png' });
  await H1.page.evaluate(() => { const s = window.__BS.save(); s.stats.played = 3; });
  await H1.give({ coins: 808 });
  await hform(H1, 'up', 'a@b.co', 'secret1');
  check(/3-20/.test(await H1.text('#acmsg')), 'the artifact takes IDs only');
  await hform(H1, 'up', 'Hero', 'secret1');
  ih = await H1.info();
  check(ih.signedIn && ih.label === 'hero' && ih.status === 'synced', 'creating an ID logs in and saves (' + ih.status + ')');
  const a1 = acct('viewer1', 'hero');
  check(a1 && JSON.parse(a1.data).coins === 808 && a1.hash && a1.salt && !JSON.stringify(a1).includes('secret1'), 'the account sits in the viewer\'s private area, the password only as a salted hash');
  await H1.page.screenshot({ path: '/tmp/cloud-hosted-in.png' });
  const H2 = await hostedDevice('H2', 'viewer1');
  await hform(H2, 'up', 'hero', 'secret1');
  check(/already taken/.test(await H2.text('#acmsg')), 'an ID can be created once');
  await hform(H2, 'in', 'hero', 'wrong-pw');
  check(/Wrong ID or password/.test(await H2.text('#acmsg')) && !(await H2.info()).signedIn, 'a wrong password is refused');
  await hform(H2, 'in', 'nobody', 'secret1');
  check(/Wrong ID or password/.test(await H2.text('#acmsg')), 'an unknown ID is refused');
  await hform(H2, 'in', 'hero', 'secret1');
  check((await H2.save()).coins === 808 && !(await H2.page.$('#modal.show')), 'logging in on another device continues');
  await H2.give({ coins: 909 });
  await H2.page.waitForTimeout(3200);
  check(acct('viewer1', 'hero').hash === a1.hash, 'saving keeps the password hash');
  await H1.sync();
  check((await H1.save()).coins === 909, 'and newer progress comes back to the first device');
  await H2.give({ coins: 2 });
  await H2.page.waitForTimeout(3200);
  await H1.give({ coins: 1 });
  await H1.page.waitForSelector('#modal.show', { timeout: 6000 }).catch(() => {});
  check(/Two different saves/.test(await H1.text('#modal')), 'a stale artifact device asks instead of overwriting');
  await H1.page.click('#modal [data-mb="1"]').catch(() => {});
  await H1.page.waitForTimeout(300);
  check((await H1.save()).coins === 2, 'and can take the account\'s save');
  // the session survives a restart; logging out resets the device; a second ID is separate
  await H1.page.reload();
  await H1.page.waitForTimeout(900);
  check((await H1.info()).signedIn && (await H1.info()).label === 'hero', 'the login survives a restart');
  await H1.page.evaluate(() => window.__BS.UI.open('account'));
  await H1.page.click('[data-out]');
  await H1.page.waitForTimeout(700);
  check(!(await H1.info()).signedIn && (await H1.save()).coins === 150 && JSON.parse(acct('viewer1', 'hero').data).coins === 2, 'logging out resets the device and keeps the account');
  await hform(H1, 'up', 'second', 'another1');
  check((await H1.info()).label === 'second' && JSON.parse(acct('viewer1', 'second').data).coins === 150 && JSON.parse(acct('viewer1', 'hero').data).coins === 2, 'a second ID has its own save');
  await H1.page.evaluate(() => window.__BS.cloud().logout(true));
  await hform(H1, 'in', 'hero', 'secret1');
  check((await H1.save()).coins === 2, 'switching back to the first ID restores it');
  const H3 = await hostedDevice('H3', 'viewer2');
  await hform(H3, 'in', 'hero', 'secret1');
  check(!(await H3.info()).signedIn, 'another Claude account cannot open this ID');
  const H4 = await hostedDevice('H4', 'viewer3', false);
  await hform(H4, 'up', 'guest', 'secret1');
  await H4.page.evaluate(() => window.__BS.UI.open('account'));
  check(!(await H4.info()).signedIn && /view/i.test(await H4.text('#panel')), 'a view-only viewer is told accounts cannot be saved');

  await browser.close();
  console.log(errors.length ? `\n${errors.length} FAILED` : '\nall cloud tests passed');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
