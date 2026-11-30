#!/usr/bin/env node
'use strict';
// Measures PERF_NORM in src/js/19-meta.js: each brawler's usual share of the performance score
// (perfScoreOf in 01-util.js) in each 3v3 mode, so 3v3 trophies compare a player with what their
// brawler usually scores rather than rewarding damage-heavy kits. Uses two balance-test runs: one to
// measure, one to check that every brawler then averages about 1 and is cut or eased equally often.
// Usage: node blast-squad/tools/balance-test.cjs 3000 --modes=gem,ball,ko,bounty --seed=11 --json=/tmp/train.json
//        node blast-squad/tools/balance-test.cjs 1500 --modes=gem,ball,ko,bounty --seed=23 --json=/tmp/test.json
//        node blast-squad/tools/perf-norm.cjs /tmp/train.json /tmp/test.json   (prints NORM=... to paste)
// The score here mirrors perfScoreOf; keep the two in step.

const fs = require('fs');
const raw = (st, ob) => Math.max(0, st[1] * 3 + st[0] / 1000 + st[3] / 1500 + ob[0] * 1.5 + ob[1] * 5 + ob[2] * 1.5 - st[2] * 0.5);
const rows = (f) => { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j.results.filter((r) => !r.err && !r.nan && r.winner != null && r.winner >= 0).map((r) => ({ r, job: j.jobs[r.i] })); };
const train = rows(process.argv[2]), test = rows(process.argv[3]);
const sum = {}, cnt = {}, msum = {}, mcnt = {};
for (const { r, job } of train) job.slots.forEach((s, k) => { const v = raw(r.st[k], r.obj[k]); const key = job.mode + ':' + s.bk; sum[key] = (sum[key] || 0) + v; cnt[key] = (cnt[key] || 0) + 1; msum[job.mode] = (msum[job.mode] || 0) + v; mcnt[job.mode] = (mcnt[job.mode] || 0) + 1; });
const NORM = {};
for (const key of Object.keys(sum).sort()) { const [m, bk] = key.split(':'); (NORM[m] = NORM[m] || {})[bk] = +((sum[key] / cnt[key]) / (msum[m] / mcnt[m])).toFixed(2); }
// refine: scale each cell by its average perf until every brawler averages ~1 (train only)
for (let it = 0; it < 8; it++) {
  const acc = {};
  for (const { r, job } of train) {
    const sc = job.slots.map((s, k) => raw(r.st[k], r.obj[k]) / NORM[job.mode][s.bk]);
    job.slots.forEach((s, k) => {
      const team = job.slots.map((x, i) => i).filter((i) => job.slots[i].team === s.team);
      const avg = team.reduce((a, i) => a + sc[i], 0) / team.length;
      const key = job.mode + ':' + s.bk; const a = (acc[key] = acc[key] || [0, 0]); a[0] += avg < 1 ? 1 : sc[k] / avg; a[1]++;
    });
  }
  for (const key in acc) { const [m, bk] = key.split(':'); NORM[m][bk] *= acc[key][0] / acc[key][1]; }
}
for (const m in NORM) for (const bk in NORM[m]) NORM[m][bk] = +NORM[m][bk].toFixed(2);
console.log('NORM=' + JSON.stringify(NORM));
console.log('min samples per cell', Math.min(...Object.values(cnt)));
const evalOn = (data, label) => {
  const by = {}, mb = {}, tiers = { win: {}, loss: {} };
  for (const { r, job } of data) {
    const sc = job.slots.map((s, k) => raw(r.st[k], r.obj[k]) / NORM[job.mode][s.bk]);
    for (let k = 0; k < job.slots.length; k++) {
      const team = job.slots.map((s, i) => i).filter((i) => job.slots[i].team === job.slots[k].team);
      const avg = team.reduce((a, i) => a + sc[i], 0) / team.length;
      const perf = avg < 1 ? 1 : sc[k] / avg;
      const out = job.slots[k].team === r.winner ? 'win' : 'loss';
      const tier = out === 'loss' ? (perf >= 1.4 ? 'great' : perf >= 1.1 ? 'good' : '-') : (perf < 0.5 ? 'low' : perf < 0.8 ? 'fair' : '-');
      tiers[out][tier] = (tiers[out][tier] || 0) + 1;
      for (const [M, key] of [[by, job.slots[k].bk], [mb, job.mode + ':' + job.slots[k].bk]]) {
        const b = (M[key] = M[key] || { n: 0, perf: 0, bad: 0, good: 0, w: 0, l: 0 });
        b.n++; b.perf += perf; if (out === 'win') { b.w++; if (tier !== '-') b.bad++; } else { b.l++; if (tier !== '-') b.good++; }
      }
    }
  }
  const pct = (o) => { const t = Object.values(o).reduce((a, b) => a + b); return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, (v / t * 100).toFixed(0) + '%'])); };
  console.log(`[${label}] win tiers`, pct(tiers.win), 'loss tiers', pct(tiers.loss));
  const list = Object.entries(by).map(([k, b]) => [k, b.perf / b.n, b.bad / b.w, b.good / b.l]);
  console.log(`  per brawler: avg perf ${Math.min(...list.map((x) => x[1])).toFixed(2)}-${Math.max(...list.map((x) => x[1])).toFixed(2)}, wins cut ${(Math.min(...list.map((x) => x[2])) * 100).toFixed(0)}-${(Math.max(...list.map((x) => x[2])) * 100).toFixed(0)}%, losses eased ${(Math.min(...list.map((x) => x[3])) * 100).toFixed(0)}-${(Math.max(...list.map((x) => x[3])) * 100).toFixed(0)}%`);
  const m = Object.entries(mb).map(([k, b]) => [k, b.perf / b.n]).sort((a, c) => a[1] - c[1]);
  console.log('  mode x brawler avg perf', m[0][0], m[0][1].toFixed(2), '...', m[m.length - 1][0], m[m.length - 1][1].toFixed(2));
};
evalOn(train, 'train'); evalOn(test, 'test');
