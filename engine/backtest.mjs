/* Backtest ZenChart : rejoue l'Analyse auto sur l'historique disponible (≈ 1 an), sans jamais voir le futur.
   À chaque heure, le moteur ne reçoit que les bougies déjà clôturées (exactement comme en direct),
   émet un signal si les règles sont réunies (un seul actif par marché), puis le signal est suivi
   bougie M15 par bougie M15 : ordre limite, TP1 (50 %) + stop à l'entrée, TP2, stop, expiration 48 h.
   Usage : SYM=frxXAUUSD node engine/backtest.mjs  → écrit bt-<SYM>.json */
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
const {smc, makeSetup, toBars, SYMS, SIG_LIFE} = createRequire(import.meta.url)('./core.cjs');

const SYM = process.env.SYM;
const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
let rid = 0; const wait = new Map();
const req = msg => new Promise(res => { const id = ++rid; wait.set(id, res); ws.send(JSON.stringify({...msg, req_id: id})); setTimeout(() => { if (wait.has(id)) { wait.delete(id); res({error: {code: 'Timeout'}}); } }, 30000); });
ws.onmessage = e => { const m = JSON.parse(e.data); const f = wait.get(m.req_id); if (f) { wait.delete(m.req_id); f(m); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

const act = await req({active_symbols: 'brief'});
for (const s of act.active_symbols || []) { const code = s.underlying_symbol || s.symbol; SYMS[code] = {dg: Math.max(0, Math.round(-Math.log10(+s.pip_size || 0.01)))}; }

/* historique complet par pages de 5000 bougies, en remontant le temps */
async function history(tf){
  let end = 'latest', all = [];
  for (let page = 0; page < 12; page++) {
    const m = await req({ticks_history: SYM, count: 5000, end, style: 'candles', granularity: tf});
    if (m.error || !m.candles || !m.candles.length) break;
    const b = toBars(m.candles).filter(x => !all.length || x.t < all[0].t);
    if (!b.length) break;
    all = b.concat(all); end = all[0].t - 1;
    if (m.candles.length < 4900) break;
  }
  return all;
}
const H = {};
for (const [n, tf] of [['D1', 86400], ['H4', 14400], ['H1', 3600], ['M15', 900]]) { H[n] = history(tf); }
for (const k in H) H[k] = await H[k];
ws.close();
const TF = {D1: 86400, H4: 14400, H1: 3600, M15: 900};
console.log(SYM, Object.entries(H).map(([k, v]) => `${k}:${v.length}`).join(' '),
  H.M15.length ? `du ${new Date(H.M15[0].t * 1000).toISOString().slice(0, 10)} au ${new Date(H.M15.at(-1).t * 1000).toISOString().slice(0, 10)}` : '');

/* index de la dernière bougie ouverte à l'instant T (elle est « en formation », smc() l'ignore) */
const idxAt = (arr, T) => { let lo = 0, hi = arr.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].t <= T) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
const cache = {};
function analyse(name, T){
  const arr = H[name], i = idxAt(arr, T); if (i < 60) return null;
  const key = name + i; if (cache[name] && cache[name].key === key) return cache[name].r;
  const r = smc(arr.slice(Math.max(0, i - 599), i + 1)); cache[name] = {key, r}; return r;
}
/* suivi d'un signal avec l'heure de sa conclusion */
function follow(s){
  const B = H.M15, long = s.dir === 1, e = s.e, risk = Math.abs(e - s.sl) || 1e-12, end = s.t + SIG_LIFE;
  const R1 = s.tp1 ? Math.abs(s.tp1 - e) / risk : 0, R2 = Math.abs(s.tp - e) / risk;
  let k = idxAt(B, s.t) + 1; while (k < B.length && B[k].t <= end && !(B[k].l <= e && B[k].h >= e)) k++;
  if (k >= B.length) return {st: 'open', r: 0, tEnd: Infinity};
  if (B[k].t > end) return {st: 'expired', r: 0, tEnd: end};
  let slc = s.sl, hit1 = false, last = k;
  for (; k < B.length && B[k].t <= end; k++) {
    const q = B[k]; last = k;
    if (long ? q.l <= slc : q.h >= slc) return hit1 ? {st: 'be', r: 0.5 * R1, tEnd: q.t, hit1} : {st: 'sl', r: -1, tEnd: q.t};
    if (s.tp1 && !hit1 && (long ? q.h >= s.tp1 : q.l <= s.tp1)) { hit1 = true; slc = e; }
    if (long ? q.h >= s.tp : q.l <= s.tp) return {st: 'tp', r: hit1 ? 0.5 * R1 + 0.5 * R2 : R2, tEnd: q.t, hit1};
  }
  if (k >= B.length) return {st: 'open', r: 0, tEnd: Infinity};
  const cur = (long ? B[last].c - e : e - B[last].c) / risk;
  return {st: 'closed', r: hit1 ? 0.5 * R1 + 0.5 * cur : cur, tEnd: end, hit1};
}

const trades = [];
if (H.M15.length > 1000 && H.H4.length > 100) {
  const start = Math.max(H.M15[600].t, H.H1[200] ? H.H1[200].t : 0, H.H4[150] ? H.H4[150].t : 0, H.D1[60] ? H.D1[60].t : 0);
  const stop = H.M15.at(-1).t;
  let busyUntil = 0;
  for (let T = Math.ceil(start / 3600) * 3600; T <= stop; T += 3600) {
    if (T < busyUntil) continue;
    const R = {D1: analyse('D1', T), H4: analyse('H4', T), H1: analyse('H1', T), M15: analyse('M15', T)};
    if (!R.H4 || !R.H1 || !R.M15) continue;
    const st = makeSetup(SYM, R);
    if (!st.dir) continue;
    const sig = {sym: SYM, dir: st.dir, e: st.e, sl: st.sl, tp: st.tp, tp1: st.tp1, rr: st.rr, t: R.M15.last.t, d1: !!(R.D1 && R.D1.trend === st.dir)};
    const res = follow(sig);
    trades.push({...sig, st: res.st, r: Math.round(res.r * 100) / 100, hit1: !!res.hit1, tEnd: res.tEnd === Infinity ? null : res.tEnd});
    busyUntil = res.tEnd === Infinity ? Infinity : res.tEnd + 1;
  }
}
const done = trades.filter(t => ['tp', 'be', 'sl', 'closed'].includes(t.st));
const sum = done.reduce((a, t) => a + t.r, 0), wins = done.filter(t => t.r > 0).length;
let peak = 0, cum = 0, dd = 0; for (const t of done) { cum += t.r; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak); }
const stats = {sym: SYM, from: H.M15[0] && H.M15[0].t, to: H.M15.at(-1) && H.M15.at(-1).t, signals: trades.length, filled: done.length, expired: trades.filter(t => t.st === 'expired').length,
  wins, winRate: done.length ? Math.round(wins / done.length * 1000) / 10 : null, sumR: Math.round(sum * 100) / 100, avgR: done.length ? Math.round(sum / done.length * 100) / 100 : null, maxDD: Math.round(dd * 100) / 100,
  tp: done.filter(t => t.st === 'tp').length, be: done.filter(t => t.st === 'be').length, sl: done.filter(t => t.st === 'sl').length, closed: done.filter(t => t.st === 'closed').length};
console.log('STATS', JSON.stringify(stats));
writeFileSync(`bt-${SYM}.json`, JSON.stringify({stats, trades}));
