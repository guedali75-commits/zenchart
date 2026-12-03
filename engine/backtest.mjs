/* Backtest ZenChart : rejoue l'Analyse auto sur l'historique disponible (≈ 1 an), sans jamais voir le futur.
   À chaque heure, le moteur ne reçoit que les bougies déjà clôturées (exactement comme en direct),
   émet un signal si les règles sont réunies (un seul actif par marché), puis le signal est suivi
   bougie M15 par bougie M15 : ordre limite, TP1 (50 %) + stop à l'entrée, TP2, stop, expiration 48 h.
   Usage : SYM=frxXAUUSD node engine/backtest.mjs  → écrit bt-<SYM>.json */
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
const {smc, makeSetup, toBars, SYMS, SIG_LIFE, brokenZone: bzCore, BZ_LIFE: BZL} = createRequire(import.meta.url)('./core.cjs');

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
  for (let page = 0; page < 40; page++) {
    const m = await req({ticks_history: SYM, count: 5000, end, style: 'candles', granularity: tf});
    if (m.error || !m.candles || !m.candles.length) break;
    const b = toBars(m.candles).filter(x => !all.length || x.t < all[0].t);
    if (!b.length) break;
    all = b.concat(all); end = all[0].t - 1;
  }
  return all;
}
const H = {};
for (const [n, tf] of [['D1', 86400], ['H4', 14400], ['H1', 3600], ['M15', 900]]) { H[n] = history(tf); }
for (const k in H) H[k] = await H[k];
ws.close();
const TF = {D1: 86400, H4: 14400, H1: 3600, M15: 900};
console.log('HIST', SYM, Object.entries(H).map(([k, v]) => `${k}:${v.length}`).join(' '),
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
function follow(s, life = SIG_LIFE){
  const B = H.M15, long = s.dir === 1, e = s.e, risk = Math.abs(e - s.sl) || 1e-12, end = s.t + life;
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

/* ---------- variantes testées ---------- */
const eqOf = h4 => (h4.strong.p + h4.weak.p) / 2;
function fixed(base, R, rr, tp1R){ /* même entrée et même stop, objectif fixe en R */
  const risk = Math.abs(base.e - base.sl); return {...base, tp: base.e + base.dir * rr * risk, tp1: tp1R ? base.e + base.dir * tp1R * risk : null, rr};
}
function choch(R, rr, tp1R, needD1, o = {}){ /* entrée au marché après un CHoCH M15 récent dans le sens du H4, prix du bon côté de l'équilibre */
  const h4 = R.H4, m = R.M15; if (!h4 || !m) return null;
  const bias = h4.trend, price = m.last.c, eq = eqOf(h4);
  if (bias === -1 ? price < eq : price > eq) return null;
  if (needD1 && (!R.D1 || R.D1.trend !== bias)) return null;
  if (o.spike && ((/^BOOM/.test(SYM) && bias !== 1) || (/^CRASH/.test(SYM) && bias !== -1))) return null;
  if (o.session && /^(frx|OTC_)/.test(SYM)) { const hr = new Date(m.last.t * 1000).getUTCHours(); if (hr < 7 || hr >= 20) return null; }
  const ev = m.events.filter(e => e.k === 'CHoCH').pop();
  if (!ev || ev.d !== bias || m.trend !== bias || m.last.t - ev.t > 4 * 900) return null;
  if (o.sweep) { /* le sommet (vente) / creux (achat) qui a précédé le CHoCH doit avoir balayé un sommet / creux antérieur */
    const B = H.M15, j = idxAt(B, m.strong.t); if (j < 45) return null;
    let ext = bias === -1 ? -Infinity : Infinity; for (let q = j - 40; q <= j - 3; q++) ext = bias === -1 ? Math.max(ext, B[q].h) : Math.min(ext, B[q].l);
    if (bias === -1 ? !(m.strong.p > ext) : !(m.strong.p < ext)) return null;
  }
  const slp = bias === -1 ? m.strong.p + m.atr * 0.25 : m.strong.p - m.atr * 0.25;
  const risk = Math.abs(price - slp); if (risk <= 0 || (bias === -1 ? slp <= price : slp >= price)) return null;
  if (risk > h4.atr * 1.5) return null;
  return {dir: bias, e: price, sl: slp, tp: price + bias * rr * risk, tp1: tp1R ? price + bias * tp1R * risk : null, rr};
}

/* BrokenZones H4 « pas de retour » (robot MT5 BrokenZones_H4_EA v1.60) : premier swing H4 (3 bougies de chaque côté)
   cassé par une clôture dans le sens de la tendance (sommets descendants / creux montants), la bougie H4 suivante
   ne revient pas toucher le niveau → entrée au marché, stop 0,05 ATR derrière le niveau (min 0,3 ATR), TP 3R.
   Filtre anti-range : Efficiency Ratio des 20 dernières clôtures D1 >= erMin. */
function atrAt(B, j, n = 14){ let s = 0, c = 0; for (let q = Math.max(1, j - n + 1); q <= j; q++) { s += Math.max(B[q].h, B[q - 1].c) - Math.min(B[q].l, B[q - 1].c); c++; } return c ? s / c : 0; }
function erD1(T, n = 20){ const D = H.D1, i = idxAt(D, T) - 1; if (i < n) return 1; const net = Math.abs(D[i].c - D[i - n].c); let path = 0; for (let q = i - n + 1; q <= i; q++) path += Math.abs(D[q].c - D[q - 1].c); return path ? net / path : 0; }
function brokenZone(T, o = {}){
  const B = H.H4, i = idxAt(B, T); if (i < 320 || B[i].t !== T) return null;
  const j = i - 2, k = i - 1, S = 3;
  if (o.er && erD1(T) < o.er) return null;
  const isH = q => { for (let m = 1; m <= S; m++) if (!(B[q].h > B[q - m].h && B[q].h >= B[q + m].h)) return false; return true; };
  const isL = q => { for (let m = 1; m <= S; m++) if (!(B[q].l < B[q - m].l && B[q].l <= B[q + m].l)) return false; return true; };
  const ph = [], pl = []; for (let q = j - 300; q <= j - S - 1; q++) { if (isH(q)) ph.push(q); if (isL(q)) pl.push(q); }
  for (const dir of [-1, 1]) {
    if (o.only && o.only !== dir) continue;
    const piv = dir === -1 ? pl : ph, opp = dir === -1 ? ph : pl;
    const oc = opp.filter(q => q + S <= j); if (oc.length < 2) continue;
    const a1 = oc.at(-1), a0 = oc.at(-2);
    if (dir === -1 ? !(B[a1].h < B[a0].h) : !(B[a1].l > B[a0].l)) continue;
    for (const q of piv) {
      const L = dir === -1 ? B[q].l : B[q].h;
      if (dir * (B[j].c - L) <= 0) continue;
      let before = false; for (let b = q + S + 1; b < j; b++) if (dir * (B[b].c - L) > 0) { before = true; break; }
      if (before) continue;
      if (dir === -1 ? B[k].h >= L : B[k].l <= L) return null;      /* retour sur le niveau : cassure faible */
      const a = atrAt(B, j), e = B[k].c; let sl = L - dir * 0.05 * a;
      if (dir * (e - sl) < 0.3 * a) sl = e - dir * 0.3 * a;
      const risk = Math.abs(e - sl);
      return {dir, e, sl, tp: e + dir * 3 * risk, tp1: null, rr: 3};
    }
  }
  return null;
}
const BZ_LIFE = 200 * 14400;
const VARIANTS = {
  base:        {life: SIG_LIFE, f: (R, st) => st.dir ? {dir: st.dir, e: st.e, sl: st.sl, tp: st.tp, tp1: st.tp1, rr: st.rr} : null},
  C3:          {life: SIG_LIFE, f: R => choch(R, 3, 1, false)},
  C3_sweep:    {life: SIG_LIFE, f: R => choch(R, 3, 1, false, {sweep: true})},
  C3_spike:    {life: SIG_LIFE, f: R => choch(R, 3, 1, false, {spike: true})},
  C3_session:  {life: SIG_LIFE, f: R => choch(R, 3, 1, false, {session: true})},
  C3_filtres:  {life: SIG_LIFE, f: R => choch(R, 3, 1, false, {spike: true, session: true})},
  C3_tout:     {life: SIG_LIFE, f: R => choch(R, 3, 1, false, {sweep: true, spike: true, session: true})},
  C2_filtres:  {life: SIG_LIFE, f: R => choch(R, 2, 1, false, {spike: true, session: true})},
  BZ_brut:     {life: BZ_LIFE, f: (R, st, T) => brokenZone(T)},
  BZ:          {life: BZ_LIFE, f: (R, st, T) => brokenZone(T, {er: 0.30})},
  BZ_er40:     {life: BZ_LIFE, f: (R, st, T) => brokenZone(T, {er: 0.40})},
  BZ_site:     {life: BZL, f: (R, st, T) => { const i = idxAt(H.H4, T), d = idxAt(H.D1, T); if (i < 400 || d < 30) return null;
    const z = bzCore(H.H4.slice(i - 399, i + 1), H.D1.slice(d - 29, d + 1), R.M15.last.c, T); return z.dir ? z : null; }},
};
const trades = {}; const busy = {}; for (const v in VARIANTS) { trades[v] = []; busy[v] = 0; }
if (H.M15.length > 1000 && H.H4.length > 100) {
  const start = Math.max(H.M15[600].t, H.H1[200] ? H.H1[200].t : 0, H.H4[150] ? H.H4[150].t : 0, H.D1[60] ? H.D1[60].t : 0);
  const stop = H.M15.at(-1).t;
  for (let T = Math.ceil(start / 3600) * 3600; T <= stop; T += 3600) {
    const R = {D1: analyse('D1', T), H4: analyse('H4', T), H1: analyse('H1', T), M15: analyse('M15', T)};
    if (!R.H4 || !R.H1 || !R.M15) continue;
    const st = makeSetup(SYM, R);
    for (const [v, V] of Object.entries(VARIANTS)) {
      if (T < busy[v]) continue;
      const sg = V.f(R, st, T); if (!sg) continue;
      const sig = {...sg, sym: SYM, t: T - 900};
      const res = follow(sig, V.life);
      trades[v].push({dir: sig.dir, t: sig.t, st: res.st, r: Math.round(res.r * 100) / 100});
      busy[v] = res.tEnd === Infinity ? Infinity : res.tEnd + 1;
    }
  }
}
const statsOf = list => { const done = list.filter(t => ['tp', 'be', 'sl', 'closed'].includes(t.st)), sum = done.reduce((a, t) => a + t.r, 0), wins = done.filter(t => t.r > 0).length;
  let peak = 0, cum = 0, dd = 0; for (const t of done) { cum += t.r; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak); }
  return {signals: list.length, filled: done.length, wins, winRate: done.length ? Math.round(wins / done.length * 1000) / 10 : null, sumR: Math.round(sum * 100) / 100, avgR: done.length ? Math.round(sum / done.length * 100) / 100 : null, maxDD: Math.round(dd * 100) / 100,
    tp: done.filter(t => t.st === 'tp').length, sl: done.filter(t => t.st === 'sl').length}; };
const stats = {sym: SYM, from: H.M15[0] && H.M15[0].t, to: H.M15.at(-1) && H.M15.at(-1).t, v: {}};
const mid = H.M15.length ? (H.M15[0].t + H.M15.at(-1).t) / 2 : 0;
for (const v in VARIANTS) { stats.v[v] = statsOf(trades[v]); stats.v[v].h1 = statsOf(trades[v].filter(t => t.t < mid)).sumR; stats.v[v].h2 = statsOf(trades[v].filter(t => t.t >= mid)).sumR; }
console.log('STATS', JSON.stringify(stats));
writeFileSync(`bt-${SYM}.json`, JSON.stringify({stats, trades}));
