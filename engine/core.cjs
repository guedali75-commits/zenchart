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
/* RÈGLE BrokenZones H4 (en test) — reprise du robot MT5 BrokenZones_H4_EA v1.60 (mode « pas de retour », filtre ER D1).
   Backtest d'un an sur les données Deriv : +51 R sur 165 trades, 11 marchés sur 16 positifs, positive sur les deux semestres.
   B = bougies H4, D = bougies D1 (la dernière de chaque tableau est en formation), price = dernier prix clôturé M15, now = heure actuelle. */
const BZ_LIFE = 200 * 14400, BZ_ER = 0.30;
function brokenZone(B, D, price, now){
  const n = B.length; if (n < 330 || !D || D.length < 22) return {short: 'Données insuffisantes'};
  /* filtre anti-range : Efficiency Ratio des 20 dernières clôtures D1 */
  const di = D.length - 2; let path = 0; for (let q = di - 19; q <= di; q++) path += Math.abs(D[q].c - D[q - 1].c);
  const er = path ? Math.abs(D[di].c - D[di - 20].c) / path : 0;
  if (er < BZ_ER) return {short: `Marché sans direction (ER D1 ${er.toFixed(2)})`, er};
  const i = n - 1, k = i - 1, j = i - 2, S = 3;
  if (now - B[i].t > 3600) return {short: 'Attendre la prochaine clôture H4', er};
  const isH = q => { for (let m = 1; m <= S; m++) if (!(B[q].h > B[q - m].h && B[q].h >= B[q + m].h)) return false; return true; };
  const isL = q => { for (let m = 1; m <= S; m++) if (!(B[q].l < B[q - m].l && B[q].l <= B[q + m].l)) return false; return true; };
  const ph = [], pl = []; for (let q = Math.max(S, j - 300); q <= j - S - 1; q++) { if (isH(q)) ph.push(q); if (isL(q)) pl.push(q); }
  for (const dir of [-1, 1]) {
    const piv = dir === -1 ? pl : ph, opp = dir === -1 ? ph : pl;
    const oc = opp.filter(q => q + S <= j); if (oc.length < 2) continue;
    const a1 = oc.at(-1), a0 = oc.at(-2);
    if (dir === -1 ? !(B[a1].h < B[a0].h) : !(B[a1].l > B[a0].l)) continue;      /* sommets descendants / creux montants */
    for (const q of piv) {
      const L = dir === -1 ? B[q].l : B[q].h;
      if (dir * (B[j].c - L) <= 0) continue;
      let before = false; for (let b = q + S + 1; b < j; b++) if (dir * (B[b].c - L) > 0) { before = true; break; }
      if (before) continue;
      if (dir === -1 ? B[k].h >= L : B[k].l <= L) return {short: 'Cassure H4 retestée : signal annulé', er};
      if (dir * (price - L) <= 0) return {short: 'Prix revenu sur le niveau cassé', er};
      let tr = 0; for (let m = j - 13; m <= j; m++) tr += Math.max(B[m].h, B[m - 1].c) - Math.min(B[m].l, B[m - 1].c);
      const a = tr / 14, e = price; let sl = L - dir * 0.05 * a; if (dir * (e - sl) < 0.3 * a) sl = e - dir * 0.3 * a;
      const risk = Math.abs(e - sl);
      return {dir, e, sl, tp: e + dir * 3 * risk, tp1: null, rr: 3, L, er, tPiv: B[q].t};
    }
  }
  return {short: 'Pas de cassure H4 dans la tendance', er};
}
function setupBZ(sym, R){
  const f = v => fmtS(v, sym), b = R._b || {}, m = R.M15;
  if (!b.H4 || !m) return {txt: 'Pas assez de données pour proposer une entrée.', short: 'Données insuffisantes'};
  const z = brokenZone(b.H4, b.D1, m.last.c, m.last.t + 900);
  if (!z.dir) return {txt: `Règle BrokenZones H4 : ${z.short}${z.er != null && !/ER D1/.test(z.short) ? ` · ER D1 ${z.er.toFixed(2)}` : ''}.`, short: z.short};
  const dir = z.dir;
  return {dir, e: z.e, sl: z.sl, tp: z.tp, tp1: null, rr: 3, sym, rule: 'BZ', life: BZ_LIFE,
    txt: `${dir === -1 ? 'SELL' : 'BUY'} au marché ${f(z.e)} · Stop ${f(z.sl)} · TP ${f(z.tp)} · R:R 3 · règle en test`,
    why: `Règle BrokenZones H4 (en test) · ${dir === -1 ? 'creux' : 'sommet'} H4 de ${f(z.L)} cassé en clôture dans le sens de la tendance (${dir === -1 ? 'sommets descendants' : 'creux montants'}) · la bougie H4 suivante n'est pas revenue sur le niveau · marché directionnel (ER D1 ${z.er.toFixed(2)}) · stop derrière le niveau cassé · objectif 3 R.`,
    inval: `Annulé si le prix revient ${dir === -1 ? 'au-dessus' : 'en dessous'} de ${f(z.sl)} · durée max ≈ 33 jours.`};
}
/* CONTINUATION M15 (en test, or seulement) — setup B du module zones offre/demande du robot MT5 ORDER BLOC FUSION BOS.
   Backtest d'un an sur l'or : 73 trades, 53 % de gains, +27 R, positif sur les deux semestres.
   Sens imposé par la tendance H4 (swings 5) et tendance M15 (swings majeurs 10) pas opposée. Vente : sommet mineur plus bas
   que le précédent, puis clôture M15 sous le creux mineur entre les deux → entrée au marché, stop 0,5 ATR au-dessus du sommet,
   TP = prochain swing majeur M15 non pris (≥ 1,5 R) sinon 2 R, stop à l'entrée à 1,5 R. Achat : symétrique.
   M = bougies M15, G = bougies H4 (la dernière de chaque tableau est en formation). */
const SDB_LIFE = 10 * 86400;
function sdzCont(M, G){
  const N = M.length, c = N - 2, lo0 = Math.max(0, c - 399); if (N < 450 || !G || G.length < 320) return {short: 'Données insuffisantes'};
  let tr = 0; for (let i = c - 13; i <= c; i++) tr += Math.max(M[i].h, M[i - 1].c) - Math.min(M[i].l, M[i - 1].c);
  const atr = tr / 14;
  const sw = (S, high) => { const out = []; for (let i = c - S; i >= lo0 + S; i--) { let ok = true;
    for (let k = 1; k <= S && ok; k++) { if (high) { if (M[i - k].h >= M[i].h || M[i + k].h > M[i].h) ok = false; } else { if (M[i - k].l <= M[i].l || M[i + k].l < M[i].l) ok = false; } }
    if (ok) out.push(i); } return out; };
  const f = G.length - 1, S5 = 5, h = [], l = [];
  for (let i = f - S5 - 1; i >= Math.max(S5, f - 299) && (h.length < 2 || l.length < 2); i--) { let iH = true, iL = true;
    for (let k = 1; k <= S5; k++) { if (G[i - k].h >= G[i].h || G[i + k].h > G[i].h) iH = false; if (G[i - k].l <= G[i].l || G[i + k].l < G[i].l) iL = false; }
    if (iH && h.length < 2) h.push(G[i].h); if (iL && l.length < 2) l.push(G[i].l); }
  let ht = 0; if (h.length === 2 && l.length === 2) { const cl = G[f - 1].c; ht = cl < l[0] ? -1 : cl > h[0] ? 1 : (h[0] < h[1] && l[0] < l[1]) ? -1 : (h[0] > h[1] && l[0] > l[1]) ? 1 : 0; }
  if (!ht) return {short: 'Tendance H4 neutre'};
  const mjH = sw(10, true), mjL = sw(10, false);
  let mt = 0; if (mjH.length >= 2 && mjL.length >= 2) { const cl = M[c].c; mt = cl < M[mjL[0]].l ? -1 : cl > M[mjH[0]].h ? 1 : (M[mjH[0]].h < M[mjH[1]].h && M[mjL[0]].l < M[mjL[1]].l) ? -1 : (M[mjH[0]].h >= M[mjH[1]].h && M[mjL[0]].l >= M[mjL[1]].l) ? 1 : 0; }
  if (mt && mt !== ht) return {short: 'M15 opposé au H4'};
  const hiS = i => { let m = -Infinity; for (let k = i + 1; k <= c; k++) m = Math.max(m, M[k].h); return m; };
  const loS = i => { let m = Infinity; for (let k = i + 1; k <= c; k++) m = Math.min(m, M[k].l); return m; };
  const target = (d, e, sl) => { const risk = Math.abs(e - sl); let best = 0;
    if (d < 0) { for (const i of mjL) { const p = M[i].l; if (p >= e || loS(i) < p) continue; if (!best || p > best) best = p; } }
    else { for (const i of mjH) { const p = M[i].h; if (p <= e || hiS(i) > p) continue; if (!best || p < best) best = p; } }
    if (!best) return e + d * 2 * risk; return Math.abs(best - e) / risk < 1.5 ? 0 : best; };
  const mnH = sw(3, true), mnL = sw(3, false), d = ht;
  if (d < 0 && mnH.length >= 2 && mnL.length) { const mh = mnH[0], pmh = mnH[1];
    if (M[mh].h < M[pmh].h && hiS(mh) <= M[mh].h) { const ml = mnL.find(i => i < mh && i > pmh);
      if (ml != null && M[c].c < M[ml].l && M[c - 1].c >= M[ml].l) { const e = M[c].c, sl = M[mh].h + 0.5 * atr, tp = target(-1, e, sl);
        if (tp) return {dir: -1, e, sl, tp, lvl: M[ml].l, swing: M[mh].h}; } } }
  if (d > 0 && mnL.length >= 2 && mnH.length) { const ml = mnL[0], pml = mnL[1];
    if (M[ml].l > M[pml].l && loS(ml) >= M[ml].l) { const mh = mnH.find(i => i < ml && i > pml);
      if (mh != null && M[c].c > M[mh].h && M[c - 1].c <= M[mh].h) { const e = M[c].c, sl = M[ml].l - 0.5 * atr, tp = target(1, e, sl);
        if (tp) return {dir: 1, e, sl, tp, lvl: M[mh].h, swing: M[ml].l}; } } }
  return {short: `Attendre une continuation ${d < 0 ? 'baissière' : 'haussière'} M15`};
}
function setupSDB(sym, R){
  const f = v => fmtS(v, sym), b = R._b || {};
  if (!b.M15 || !b.H4) return {txt: 'Pas assez de données pour proposer une entrée.', short: 'Données insuffisantes'};
  const z = sdzCont(b.M15, b.H4); if (!z.dir) return {txt: `Continuation M15 : ${z.short}.`, short: z.short};
  const d = z.dir, risk = Math.abs(z.e - z.sl), rr = Math.abs(z.tp - z.e) / risk;
  return {dir: d, e: z.e, sl: z.sl, tp: z.tp, tp1: null, be: 1.5, rr, sym, rule: 'SDB', life: SDB_LIFE,
    txt: `${d === -1 ? 'SELL' : 'BUY'} au marché ${f(z.e)} · Stop ${f(z.sl)} · TP ${f(z.tp)} · R:R ${rr.toFixed(1)} · règle en test`,
    why: `Continuation M15 (en test, robot FUSION BOS) · H4 ${d === -1 ? 'baissier' : 'haussier'} · ${d === -1 ? 'sommet plus bas' : 'creux plus haut'} (${f(z.swing)}) puis clôture ${d === -1 ? 'sous le creux' : 'au-dessus du sommet'} mineur ${f(z.lvl)} · stop 0,5 ATR derrière le swing · TP au prochain swing majeur M15 · stop remonté à l'entrée à 1,5 R.`,
    inval: `Annulé si le prix revient ${d === -1 ? 'au-dessus' : 'en dessous'} de ${f(z.sl)} · durée max 10 jours.`};
}
const ruleOf = sym => /^CRASH/.test(sym) ? 'C' : /^BOOM/.test(sym) ? 'SDB' : 'BZ';
const EXTRA = {frxXAUUSD: [setupSDB], stpRNG: [setupSDB]};   /* continuation M15 en plus de BrokenZones */   /* règles supplémentaires par marché */
/* RÈGLE C (en test) — validée par le backtest d'un an sur 16 marchés (+15 R, 54 % de gains, positive sur les deux semestres) :
   biais H4 + prix du bon côté de l'équilibre Fibo 50 % + CHoCH M15 récent (≤ 1 h) dans le sens du H4 → entrée au marché,
   stop au-delà du Strong M15, TP1 = 1 R (moitié de la position, puis stop à l'entrée), TP2 = 3 R. Boom : achats seulement, Crash : ventes seulement. */
function makeSetup(sym, R = AUTO.res){
  if (ruleOf(sym) === 'SDB') return setupSDB(sym, R);
  if (ruleOf(sym) === 'BZ') { const st = setupBZ(sym, R); if (st.dir) return st;
    for (const g of EXTRA[sym] || []) { const x = g(sym, R); if (x.dir) return x; }
    return st; }
  const h4 = R.H4, d1 = R.D1, m = R.M15, f = v => fmtS(v, sym);
  if (!h4 || !m) return {txt: 'Pas assez de données pour proposer une entrée.', short: 'Données insuffisantes'};
  const bias = h4.trend, price = m.last.c, eq = fibAt(h4, 0.5), side = bias === 1 ? 'acheteur' : 'vendeur', word = bias === -1 ? 'baissier' : 'haussier';
  const ote0 = fibAt(h4, OTE[0]), ote1 = fibAt(h4, OTE[1]), oLo = Math.min(ote0, ote1), oHi = Math.max(ote0, ote1);
  if ((/^BOOM/.test(sym) && bias !== 1) || (/^CRASH/.test(sym) && bias !== -1)) return {txt: `H4 ${word} : sur ${/^BOOM/.test(sym) ? 'Boom on ne prend que des achats' : 'Crash on ne prend que des ventes'} (les spikes vont contre). Pas d'entrée.`, short: `H4 ${word} : contre les spikes, pas d'entrée`};
  if (bias === -1 ? price < eq : price > eq) return {txt: `Biais ${side} en H4, mais le prix est en ${bias === -1 ? 'discount' : 'premium'} (équilibre Fibo 50 % à ${f(eq)}). Attendre le retour vers l'OTE ${f(oLo)} – ${f(oHi)}.`, short: `Attendre l'OTE ${f(oLo)} – ${f(oHi)}`};
  const ev = m.events.filter(e => e.k === 'CHoCH').pop();
  if (!ev || ev.d !== bias || m.trend !== bias || m.last.t - ev.t > 4 * 900) return {txt: `Biais ${side} en H4, prix en ${bias === -1 ? 'premium' : 'discount'}. En attente d'un CHoCH ${word} en M15 pour entrer.`, short: `Attendre un CHoCH ${word} M15`};
  const sl = m.strong.p + (bias === -1 ? 1 : -1) * m.atr * 0.25, risk = Math.abs(price - sl);
  if (risk <= 0 || (bias === -1 ? sl <= price : sl >= price)) return {txt: 'Le prix a déjà dépassé le Strong M15. Pas d\'entrée.', short: 'Prix au-delà du Strong : pas d’entrée'};
  if (risk > h4.atr * 1.5) return {txt: `CHoCH ${word} en M15, mais le stop serait trop large (${(risk / h4.atr).toFixed(1)} ATR H4). Pas d'entrée.`, short: 'Stop trop large : pas d’entrée'};
  const e = price, tp1 = e + bias * risk, tp = e + bias * 3 * risk, rr = 3, ext = fibAt(h4, -(EXT[0] - 1)), align = d1 && d1.trend === bias;
  return {dir: bias, e, sl, tp, tp1, ext, rr, sym, rule: 'C',
    txt: `${bias === -1 ? 'SELL' : 'BUY'} au marché ${f(e)} · Stop ${f(sl)} · TP1 ${f(tp1)} · TP2 ${f(tp)} · R:R 3 · règle en test`,
    why: `Règle C (en test) · H4 ${word}${align ? ', D1 aligné' : ''} · prix en ${bias === -1 ? 'premium' : 'discount'} · CHoCH ${word} M15 confirmé à la clôture · stop au-delà du Strong M15 · TP1 = 1 R (50 % puis stop à l'entrée) · TP2 = 3 R.`,
    inval: `Annulé si une bougie M15 clôture ${bias === -1 ? 'au-dessus' : 'en dessous'} de ${f(m.strong.p)} (Strong ${bias === -1 ? 'High' : 'Low'} M15).`};
}

function evalSig(s, B){
  const long = s.dir === 1, e = s.e, sl = s.sl, tp = s.tp, risk = Math.abs(e - sl) || 1e-12, end = s.t + (s.life || SIG_LIFE);
  const R1 = s.tp1 ? Math.abs(s.tp1 - e) / risk : 0, R2 = Math.abs(tp - e) / risk, now = Math.floor(Date.now() / 1000);
  const f = B.findIndex(b => b.t > s.t && b.t <= end && b.l <= e && b.h >= e);
  if (f < 0) return {st: now > end ? 'expired' : 'pending', r: 0};
  let slc = sl, hit1 = false, beOn = false, k = f, last = f;
  for (; k < B.length && B[k].t <= end; k++) {
    const q = B[k]; last = k;
    if (long ? q.l <= slc : q.h >= slc) return hit1 ? {st: 'be', r: 0.5 * R1} : beOn ? {st: 'be', r: 0} : {st: 'sl', r: -1};
    if (s.tp1 && !hit1 && (long ? q.h >= s.tp1 : q.l <= s.tp1)) { hit1 = true; slc = e; }
    if (long ? q.h >= tp : q.l <= tp) return {st: 'tp', r: hit1 ? 0.5 * R1 + 0.5 * R2 : R2};
    if (s.be && !beOn && (long ? q.h - e : e - q.l) >= s.be * risk) { beOn = true; slc = e; }
  }
  const cur = (long ? B[last].c - e : e - B[last].c) / risk, r = hit1 ? 0.5 * R1 + 0.5 * cur : cur;
  return {st: now > end ? 'closed' : 'open', r, hit1};
}
module.exports = {smc, makeSetup, evalSig, toBars, SYMS, SIG_LIFE, brokenZone, BZ_LIFE, sdzCont};
