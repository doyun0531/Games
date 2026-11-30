#!/usr/bin/env node
'use strict';
// Measures PERF_NORM in src/js/19-meta.js: each brawler's usual share of the performance score
// (perfScoreOf in 01-util.js) in each 3v3 mode. A thrower or a healer scores far more than a tank
// or an assassin for the same help to the team, so the score is divided by that share before it is
// compared with the teammates' scores. Only part of the gap is taken out (DAMPEN: the norm is
// raised to this power): a brawler that gets more takedowns than its teammates should still be
// seen doing so, even when that brawler usually does.
// Uses two balance-test runs: one to measure, one to check how evenly the brawlers come out.
// Usage: node blast-squad/tools/balance-test.cjs 3000 --modes=gem,ball,ko,bounty --seed=11 --json=/tmp/train.json
//        node blast-squad/tools/balance-test.cjs 1500 --modes=gem,ball,ko,bounty --seed=23 --json=/tmp/test.json
//        node blast-squad/tools/perf-norm.cjs /tmp/train.json /tmp/test.json   (prints PERF_NORM to paste)
const fs = require('node:fs');
const { load } = require('./load.cjs');

const DAMPEN = 0.5;
const { perfScoreOf } = load({ files: ['01-util.js'], names: ['perfScoreOf'] });
// balance-test rows: st = [dmg, kills, deaths, heal, ...], obj = [gems, goals, stars]
const raw = (mode, st, ob) => Math.max(0, perfScoreOf({ dmg: st[0], kills: st[1], deaths: st[2], heal: st[3], gems: ob[0], goals: ob[1], stars: ob[2] }, mode));
const rows = (f) => {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  return j.results.filter((r) => !r.err && !r.nan && r.obj && r.winner != null && r.winner >= 0).map((r) => ({ r, job: j.jobs[r.i] }));
};
const [trainFile, testFile] = process.argv.slice(2);
const train = rows(trainFile), test = rows(testFile || trainFile);

// perf of every slot: its score / its team's average score, scores divided by the norm
const each = (data, norm, fn) => {
  for (const { r, job } of data) {
    const sc = job.slots.map((s, k) => raw(job.mode, r.st[k], r.obj[k]) / ((norm[job.mode] || {})[s.bk] || 1));
    job.slots.forEach((s, k) => {
      const team = job.slots.map((x, i) => i).filter((i) => job.slots[i].team === s.team);
      const avg = team.reduce((a, i) => a + sc[i], 0) / team.length;
      fn(job, s, avg < 1 ? 1 : sc[k] / avg, r);
    });
  }
};
// full norm: scale each cell by its average perf until every brawler averages 1
const full = {};
for (let it = 0; it < 10; it++) {
  const acc = {};
  each(train, full, (job, s, p) => { const key = job.mode + ':' + s.bk; const a = (acc[key] = acc[key] || [0, 0]); a[0] += p; a[1]++; });
  for (const key in acc) { const [m, bk] = key.split(':'); (full[m] = full[m] || {})[bk] = ((full[m] || {})[bk] || 1) * acc[key][0] / acc[key][1]; }
}
const NORM = {};
for (const m of Object.keys(full)) { NORM[m] = {}; for (const bk of Object.keys(full[m]).sort()) NORM[m][bk] = +Math.pow(full[m][bk], DAMPEN).toFixed(2); }

const by = {};
each(test, NORM, (job, s, p, r) => {
  const won = s.team === r.winner, b = (by[s.bk] = by[s.bk] || { w: 0, l: 0, cut: 0, eased: 0 });
  if (won) { b.w++; if (p < 0.8) b.cut++; } else { b.l++; if (p >= 1.1) b.eased++; }
});
console.log('wins paid less / losses eased, per brawler (test run):');
console.log('  ' + Object.entries(by).sort((a, c) => a[1].cut / a[1].w - c[1].cut / c[1].w).map(([k, b]) => `${k} ${Math.round(b.cut / b.w * 100)}%/${Math.round(b.eased / b.l * 100)}%`).join(', '));
console.log('const PERF_NORM = {');
for (const m of ['gem', 'ball', 'ko', 'bounty']) if (NORM[m]) console.log(`    ${m}: { ${Object.entries(NORM[m]).map(([k, v]) => `${k}: ${v}`).join(', ')} },`);
console.log('};');
