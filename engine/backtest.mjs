/* Backtest ZenChart : rejoue l'Analyse auto sur l'historique disponible (≈ 1 an), sans jamais voir le futur.
   À chaque heure, le moteur ne reçoit que les bougies déjà clôturées (exactement comme en direct),
   émet un signal si les règles sont réunies (un seul actif par marché), puis le signal est suivi
   bougie M15 par bougie M15 : ordre limite, TP1 (50 %) + stop à l'entrée, TP2, stop, expiration 48 h.
   Usage : SYM=frxXAUUSD node engine/backtest.mjs  → écrit bt-<SYM>.json */
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
const {smc, makeSetup, toBars, SYMS, SIG_LIFE, brokenZone: bzCore, BZ_LIFE: BZL, sdzCont} = createRequire(import.meta.url)('./core.cjs');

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

/* ---------- module zones offre/demande (SDZ) du robot MT5 ORDER BLOC FUSION BOS, en M15 ----------
   Zones = base (≤ 5 petites bougies) + impulsion ≥ 2 ATR en ≤ 3 bougies. Sens : tendance H4 (swings 5) obligatoire,
   tendance M15 (swings majeurs 10) pas opposée. A = ordre limite au bord d'une zone fraîche (achats seulement, comme
   dans le robot), B = continuation (cassure du creux / sommet mineur après un sommet plus bas / creux plus haut),
   C = chasse au stop (mèche hors de la zone, clôture de rejet). Stop 0,5 ATR derrière (C : 0,15 ATR derrière la mèche),
   TP = swing majeur opposé non pris (≥ 1,5 R) sinon 2 R, break-even à 1,5 R. */
function sdzRun(){
  const B = H.M15, N = B.length, G = H.H4; if (N < 1500 || G.length < 320) return;
  const A = new Array(N).fill(0); { const tr = B.map((b, i) => i ? Math.max(b.h, B[i - 1].c) - Math.min(b.l, B[i - 1].c) : b.h - b.l); let sm = 0; for (let i = 0; i < N; i++) { sm += tr[i]; if (i >= 14) sm -= tr[i - 14]; A[i] = sm / Math.min(i + 1, 14); } }
  const swingIdx = (S, high) => { const out = []; for (let i = S; i < N - S; i++) { let ok = true; for (let k = 1; k <= S && ok; k++) { if (high) { if (B[i - k].h >= B[i].h || B[i + k].h > B[i].h) ok = false; } else { if (B[i - k].l <= B[i].l || B[i + k].l < B[i].l) ok = false; } } if (ok) out.push(i); } return out; };
  const MJH = swingIdx(10, true), MJL = swingIdx(10, false), MNH = swingIdx(3, true), MNL = swingIdx(3, false);
  const recent = (arr, S, c, lo) => { const out = []; for (let q = arr.length - 1; q >= 0; q--) { const i = arr[q]; if (i > c - S) continue; if (i < lo + S) break; out.push(i); } return out; };
  /* tendance H4 (même logique que le robot) pour chaque bougie H4 en formation f */
  const htfCache = {};
  const htf = f => { if (f in htfCache) return htfCache[f]; const S = 5; let h = [], l = [];
    for (let i = f - S - 1; i >= Math.max(S, f - 299) && (h.length < 2 || l.length < 2); i--) { let iH = true, iL = true;
      for (let k = 1; k <= S; k++) { if (G[i - k].h >= G[i].h || G[i + k].h > G[i].h) iH = false; if (G[i - k].l <= G[i].l || G[i + k].l < G[i].l) iL = false; }
      if (iH && h.length < 2) h.push(G[i].h); if (iL && l.length < 2) l.push(G[i].l); }
    let r = 0; if (h.length === 2 && l.length === 2) { const c = G[f - 1].c; r = c < l[0] ? -1 : c > h[0] ? 1 : (h[0] < h[1] && l[0] < l[1]) ? -1 : (h[0] > h[1] && l[0] > l[1]) ? 1 : 0; }
    return htfCache[f] = r; };
  const hiSince = (i, c) => { let m = -Infinity; for (let k = i + 1; k <= c; k++) m = Math.max(m, B[k].h); return m; };
  const loSince = (i, c) => { let m = Infinity; for (let k = i + 1; k <= c; k++) m = Math.min(m, B[k].l); return m; };
  function target(dir, e, sl, c, mjH, mjL){ const risk = Math.abs(e - sl); if (!(risk > 0)) return 0; let best = 0;
    if (dir < 0) { for (const i of mjL) { const p = B[i].l; if (p >= e || loSince(i, c) < p) continue; if (!best || p > best) best = p; } }
    else { for (const i of mjH) { const p = B[i].h; if (p <= e || hiSince(i, c) > p) continue; if (!best || p < best) best = p; } }
    if (!best) return e + dir * 2 * risk; if (Math.abs(best - e) / risk < 1.5) return 0; return best; }
  function zones(c){ const Z = [], lo0 = c - 399;
    for (let e = c; e > lo0 + 10; e--) { const atr = A[e]; if (!(atr > 0)) continue;
      for (let len = 1; len <= 3; len++) { const st = e - len + 1; const move = B[e].c - B[st].o; if (Math.abs(move) < 2 * atr) continue; const down = move < 0;
        let ok = true; for (let k = st; k <= e; k++) { const cd = B[k].c < B[k].o; if (cd !== down && Math.abs(B[k].c - B[k].o) > 0.3 * atr) { ok = false; break; } } if (!ok) continue;
        let cnt = 0, hi = -Infinity, lo = Infinity; while (cnt < 5 && st - 1 - cnt > lo0) { const k = st - 1 - cnt; if (B[k].h - B[k].l > atr) break; hi = Math.max(hi, B[k].h); lo = Math.min(lo, B[k].l); cnt++; }
        if (!cnt) break; const h = hi - lo; if (h < 0.15 * atr || h > 2.5 * atr) break;
        if (down && B[e].c >= lo) break; if (!down && B[e].c <= hi) break;
        if (Z.some(z => z.supply === down && !(hi < z.lo || lo > z.hi))) break;
        let status = 0; for (let k = e + 1; k <= c; k++) { if (down) { if (B[k].c > hi) { status = 2; break; } if (B[k].h >= lo) status = 1; } else { if (B[k].c < lo) { status = 2; break; } if (B[k].l <= hi) status = 1; } }
        if (status !== 2 && c - e + 1 > 200) status = 3;
        Z.push({supply: down, t0: B[st - cnt].t, hi, lo, e, status}); break; } }
    return Z; }
  /* suivi : ordre limite (A) annulé si le TP est atteint avant, break-even à 1,5 R */
  function run(sg, c){ const long = sg.dir === 1, e = sg.e, risk = Math.abs(e - sg.sl); let k = c + 1;
    if (sg.limit) { const end = B[c].t + 2 * 86400; while (k < N && B[k].t <= end && !(B[k].l <= e && B[k].h >= e)) { if (long ? B[k].h >= sg.tp : B[k].l <= sg.tp) return {st: 'expired', r: 0, k}; k++; }
      if (k >= N) return {st: 'open', r: 0, k: N}; if (B[k].t > end) return {st: 'expired', r: 0, k}; }
    const end = B[k].t + 10 * 86400; let sl = sg.sl, be = false;
    for (; k < N && B[k].t <= end; k++) { const q = B[k];
      if (long ? q.l <= sl : q.h >= sl) return {st: be ? 'be' : 'sl', r: be ? (long ? sl - e : e - sl) / risk : -1, k};
      if (long ? q.h >= sg.tp : q.l <= sg.tp) return {st: 'tp', r: Math.abs(sg.tp - e) / risk, k};
      if (!be && (long ? q.h - e : e - q.l) >= 1.5 * risk) { be = true; sl = e + (long ? 1 : -1) * 0.05 * A[c]; } }
    if (k >= N) return {st: 'open', r: 0, k: N};
    return {st: 'closed', r: (long ? B[k - 1].c - e : e - B[k - 1].c) / risk, k}; }
  const SV = {SD_A: ['A'], SD_B: ['B'], SD_C: ['C'], SD_tout: ['C', 'B', 'A'], SD_B_site: ['S']};
  for (const v in SV) { trades[v] = []; busy[v] = 0; }
  const done = {}; for (const v in SV) done[v] = new Set();
  const c0 = Math.max(600, idxAt(B, G[320].t));
  for (let c = c0; c < N - 1; c++) {
    const free = Object.keys(SV).filter(v => busy[v] <= c); if (!free.length) continue;
    const T = B[c].t + 900, f = idxAt(G, T); const ht = htf(f); if (!ht) continue;
    const mjH = recent(MJH, 10, c, c - 399), mjL = recent(MJL, 10, c, c - 399);
    let tr = 0; if (mjH.length >= 2 && mjL.length >= 2) { const cl = B[c].c; tr = cl < B[mjL[0]].l ? -1 : cl > B[mjH[0]].h ? 1 : (B[mjH[0]].h < B[mjH[1]].h && B[mjL[0]].l < B[mjL[1]].l) ? -1 : (B[mjH[0]].h >= B[mjH[1]].h && B[mjL[0]].l >= B[mjL[1]].l) ? 1 : 0; }
    const allowed = d => ht === d && (tr === 0 || tr === d);
    const atr = A[c]; let Z = null; const zs = () => Z || (Z = zones(c));
    const cand = {};
    /* A */
    cand.A = () => { for (const z of zs()) { if (z.status !== 0 || z.supply) continue; if (!allowed(1)) return null;
      const e = z.hi, sl = z.lo - 0.5 * atr; if (e >= B[c].c) continue; const tp = target(1, e, sl, c, mjH, mjL); if (!tp) continue;
      return {key: 'A' + z.t0, dir: 1, e, sl, tp, limit: true}; } return null; };
    /* B */
    cand.B = () => { const mnH = recent(MNH, 3, c, c - 399), mnL = recent(MNL, 3, c, c - 399);
      if (mnH.length >= 2 && mnL.length && allowed(-1)) { const mh = mnH[0], pmh = mnH[1];
        if (B[mh].h < B[pmh].h && hiSince(mh, c) <= B[mh].h) { const ml = mnL.find(i => i < mh && i > pmh);
          if (ml != null && B[c].c < B[ml].l && B[c - 1].c >= B[ml].l) { const e = B[c].c, sl = B[mh].h + 0.5 * atr, tp = target(-1, e, sl, c, mjH, mjL); if (tp) return {key: 'B' + B[ml].t, dir: -1, e, sl, tp}; } } }
      if (mnL.length >= 2 && mnH.length && allowed(1)) { const ml = mnL[0], pml = mnL[1];
        if (B[ml].l > B[pml].l && loSince(ml, c) >= B[ml].l) { const mh = mnH.find(i => i < ml && i > pml);
          if (mh != null && B[c].c > B[mh].h && B[c - 1].c <= B[mh].h) { const e = B[c].c, sl = B[ml].l - 0.5 * atr, tp = target(1, e, sl, c, mjH, mjL); if (tp) return {key: 'B' + B[mh].t, dir: 1, e, sl, tp}; } } }
      return null; };
    /* C */
    cand.C = () => { const q = B[c]; for (const z of zs()) { if (z.status >= 2 || z.e > c - 1) continue; const d = z.supply ? -1 : 1; if (!allowed(d)) continue;
      let e, sl; if (d < 0) { if (q.h < z.hi + 0.1 * atr || q.c >= z.hi || q.c >= q.o) continue; e = q.c; sl = q.h + 0.15 * atr; }
      else { if (q.l > z.lo - 0.1 * atr || q.c <= z.lo || q.c <= q.o) continue; e = q.c; sl = q.l - 0.15 * atr; }
      const tp = target(d, e, sl, c, mjH, mjL); if (!tp) continue; return {key: 'C' + z.t0, dir: d, e, sl, tp}; } return null; };
    cand.S = () => { const z = sdzCont(B.slice(c - 599, c + 2), G.slice(Math.max(0, f - 399), f + 1)); return z.dir ? {key: 'S' + B[c].t, dir: z.dir, e: z.e, sl: z.sl, tp: z.tp} : null; };
    const got = {};
    for (const v of free) { for (const k of SV[v]) { if (!(k in got)) got[k] = cand[k](); const sg = got[k]; if (!sg || done[v].has(sg.key)) continue;
      done[v].add(sg.key); const res = run(sg, c); trades[v].push({dir: sg.dir, t: B[c].t, st: res.st, r: Math.round(res.r * 100) / 100, s: k}); busy[v] = res.k + 1; break; } }
  }
}
sdzRun();
const statsOf = list => { const done = list.filter(t => ['tp', 'be', 'sl', 'closed'].includes(t.st)), sum = done.reduce((a, t) => a + t.r, 0), wins = done.filter(t => t.r > 0).length;
  let peak = 0, cum = 0, dd = 0; for (const t of done) { cum += t.r; peak = Math.max(peak, cum); dd = Math.min(dd, cum - peak); }
  return {signals: list.length, filled: done.length, wins, winRate: done.length ? Math.round(wins / done.length * 1000) / 10 : null, sumR: Math.round(sum * 100) / 100, avgR: done.length ? Math.round(sum / done.length * 100) / 100 : null, maxDD: Math.round(dd * 100) / 100,
    tp: done.filter(t => t.st === 'tp').length, sl: done.filter(t => t.st === 'sl').length}; };
const stats = {sym: SYM, from: H.M15[0] && H.M15[0].t, to: H.M15.at(-1) && H.M15.at(-1).t, v: {}};
const mid = H.M15.length ? (H.M15[0].t + H.M15.at(-1).t) / 2 : 0;
for (const v in trades) { stats.v[v] = statsOf(trades[v]); stats.v[v].h1 = statsOf(trades[v].filter(t => t.t < mid)).sumR; stats.v[v].h2 = statsOf(trades[v].filter(t => t.t >= mid)).sumR; }
console.log('STATS', JSON.stringify(stats));
writeFileSync(`bt-${SYM}.json`, JSON.stringify({stats, trades}));
