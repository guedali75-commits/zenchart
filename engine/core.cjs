/* Moteur d'analyse ZenChart (généré depuis le code du site : mêmes règles, mêmes résultats). Ne pas modifier à la main. */
'use strict';
const OTE = [0.618, 0.79], EXT = [1.272, 1.618], SIG_LIFE = 2 * 86400;
const SYMS = {};
const toBars = cands => (cands || []).map(q => ({t: +q.epoch, o: +q.open, h: +q.high, l: +q.low, c: +q.close}));
function smc(B0, k = 3){
  const B = B0.slice(0, -1); /* la dernière bougie est en formation : elle est ignorée */
  const n = B.length; if (n < 30) return null;
  let atr = 0; for (let i = 1; i < n; i++) { const tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - B[i-1].c), Math.abs(B[i].l - B[i-1].c)); atr = i < 15 ? (atr * (i - 1) + tr) / i : (atr * 13 + tr) / 14; }
  const isPH = (j, kk) => { for (let d = 1; d <= kk; d++) if (j - d < 0 || j + d >= n || B[j-d].h >= B[j].h || B[j+d].h > B[j].h) return false; return true; };
  const isPL = (j, kk) => { for (let d = 1; d <= kk; d++) if (j - d < 0 || j + d >= n || B[j-d].l <= B[j].l || B[j+d].l < B[j].l) return false; return true; };
  const ev = []; let trend = 0, strong = null, run = null, conf = null, idm = null, lastBos = 0, ph = null, pl = null;
  const lowest = (a, b2) => { let m = a; for (let q = a; q <= b2; q++) if (B[q].l < B[m].l) m = q; return m; };
  const highest = (a, b2) => { let m = a; for (let q = a; q <= b2; q++) if (B[q].h > B[m].h) m = q; return m; };
  for (let i = k; i < n && !trend; i++) {
    const j = i - k; if (isPH(j, k)) ph = {p: B[j].h, i: j}; if (isPL(j, k)) pl = {p: B[j].l, i: j};
    if (ph && B[i].c > ph.p) { trend = 1; const m = lowest(ph.i, i); strong = {p: B[m].l, i: m}; run = {p: B[i].h, i}; lastBos = i; ev.push({k: 'BOS', d: 1, p: ph.p, i0: ph.i, i}); }
    else if (pl && B[i].c < pl.p) { trend = -1; const m = highest(pl.i, i); strong = {p: B[m].h, i: m}; run = {p: B[i].l, i}; lastBos = i; ev.push({k: 'BOS', d: -1, p: pl.p, i0: pl.i, i}); }
  }
  if (!trend) return null;
  for (let i = lastBos + 1; i < n; i++) {
    const b = B[i];
    if (trend === 1) {
      if (b.c < strong.p) { ev.push({k: 'CHoCH', d: -1, p: strong.p, i0: strong.i, i}); const m = highest(strong.i, i); trend = -1; strong = {p: B[m].h, i: m}; run = {p: b.l, i}; conf = null; idm = null; lastBos = i; continue; }
      if (!conf) {
        if (b.h > run.p) { run = {p: b.h, i}; idm = null; for (let q = i - 1; q > lastBos; q--) if (isPL(q, 1)) { idm = {p: B[q].l, i: q}; break; } }
        if (idm && b.l < idm.p && i > idm.i + 1) { ev.push({k: 'IDM', d: 1, p: idm.p, i0: idm.i, i}); conf = {...run}; }
      } else if (b.c > conf.p) { ev.push({k: 'BOS', d: 1, p: conf.p, i0: conf.i, i}); const m = lowest(conf.i, i); strong = {p: B[m].l, i: m}; run = {p: b.h, i}; conf = null; idm = null; lastBos = i; }
    } else {
      if (b.c > strong.p) { ev.push({k: 'CHoCH', d: 1, p: strong.p, i0: strong.i, i}); const m = lowest(strong.i, i); trend = 1; strong = {p: B[m].l, i: m}; run = {p: b.h, i}; conf = null; idm = null; lastBos = i; continue; }
      if (!conf) {
        if (b.l < run.p) { run = {p: b.l, i}; idm = null; for (let q = i - 1; q > lastBos; q--) if (isPH(q, 1)) { idm = {p: B[q].h, i: q}; break; } }
        if (idm && b.h > idm.p && i > idm.i + 1) { ev.push({k: 'IDM', d: -1, p: idm.p, i0: idm.i, i}); conf = {...run}; }
      } else if (b.c < conf.p) { ev.push({k: 'BOS', d: -1, p: conf.p, i0: conf.i, i}); const m = highest(conf.i, i); strong = {p: B[m].h, i: m}; run = {p: b.l, i}; conf = null; idm = null; lastBos = i; }
    }
  }
  /* zones d'origine des grands mouvements (price action) : la base d'où part un déplacement
     d'au moins 2,5 ATR en 1 à 5 bougies. Zone fine (≤ 0,6 ATR), supprimée dès qu'une bougie clôture au travers. */
  const last = B[n - 1], T = i => B[Math.max(0, Math.min(n - 1, i))].t;
  const raw = [];
  for (let j = 1; j < n - 1; j++) {
    for (const dir of [1, -1]) {
      let m = 0, ok = true;
      for (let q = j; q < Math.min(n, j + 5); q++) { if ((B[q].c - B[q].o) * dir <= 0 && q > j) break; m = q; }
      const move = dir === 1 ? Math.max(...B.slice(j, m + 1).map(x => x.h)) - B[j - 1].l : B[j - 1].h - Math.min(...B.slice(j, m + 1).map(x => x.l));
      const body = Math.abs(B[m].c - B[j].o);
      if ((B[j].c - B[j].o) * dir <= 0 || body < atr * 2.5 || move < atr * 2.5) ok = false;
      if (!ok) continue;
      const base = B[j - 1];
      let lo, hi;
      if (dir === 1) { lo = Math.min(base.l, B[j].l); hi = Math.min(Math.max(base.o, base.c), lo + atr * 0.6); if (hi - lo < atr * 0.15) hi = lo + atr * 0.15; }
      else { hi = Math.max(base.h, B[j].h); lo = Math.max(Math.min(base.o, base.c), hi - atr * 0.6); if (hi - lo < atr * 0.15) lo = hi - atr * 0.15; }
      /* validité : intacte ou testée, jamais traversée en clôture */
      let tests = 0, broken = false, inside = false;
      for (let q = m + 1; q < n; q++) {
        const x = B[q];
        if (dir === 1 ? x.c < lo : x.c > hi) { broken = true; break; }
        const touch = dir === 1 ? x.l <= hi : x.h >= lo;
        if (touch && !inside) tests++; inside = touch;
      }
      if (!broken) raw.push({dir, lo, hi, t: T(j - 1), score: move / atr, tests});
      j = m; break;
    }
  }
  const kept = [];
  for (const z of raw.sort((a, b2) => b2.score - a.score)) if (!kept.some(q => z.lo <= q.hi && z.hi >= q.lo)) kept.push(z);
  const zs = kept.map(z => ({...z, tl: z.t, n: z.tests, dist: z.lo > last.c ? z.lo - last.c : last.c > z.hi ? last.c - z.hi : 0, side: z.lo > last.c ? 'R' : last.c > z.hi ? 'S' : 'IN'}));
  let ob = null; const lb = ev.filter(e => e.k !== 'IDM').pop();
  if (lb) for (let q = lb.i; q >= Math.max(0, lb.i0 - 30); q--) if ((lb.d === 1 && B[q].c < B[q].o) || (lb.d === -1 && B[q].c > B[q].o)) {
    /* order block réduit au corps + la moitié de la mèche côté opposé */
    const top = lb.d === 1 ? Math.max(B[q].o, B[q].c) : B[q].h, bot = lb.d === 1 ? B[q].l : Math.min(B[q].o, B[q].c);
    ob = {hi: top, lo: bot, t: B[q].t, d: lb.d}; break;
  }
  return {atr, trend, last: {t: last.t, c: last.c},
    strong: {p: strong.p, t: T(strong.i)}, weak: {p: run.p, t: T(run.i)},
    idm: idm && !conf ? {p: idm.p, t: T(idm.i)} : null,
    events: ev.slice(-8).map(e => ({k: e.k, d: e.d, p: e.p, t0: T(e.i0), t: T(e.i)})),
    zR: zs.filter(z => z.side === 'R' && z.dir === -1).sort((a, b2) => a.dist - b2.dist).slice(0, 2),
    zS: zs.filter(z => z.side === 'S' && z.dir === 1).sort((a, b2) => a.dist - b2.dist).slice(0, 2),
    zIn: zs.filter(z => z.side === 'IN').slice(0, 1), ob};
}
const fibAt = (r, x) => r.weak.p + (r.strong.p - r.weak.p) * x;
const fmtS = (v, code) => (+v).toFixed((SYMS[code] || {}).dg ?? 2);
function makeSetup(sym, R = AUTO.res){
  const h4 = R.H4, d1 = R.D1, h1 = R.H1, m15 = R.M15, f = v => fmtS(v, sym);
  if (!h4 || !h1 || !m15) return {txt: 'Pas assez de données pour proposer une entrée.', short: 'Données insuffisantes'};
  const bias = h4.trend, price = m15.last.c, align = d1 && d1.trend === bias, atr = h1.atr, side = bias === 1 ? 'acheteur' : 'vendeur';
  const eq = fibAt(h4, 0.5), ote0 = fibAt(h4, OTE[0]), ote1 = fibAt(h4, OTE[1]), oLo = Math.min(ote0, ote1), oHi = Math.max(ote0, ote1);
  if (bias === -1 ? price < eq : price > eq) return {txt: `Biais ${side} en H4, mais le prix est en ${bias === -1 ? 'discount' : 'premium'} (équilibre Fibo 50 % à ${f(eq)}). Pas d'entrée : attendre le retracement vers l'OTE ${f(oLo)} – ${f(oHi)}.`, short: `Attendre l'OTE ${f(oLo)} – ${f(oHi)}`};
  /* zone d'origine H1 (offre pour vendre, demande pour acheter) dans la moitié premium / discount, au plus près de l'OTE */
  const pool = h1.zR.concat(h1.zS, h1.zIn).filter(z => z.dir === bias && (bias === -1 ? z.hi >= eq && z.lo < h4.strong.p : z.lo <= eq && z.hi > h4.strong.p));
  const z = pool.sort((a, b2) => Math.abs((a.lo + a.hi) / 2 - fibAt(h4, 0.705)) - Math.abs((b2.lo + b2.hi) / 2 - fibAt(h4, 0.705)))[0];
  if (!z) return {txt: `Biais ${side} en H4, prix en ${bias === -1 ? 'premium' : 'discount'}, mais aucune zone d'origine H1 intacte pour entrer. Pas d'entrée.`, short: 'Pas de zone H1 pour entrer'};
  /* confirmation : la structure d'exécution (H1, ou M15 avec un BOS / CHoCH récent) doit déjà aller dans le sens du biais */
  const lastM = m15.events.filter(e => e.k !== 'IDM').pop();
  const confH1 = h1.trend === bias, confM15 = m15.trend === bias && lastM && lastM.d === bias;
  if (!confH1 && !confM15) return {txt: `Biais ${side} en H4, zone ${bias === -1 ? "d'offre" : 'de demande'} H1 ${f(z.lo)} – ${f(z.hi)}. En attente de confirmation : un CHoCH ${bias === -1 ? 'baissier' : 'haussier'} en M15 ou H1 avant d'entrer.`, short: `Attendre un CHoCH ${bias === -1 ? 'baissier' : 'haussier'} M15/H1`};
  let e = bias === -1 ? Math.max(price, z.lo) : Math.min(price, z.hi);
  /* stop au-delà du Strong H4 : jamais dans la liquidité */
  const sl = h4.strong.p + (bias === -1 ? 1 : -1) * atr * 0.25, risk = Math.abs(sl - e);
  if (bias === -1 ? e >= sl : e <= sl) return {txt: `Biais ${side} en H4, mais le prix est déjà au niveau du Strong ${bias === -1 ? 'High' : 'Low'}. Pas d'entrée.`, short: 'Prix au Strong : pas d’entrée'};
  const tp = h4.weak.p, rr = Math.abs(tp - e) / risk;
  let tp1 = eq; if (Math.abs(tp1 - e) < risk) tp1 = e + bias * risk; if (bias === -1 ? tp1 <= tp : tp1 >= tp) tp1 = (e + tp) / 2;
  if (rr < 2) return {txt: `Biais ${side} en H4, zone H1 ${f(z.lo)} – ${f(z.hi)}, mais avec le stop au-delà du Strong (${f(sl)}) le R:R n'est que de ${rr.toFixed(1)}. Pas d'entrée.`, short: `R:R ${rr.toFixed(1)} < 2 : pas d'entrée`};
  const ext = fibAt(h4, -(EXT[0] - 1));
  return {dir: bias, e, sl, tp, tp1, ext, rr, sym,
    txt: `${bias === -1 ? 'SELL' : 'BUY'} limit ${f(e)} · Stop ${f(sl)} · TP1 ${f(tp1)} · TP2 ${f(tp)} · R:R ${rr.toFixed(1)}`,
    why: `H4 ${bias === -1 ? 'baissier' : 'haussier'}${align ? ', D1 aligné' : ' (D1 pas aligné : prudence)'} · zone d'origine H1 (mouvement de ${z.score.toFixed(1)} ATR, ${z.tests ? 'testée ' + z.tests + '×' : 'intacte'}) · confirmé en ${confH1 ? 'H1' : 'M15'} · stop au-delà du Strong H4 · TP1 = 50 % de la position puis stop à l'entrée · TP2 = liquidité H4 · fin d'impulsion probable (Fibo 1,272) vers ${f(ext)}.`,
    inval: `Annulé si une bougie H4 clôture ${bias === -1 ? 'au-dessus' : 'en dessous'} de ${f(h4.strong.p)} (Strong ${bias === -1 ? 'High' : 'Low'} H4).`};
}

function evalSig(s, B){
  const long = s.dir === 1, e = s.e, sl = s.sl, tp = s.tp, risk = Math.abs(e - sl) || 1e-12, end = s.t + SIG_LIFE;
  const R1 = s.tp1 ? Math.abs(s.tp1 - e) / risk : 0, R2 = Math.abs(tp - e) / risk, now = Math.floor(Date.now() / 1000);
  const f = B.findIndex(b => b.t > s.t && b.t <= end && b.l <= e && b.h >= e);
  if (f < 0) return {st: now > end ? 'expired' : 'pending', r: 0};
  let slc = sl, hit1 = false, k = f, last = f;
  for (; k < B.length && B[k].t <= end; k++) {
    const q = B[k]; last = k;
    if (long ? q.l <= slc : q.h >= slc) return hit1 ? {st: 'be', r: 0.5 * R1} : {st: 'sl', r: -1};
    if (s.tp1 && !hit1 && (long ? q.h >= s.tp1 : q.l <= s.tp1)) { hit1 = true; slc = e; }
    if (long ? q.h >= tp : q.l <= tp) return {st: 'tp', r: hit1 ? 0.5 * R1 + 0.5 * R2 : R2};
  }
  const cur = (long ? B[last].c - e : e - B[last].c) / risk, r = hit1 ? 0.5 * R1 + 0.5 * cur : cur;
  return {st: now > end ? 'closed' : 'open', r, hit1};
}
module.exports = {smc, makeSetup, evalSig, toBars, SYMS, SIG_LIFE};
