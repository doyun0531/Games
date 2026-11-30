// 3v3 trophies by performance, and the star player count: unit checks through the real Meta code,
// the result screen, the lobby and the brawler screen, and one real Gem Rush match played by a bot.
// Usage: NODE_PATH=$(npm root -g) node blast-squad/tools/perf-test.cjs
const { chromium } = require('playwright');
const path = require('node:path');

const root = path.join(__dirname, '..');
const errors = [];
const fail = (m) => { errors.push(m); console.log('FAIL - ' + m); };
const ok = (m) => console.log('ok - ' + m);
const check = (cond, m) => (cond ? ok(m) : fail(m));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => fail('page error: ' + e.message));
  await page.goto('file://' + path.join(root, 'index.html'));
  await page.waitForTimeout(700);

  // A 3v3 match on nova at 650 trophies, total above 1,000 (no new-player bonus). `me`, `mate`:
  // performance scores (kills x3 each) for the player and both teammates, before each brawler's norm.
  const run = (o) => page.evaluate((o) => {
    const B = window.__BS, M = B.Meta, s = B.save();
    for (const k of ['nova', 'brick', 'pip']) { if (!s.brawlers[k]) s.brawlers[k] = { tro: 0, best: 0, lvl: 1, gad: [], st: [], gadget: -1, star: -1, games: 0, wins: 0, mvps: 0 }; }
    s.brawlers.nova.tro = o.tro == null ? 650 : o.tro;
    s.brawlers.brick.tro = 700;
    s.sel = 'nova';
    const ev = M.events(Date.now()).find((e) => e.mode === 'gem' && e.ready);
    const cfg = M.matchCfg(ev, 'nova', Date.now());
    const me = cfg.slots[0];
    // teammates and enemies all play nova, so the brawler norm cancels out
    cfg.slots.forEach((sl) => { sl.bk = 'nova'; });
    const stat = (k) => ({ kills: k, deaths: 0, dmg: 0, heal: 0, gems: 0, goals: 0, stars: 0 });
    const stats = cfg.slots.map((sl, i) => stat(i === 0 ? o.me : sl.team === me.team ? o.mate : 3));
    const result = { winner: o.win ? me.team : 1 - me.team, rank: [], mvp: o.mvp ? 0 : -1, score: [3, 10], stats };
    const sum = M.applyResult(cfg, result, 0, Date.now(), o.abandoned ? { abandoned: true } : undefined);
    if (o.show) B.UI.showResult(sum, result, cfg, () => {}, () => {});
    return { delta: sum.troDelta, base: sum.troBase, tier: sum.perfTier, perf: sum.perf, mvps: s.stats.mvps, bmvps: s.brawlers.nova.mvps };
  }, o);

  // 650 trophies: win +8, loss -5
  let r = await run({ win: false, me: 4, mate: 1 }); // 4 vs (4+1+1)/3 = 2 -> perf 2
  check(r.base === -5 && r.delta === -2 && r.tier === 'great', `a great game in a loss: ${r.delta} instead of ${r.base} (perf ${r.perf.toFixed(2)})`);
  r = await run({ win: false, me: 2, mate: 1.5 }); // 2 / 1.67 = 1.2
  check(r.delta === -3 && r.tier === 'good', `a good game in a loss: ${r.delta} (perf ${r.perf.toFixed(2)})`);
  r = await run({ win: false, me: 2, mate: 2 });
  check(r.delta === -5 && r.tier === '', 'an average game in a loss: the full -5');
  r = await run({ win: true, me: 0.5, mate: 3 }); // 0.5 / 2.17 = 0.23
  check(r.base === 8 && r.delta === 4 && r.tier === 'low', `little help in a win: +${r.delta} instead of +${r.base}`);
  r = await run({ win: true, me: 1.5, mate: 2.5 }); // 1.5 / 2.17 = 0.69
  check(r.delta === 6 && r.tier === 'fair', `a quiet game in a win: +${r.delta}`);
  r = await run({ win: true, me: 6, mate: 1 }); // 6 / 2.67 = 2.25
  check(r.delta === 12 && r.tier === 'carry', `carrying the team in a win: +${r.delta} instead of +8`);
  r = await run({ win: true, me: 3, mate: 1.5 }); // 3 / 2 = 1.5
  check(r.delta === 10 && r.tier === 'great', `a great game in a win: +${r.delta}`);
  r = await run({ win: true, me: 2.2, mate: 2 }); // 1.06
  check(r.delta === 8 && r.tier === '', 'an average game in a win: +8');
  r = await run({ win: false, me: 12, mate: 0.5 });
  check(r.delta === -2 && r.tier === 'great', 'a loss never pays: at best half the loss');
  r = await run({ win: false, me: 0, mate: 0 });
  check(r.delta === -5 && r.tier === '', 'a match where nobody did anything is not judged');
  r = await run({ win: false, me: 6, mate: 1, abandoned: true });
  check(r.delta === -5 && r.tier === '', 'leaving the match always costs the full loss');
  r = await run({ win: false, me: 6, mate: 1, tro: 120 }); // 100-199: -2, halved
  check(r.base === -2 && r.delta === -1, `halving rounds in the player's favour: ${r.delta} instead of ${r.base}`);
  r = await run({ win: false, me: 2, mate: 1.5, tro: 160 }); // -2 x 0.75 = -1.5 -> -1
  check(r.delta === -1, `a quarter off -2 is -1: ${r.delta}`);

  // the reported Knockout case: Sizzle 2 kills 2 deaths, teammates 1/2 and 0/2 (more kills, more damage)
  const ko = await page.evaluate(() => {
    const M = window.__BS.Meta;
    const cfg = { mode: 'ko', slots: [{ team: 0, bk: 'sizzle' }, { team: 0, bk: 'volt' }, { team: 0, bk: 'nova' }, { team: 1, bk: 'nova' }] };
    const st = (kills, deaths, dmg) => ({ kills, deaths, dmg });
    // teammates' damage: about what those brawlers usually deal in Knockout
    for (const [mates, dmg] of [[['volt', 'nova'], [15000, 10000]], [['brick', 'shade'], [10000, 6000]], [['pip', 'gizmo'], [22000, 18000]]]) {
      cfg.slots[1].bk = mates[0]; cfg.slots[2].bk = mates[1];
      const p = M.teamPerf(cfg, { stats: [st(2, 2, 20000), st(1, 2, dmg[0]), st(0, 2, dmg[1]), st(3, 0, 20000)] }, 0);
      if (p < 1.1) return mates.join('+') + ' ' + p.toFixed(2);
    }
    return '';
  });
  check(!ko, 'Knockout: 2 kills against 1 and 0 eases the loss on Sizzle with any teammates ' + ko);
  // the norm: a tank that scores half of what a thrower scores did as well as its usual share
  const fair = await page.evaluate(() => {
    const M = window.__BS.Meta;
    const cfg = { mode: 'gem', slots: [{ team: 0, bk: 'brick' }, { team: 0, bk: 'pip' }, { team: 0, bk: 'nova' }, { team: 1, bk: 'nova' }] };
    const N = M.PERF_NORM.gem;
    const st = (s) => ({ kills: s / 3 });
    const stats = [st(6 * N.brick), st(6 * N.pip), st(6 * N.nova), st(6)];
    return [M.teamPerf(cfg, { stats }, 0), M.teamPerf(cfg, { stats }, 1)];
  });
  check(Math.abs(fair[0] - 1) < 0.01 && Math.abs(fair[1] - 1) < 0.01, `each brawler is compared with its usual score (${fair.map((x) => x.toFixed(2)).join(', ')})`);

  // star player count
  await page.evaluate(() => { window.__BS.save().stats.mvps = 0; window.__BS.save().brawlers.nova.mvps = 0; });
  r = await run({ win: true, me: 6, mate: 1, mvp: true, show: true });
  check(r.mvps === 1 && r.bmvps === 1, 'a star player game is counted overall and for the brawler');
  r = await run({ win: false, me: 4, mate: 1, show: true });
  await page.waitForTimeout(300);
  const chips = await page.evaluate(() => document.querySelector('#result .chips').textContent);
  check(/Great game: -2 instead of -5/.test(chips), 'the result screen explains the change: ' + chips.match(/Great game[^A-Z]*/));
  await page.screenshot({ path: '/tmp/perf-result.png' });
  r = await run({ win: true, me: 6, mate: 1, mvp: true, show: true });
  await page.waitForTimeout(300);
  check(/star player! \(★ 2\)/.test(await page.evaluate(() => document.querySelector('#result .chips').textContent)), 'the star player chip shows the count');
  await page.evaluate(() => window.__BS.UI.showLobby());
  await page.waitForTimeout(300);
  check(/★ 2/.test(await page.evaluate(() => document.querySelector('#lobby .prof').textContent)), 'the lobby shows the star player count');
  await page.screenshot({ path: '/tmp/perf-lobby.png' });
  await page.evaluate(() => window.__BS.UI.open('brawler', 'nova'));
  await page.waitForTimeout(300);
  check(/Star player 2×/.test(await page.evaluate(() => document.querySelector('#panel').textContent)), 'the brawler screen shows its own count');
  await page.screenshot({ path: '/tmp/perf-brawler.png' });

  // a real match: the summary carries a performance figure
  await page.evaluate(() => { window.__BS.UI.showLobby(); const ev = window.__BS.Meta.events(Date.now()).find((e) => e.mode === 'gem' && e.ready); window.__BS.Game.play(ev, 'nova'); });
  await page.waitForFunction(() => !!window.__BS.match(), null, { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => { window.__BS.autoplay(0.7); window.__BS.speed(8); });
  await page.waitForFunction(() => document.querySelector('#result.show'), null, { timeout: 240000 });
  const real = await page.evaluate(() => document.querySelector('#result .chips').textContent);
  ok('real match result: ' + real.replace(/\s+/g, ' ').slice(0, 160));

  await browser.close();
  console.log(errors.length ? `\n${errors.length} FAILED` : '\nall performance tests passed');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
