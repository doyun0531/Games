// Supabase cloud save test: runs tools/supabase-setup.sql in a real Postgres (PGlite, in memory)
// and answers the game's /rest/v1/rpc/* calls from it, as the anon role, so the SQL and the game
// are tested together. Two browser contexts act as two devices.
// Usage: npm install --prefix /tmp/pgl @electric-sql/pglite
//        NODE_PATH=$(npm root -g) BS_PGLITE=/tmp/pgl node blast-squad/tools/supabase-test.cjs
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pgDir = path.join(process.env.BS_PGLITE || '/tmp/pgl', 'node_modules', '@electric-sql', 'pglite', 'dist');
const errors = [];
const fail = (m) => { errors.push(m); console.log('FAIL - ' + m); };
const ok = (m) => console.log('ok - ' + m);
const check = (cond, m) => (cond ? ok(m) : fail(m));

(async () => {
  const { PGlite } = await import(path.join(pgDir, 'index.js'));
  const { pgcrypto } = await import(path.join(pgDir, 'contrib', 'pgcrypto.js'));
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec('create role anon nologin; create role authenticated nologin;');
  let installed = false;
  const install = async () => { await db.exec(fs.readFileSync(path.join(__dirname, 'supabase-setup.sql'), 'utf8')); installed = true; };
  const ARGS = { bs_signup: ['p_id', 'p_pw'], bs_login: ['p_id', 'p_pw'], bs_load: ['p_token'], bs_save: ['p_token', 'p_data', 'p_base'], bs_logout: ['p_token'] };
  let queue = Promise.resolve();
  const callFn = (fn, body) => (queue = queue.catch(() => {}).then(async () => {
    await db.exec('set role anon');
    try {
      const names = ARGS[fn];
      const r = await db.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}${n === 'p_base' ? '::bigint' : ''}`).join(', ')}) as r`, names.map((n) => body[n]));
      return r.rows[0].r;
    } finally { await db.exec('reset role'); }
  }));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

  const browser = await chromium.launch();
  const device = async (name, key) => {
    const dev = { name, offline: false };
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.addInitScript((key) => { window.BLAST_CLOUD = { supabaseUrl: 'https://testproj.supabase.co/', supabaseKey: key }; }, key || 'sb_publishable_test');
    await ctx.route(/testproj\.supabase\.co/, async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (dev.offline) return route.abort('internetdisconnected');
      const h = req.headers();
      const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (h.apikey !== 'sb_publishable_test') return json(401, { message: 'Invalid API key' });
      if (h.authorization) return json(401, { message: 'the publishable key must not be sent as a bearer token' });
      const fn = new URL(req.url()).pathname.split('/rpc/')[1];
      if (!installed || !ARGS[fn]) return json(404, { code: 'PGRST202', message: 'Could not find the function public.' + fn + ' in the schema cache' });
      try { return json(200, await callFn(fn, JSON.parse(req.postData() || '{}'))); } catch (e) { return json(400, { code: 'P0001', message: e.message }); }
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => fail(name + ' page error: ' + e.message));
    await page.goto('file://' + path.join(root, 'index.html'));
    await page.waitForTimeout(600);
    return Object.assign(dev, {
      ctx, page,
      save: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__BS.save()))),
      info: () => page.evaluate(() => window.__BS.cloud().info()),
      give: (o) => page.evaluate((o) => window.__BS.give(o), o),
      sync: () => page.evaluate(() => window.__BS.cloud().syncNow()),
      form: async (btn, id, pw) => {
        await page.evaluate(() => window.__BS.UI.open('account'));
        await page.fill('#acid', id);
        await page.fill('#acpw', pw);
        await page.click(`[data-${btn}]`);
        await page.waitForTimeout(900);
      },
      text: (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent : ''; }, sel),
    });
  };
  const cloudCoins = async (id) => JSON.parse((await db.query('select data from public.bs_accounts where id = $1', [id])).rows[0].data).coins;

  // ---- before the SQL has been run, and with a wrong key ----
  const A = await device('A');
  await A.page.evaluate(() => window.__BS.UI.open('account'));
  check((await A.page.$('#acid')) && !(await A.page.$('[data-forgot]')) && /^ID$/.test((await A.text('#panel .set span')).trim()), 'the form asks for an ID and a password only');
  await A.page.screenshot({ path: '/tmp/supa-login.png' });
  await A.form('up', 'hero', 'secret1');
  check(/not set up yet/.test(await A.text('#acmsg')), 'a project without the SQL says so');
  const K = await device('K', 'sb_publishable_wrong');
  await K.form('up', 'hero', 'secret1');
  check(/not valid/.test(await K.text('#acmsg')), 'a wrong key says so');
  await K.ctx.close();
  await install();
  await install(); // running the script twice is harmless

  // ---- sign up on A with guest progress ----
  await A.page.evaluate(() => { const s = window.__BS.save(); s.stats.played = 5; s.brawlers.nova.tro = 60; });
  await A.give({ coins: 4321 });
  await A.form('up', 'a@b.co', 'secret1');
  check(/3-20/.test(await A.text('#acmsg')), 'an email address is not an ID');
  await A.form('up', 'hero', '123');
  check(/6 characters/.test(await A.text('#acmsg')), 'a short password is refused');
  await A.form('up', 'Hero', 'secret1');
  let ia = await A.info();
  check(ia.signedIn && ia.label === 'hero' && ia.status === 'synced', 'sign-up logs in and saves (' + ia.status + ' ' + ia.error + ')');
  check((await cloudCoins('hero')) === 4321, 'the guest progress is in the database');
  const row = (await db.query('select pw from public.bs_accounts')).rows[0];
  check(/^\$2a\$/.test(row.pw), 'the password is stored as a bcrypt hash');

  // ---- device B ----
  const B = await device('B');
  await B.form('up', 'hero', 'secret1');
  check(/already taken/.test(await B.text('#acmsg')), 'an ID can be registered once');
  await B.form('in', 'hero', 'wrong-pw');
  check(/Wrong ID or password/.test(await B.text('#acmsg')), 'a wrong password is refused');
  await B.form('in', 'hero', 'secret1');
  check((await B.save()).coins === 4321 && (await B.save()).brawlers.nova.tro === 60 && !(await B.page.$('#modal.show')), 'another device continues after logging in');
  await B.give({ coins: 5000 });
  await B.page.waitForTimeout(3200);
  check((await cloudCoins('hero')) === 5000, 'a change uploads by itself');
  await A.sync();
  check((await A.save()).coins === 5000, 'and reaches the first device');

  // ---- both changed: the player picks ----
  A.offline = true;
  await A.give({ coins: 111 });
  await A.page.waitForTimeout(3000);
  await B.give({ coins: 222 });
  await B.page.waitForTimeout(3200);
  A.offline = false;
  await A.page.evaluate(() => { window.__BS.cloud().syncNow(); });
  await A.page.waitForSelector('#modal.show');
  check(/Two different saves/.test(await A.text('#modal')), 'two different saves ask the player');
  await A.page.click('#modal [data-mb="0"]');
  await A.page.waitForTimeout(600);
  check((await cloudCoins('hero')) === 111, 'keeping this device uploads it');
  await B.sync();
  check((await B.save()).coins === 111, 'and the other device follows');

  // ---- restart keeps the login; logout ends the session on the server ----
  await A.page.reload();
  await A.page.waitForTimeout(900);
  check((await A.info()).signedIn && (await A.info()).status === 'synced', 'the login survives a restart');
  const n0 = +(await db.query('select count(*) n from public.bs_sessions')).rows[0].n;
  await A.page.evaluate(() => window.__BS.UI.open('account'));
  await A.page.click('[data-out]');
  await A.page.waitForTimeout(800);
  const n1 = +(await db.query('select count(*) n from public.bs_sessions')).rows[0].n;
  check(!(await A.info()).signedIn && (await A.save()).coins === 150 && n1 === n0 - 1, 'logging out resets the device and deletes its session');
  await A.form('in', 'hero', 'secret1');
  check((await A.save()).coins === 111, 'logging back in restores everything');

  // ---- a session removed on the server asks to log in again ----
  await db.exec('delete from public.bs_sessions');
  await B.give({ coins: 999 });
  await B.page.waitForTimeout(3200);
  const ib = await B.info();
  check(!ib.signedIn && ib.expired && (await B.save()).coins === 999, 'an ended session logs out but keeps the local progress');
  await B.page.evaluate(() => window.__BS.UI.open('settings'));
  check(/Session ended/.test(await B.text('#panel')), 'and the settings say so');

  // ---- a second ID is separate ----
  const D = await device('D');
  await D.form('up', 'friend_2', 'hunter22');
  check((await D.info()).label === 'friend_2' && (await cloudCoins('friend_2')) === 150, 'another ID has its own save');

  await browser.close();
  console.log(errors.length ? `\n${errors.length} FAILED` : '\nall supabase tests passed');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
