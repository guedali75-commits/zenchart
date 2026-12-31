/* 4eme Charts — analyse ICT / SMC : le vrai BOS et le CHoCH dans le sens du Daily
   1) Tendance Daily : sens de la dernière cassure de structure D1 (même calcul que les signaux), sur bougies D1 closes
   2) Structure de l'unité affichée : sommets et creux ZigZag ATR ; un point ne compte qu'une fois confirmé
   3) Prise de liquidité APRÈS le point à casser : le prix passe un creux (ou un sommet) visible, égal ou celui de la veille,
      puis revient clôturer du bon côté (en option : en quelques bougies au plus)
   4) Vrai BOS : clôture au-delà du dernier point haut (Daily haussier) ou du dernier point bas (Daily baissier)
   5) CHoCH : même cassure, mais la précédente allait dans l'autre sens (la tendance de l'unité change).
      Un CHoCH contre le Daily est seulement signalé en gris : un retracement commence.
   Tout est calculé bougie après bougie, sur bougies closes : un BOS tracé ne bouge plus.                                       */
(function (FC) {
  'use strict';
  const ATRN = 14;

  function dailyAt(D) { // sens du Daily connu à l'instant t
    const z = FC.signals.zz(D), close = FC.signals.closeTimes(D, 86400), dir = z.st.map(s => FC.signals.trendDir(z.piv, s));
    let k = -1; return t => { while (k + 1 < D.length && close[k + 1] <= t) k++; return k >= 0 ? dir[k] : 0; };
  }

  function run(b, D, o) {
    const n = o.closed != null ? o.closed : b.length, K = o.k || 3, F = o.f || 2, back0 = o.reclaim > 0 ? o.reclaim : Infinity, kind = o.kind || 'fx', sec = o.sec, all = [];
    const trend = dailyAt(D);
    let a = n ? b[0].high - b[0].low : 0;
    // ZigZag de structure
    let d = 0, hi = n ? b[0].high : 0, lo = n ? b[0].low : 0, hx = 0, lx = 0, ext = 0, ei = 0;
    const last = { 1: null, '-1': null };            // dernier sommet (1) et dernier creux (-1) confirmés
    const pools = { 1: [], '-1': [] };               // liquidité encore en place : sommets (1), creux (-1)
    const taken = { 1: [], '-1': [] };               // prises validées : sous les creux => sert un BOS haussier (1)
    const sweepOf = (s, P) => { let w = null; for (const e of taken[s]) if (e.i > P.i && (!w || (s === 1 ? e.q.p < w.q.p : e.q.p > w.q.p))) w = e; return w && { from: w.q.i, p: w.q.p, src: w.q.src, eq: w.q.eq != null, at: w.i }; };
    const pend = { 1: [], '-1': [] };
    let prevDir = 0; // sens de la dernière cassure, vraie ou fausse
    let day = null, dH = -Infinity, dL = Infinity, dHi = 0, dLi = 0, dir = 0;
    const setPivot = (typ, i, p) => { last[typ] = { i, p, broken: false }; };
    const addPool = (typ, i, p, src) => {
      const same = pools[typ].find(q => Math.abs(q.p - p) <= 0.1 * a);
      if (same && src === 'sw') { same.eq = same.src === 'sw' ? i : same.eq; same.p = typ === 1 ? Math.max(same.p, p) : Math.min(same.p, p); return; }
      if (same) { same.src = src; return; }
      pools[typ].push({ i, p, src }); if (pools[typ].length > 40) pools[typ].shift();
    };
    for (let i = 0; i < n; i++) {
      const x = b[i];
      if (i) { const pc = b[i - 1].close; a += (Math.max(x.high - x.low, Math.abs(x.high - pc), Math.abs(x.low - pc)) - a) / ATRN; }
      // haut et bas de la veille
      if (sec < 86400) {
        const dk = FC.dayKey(x.time, kind);
        if (dk !== day) { if (day !== null) { addPool(1, dHi, dH, 'pd'); addPool(-1, dLi, dL, 'pd'); } day = dk; dH = -Infinity; dL = Infinity; }
        if (x.high > dH) { dH = x.high; dHi = i; } if (x.low < dL) { dL = x.low; dLi = i; }
      }
      dir = trend(x.time + sec);
      for (const s of [1, -1]) { // s = sens du BOS servi ; la liquidité prise est du côté opposé (-s)
        const t = -s, beyond = q => s === 1 ? x.low < q.p : x.high > q.p, back = q => s === 1 ? x.close > q.p : x.close < q.p;
        for (let j = pools[t].length - 1; j >= 0; j--) { const q = pools[t][j]; if (q.i < i && beyond(q)) { pools[t].splice(j, 1); pend[s].push({ q, i }); } }
        pend[s] = pend[s].filter(e => { if (back(e.q)) { taken[s].push(e); return false; } return i - e.i < back0 - 1; });
        if (taken[s].length > 60) taken[s].splice(0, 20);
      }
      // cassures, sur clôture
      for (const s of [1, -1]) {
        const P = last[s]; if (!P || P.broken) continue;
        if (s === 1 ? x.close > P.p : x.close < P.p) {
          P.broken = true;
          const sw = sweepOf(s, P);
          let e = P.i + 1 <= i ? P.i + 1 : i; for (let j = e; j <= i; j++) if (s === 1 ? b[j].low < b[e].low : b[j].high > b[e].high) e = j;
          let ob = null; for (let j = e; j >= Math.max(P.i, e - 6); j--) if (s === 1 ? b[j].close < b[j].open : b[j].close > b[j].open) { ob = { i: j, h: b[j].high, l: b[j].low }; break; }
          all.push({ d: s, i, t: x.time, from: P.i, p: P.p, sweep: sw, ext: s === 1 ? b[e].low : b[e].high, exti: e, dir, ob, real: !!sw && dir === s, ch: prevDir === -s });
          prevDir = s;
        }
      }
      // ZigZag : mise à jour après les cassures (un point sert seulement une fois confirmé)
      const th = K * a;
      if (d === 0) {
        if (x.high > hi) { hi = x.high; hx = i; } if (x.low < lo) { lo = x.low; lx = i; }
        if (hi - lo >= th) { if (hx > lx) { setPivot(-1, lx, lo); d = 1; ext = hi; ei = hx; } else { setPivot(1, hx, hi); d = -1; ext = lo; ei = lx; } }
      } else if (d === 1) { if (x.high > ext) { ext = x.high; ei = i; } else if (ext - x.low >= th) { setPivot(1, ei, ext); d = -1; ext = x.low; ei = i; } }
      else { if (x.low < ext) { ext = x.low; ei = i; } else if (x.high - ext >= th) { setPivot(-1, ei, ext); d = 1; ext = x.high; ei = i; } }
      // creux et sommets visibles (F bougies de chaque côté) : là où se trouvent les stops
      const c = i - F;
      if (c >= F) {
        let H = true, L = true; for (let j = 1; j <= F; j++) { if (b[c - j].high >= b[c].high || b[c + j].high > b[c].high) H = false; if (b[c - j].low <= b[c].low || b[c + j].low < b[c].low) L = false; }
        if (H) addPool(1, c, b[c].high, 'sw'); if (L) addPool(-1, c, b[c].low, 'sw');
      }
    }
    // situation actuelle
    const now = { dir, price: n ? b[n - 1].close : null, level: null, swept: null, liq: null, ch: dir !== 0 && prevDir === -dir };
    if (dir) {
      const P = last[dir]; if (P && !P.broken) { now.level = P; now.swept = sweepOf(dir, P); }
      const Q = pools[-dir].filter(q => dir === 1 ? q.p < now.price : q.p > now.price).sort((u, v) => dir === 1 ? v.p - u.p : u.p - v.p); now.liq = Q[0] || null;
    }
    return { all, now };
  }

  // ---------- bougies D1 (mises en cache) ----------
  const days = new Map(), busy = new Map(), bad = new Map(), memo = new Map();
  function loadD(sym) {
    if (busy.has(sym)) return;
    busy.set(sym, FC.data.load(sym, '1D').then(r => { days.set(sym, { bars: r.bars, at: Date.now(), live: r.live }); bad.delete(sym); }).catch(() => { bad.set(sym, Date.now()); })
      .then(() => { busy.delete(sym); FC.app && FC.app.views.forEach(v => { if (v.st.sym === sym) v.schedCalc(true); }); }));
  }

  const mid = (g, x0, x1) => (Math.max(x0, 0) + Math.min(x1, g.w)) / 2; // l'étiquette reste dans la partie visible
  const OPT = (k, l, d, t, extra) => Object.assign({ k, l, d, t }, extra || {});
  FC.IND.smc = {
    id: 'smc', name: 'ICT / SMC : vrai BOS et CHoCH (sens du Daily, après prise de liquidité)', short: 'SMC', cat: 'ICT / SMC', overlay: true, custom: true,
    inputs: [
      OPT('n', 'Nombre de BOS et CHoCH affichés', 8, 'num', { min: 1 }),
      OPT('k', 'Taille de la structure (en ATR)', 3, 'num', { min: 1, step: 0.5 }),
      OPT('f', 'Force d\'un creux ou sommet (bougies de chaque côté)', 2, 'num', { min: 1 }),
      OPT('rc', 'Retour exigé après la prise de liquidité (bougies, 0 = libre)', 0, 'num', { min: 0 }),
      OPT('liq', 'Montrer la liquidité prise', true, 'bool'),
      OPT('next', 'Montrer le prochain BOS ou CHoCH attendu', true, 'bool'),
      OPT('ob', 'Montrer l\'order block de la dernière cassure', true, 'bool'),
      OPT('anti', 'Prévenir des CHoCH contre le Daily (début de retracement)', true, 'bool'),
      OPT('weak', 'Montrer aussi les fausses cassures (sans prise de liquidité)', false, 'bool')
    ],
    plots: [{ k: 'up', l: 'Haussier', c: '#089981' }, { k: 'dn', l: 'Baissier', c: '#f23645' }, { k: 'liq', l: 'Liquidité', c: '#ff9800' }, { k: 'weak', l: 'Faux et contre le Daily', c: '#787b86' }].map(q => Object.assign(q, { type: 'line', w: 1, nolegend: true })),
    calc(b, p, ctx) {
      if (ctx.tfSec > 86400) return { msg: 'L\'analyse suit le Daily : choisis une unité de 1 jour ou moins.' };
      const D = days.get(ctx.sym);
      if (!D || (D.live && Date.now() - D.at > 30 * 60000)) { if (!bad.has(ctx.sym) || Date.now() - bad.get(ctx.sym) > 60000) loadD(ctx.sym); }
      if (!D) return { msg: bad.has(ctx.sym) ? 'il manque les bougies Daily de ce marché' : 'Lecture du Daily…' };
      if (b.length < 30) return { msg: 'pas assez de bougies' };
      const N = b.length, closed = b[N - 1].time + ctx.tfSec <= Date.now() / 1000 ? N : N - 1, f = Math.max(1, Math.round(p.f)), k = Math.max(0.5, +p.k || 3), reclaim = Math.max(0, Math.round(+p.rc || 0));
      const key = [ctx.sym, ctx.tfSec, k, f, reclaim, b[0].time, b[closed - 1].time, b[closed - 1].close, closed, D.at].join('|');
      let r = memo.get(key);
      if (!r) { r = run(b, D.bars, { k, f, reclaim, kind: ctx.kind, sec: ctx.tfSec, closed }); if (memo.size > 12) memo.delete(memo.keys().next().value); memo.set(key, r); }
      const real = r.all.filter(s => s.real).slice(-p.n), since = real.length ? real[0].i : 0;
      const weak = p.weak ? r.all.filter(s => s.d === s.dir && !s.real && s.i >= since).slice(-p.n) : [];
      const anti = p.anti ? r.all.filter(s => s.ch && s.dir && s.d !== s.dir && s.i >= since).slice(-p.n) : [];
      const w = r.now, dec = FC.detectDec(b), up = w.dir === 1; let msg;
      if (!w.dir) msg = 'Daily sans tendance claire : pas de BOS à suivre';
      else {
        msg = `Daily ${up ? 'haussier' : 'baissier'} · `;
        if (!w.level) msg += `dernier point ${up ? 'haut' : 'bas'} déjà cassé, le prochain se forme`;
        else if (w.swept) msg += `liquidité prise, ${w.ch ? 'CHoCH' : 'vrai BOS'} si clôture ${up ? 'au-dessus de' : 'sous'} ${FC.fmtNum(w.level.p, dec)}`;
        else msg += 'liquidité pas encore prise';
      }
      let ob = null; const L = real[real.length - 1];
      if (p.ob && L && L.ob && L.d === w.dir) { let ok = true; for (let j = L.i + 1; j < closed; j++) if (L.d === 1 ? b[j].close < L.ob.l : b[j].close > L.ob.h) { ok = false; break; } if (ok) ob = Object.assign({ d: L.d }, L.ob); }
      return { real, weak, anti, now: w, ob, closed, msg };
    },
    paint(g, r, p, cols) {
      if (!r.real) return;
      const c = g.ctx, col = d => d === 1 ? cols.up : cols.dn; c.textAlign = 'center';
      const line = (x0, x1, y, color, w, dash) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash || []); c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); c.setLineDash([]); };
      const text = (t, x, y, d, color, bold) => { c.font = `${bold ? '600 ' : ''}11px Inter,sans-serif`; c.fillStyle = color; c.textBaseline = d === 1 ? 'bottom' : 'top'; c.fillText(t, x, y + (d === 1 ? -3 : 4)); };
      const tag = (t, x, y, d, color) => { // étiquette pleine : le CHoCH se distingue du BOS d'un coup d'œil
        c.font = '600 11px Inter,sans-serif'; const w = c.measureText(t).width + 10, h = 16, y0 = d === 1 ? y - h - 3 : y + 3;
        c.fillStyle = color; c.fillRect(x - w / 2, y0, w, h); c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(t, x, y0 + h / 2 + 0.5);
      };
      if (r.ob) {
        const x0 = g.xi(r.ob.i) - g.bs / 2, y0 = g.y(r.ob.h), y1 = g.y(r.ob.l);
        c.fillStyle = FC.hexA(col(r.ob.d), 0.13); c.fillRect(x0, y0, g.w - x0, Math.max(2, y1 - y0));
        c.font = '11px Inter,sans-serif'; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillStyle = col(r.ob.d); c.fillText('OB', g.w - 6, (y0 + y1) / 2); c.textAlign = 'center';
      }
      for (const s of r.weak) { const x0 = g.xi(s.from), x1 = g.xi(s.i); if (x1 < 0 || x0 > g.w) continue; const y = g.y(s.p); line(x0, x1, y, cols.weak, 1, [2, 3]); text('faux', mid(g, x0, x1), y, s.d, cols.weak); }
      for (const s of r.anti) { const x0 = g.xi(s.from), x1 = g.xi(s.i); if (x1 < 0 || x0 > g.w) continue; const y = g.y(s.p); line(x0, x1, y, cols.weak, 1, [2, 3]); text('CHoCH contre', mid(g, x0, x1), y, s.d, cols.weak); }
      for (const s of r.real) {
        const x0 = g.xi(s.from), x1 = g.xi(s.i); if (x1 >= 0 && x0 <= g.w) { const y = g.y(s.p); line(x0, x1, y, col(s.d), 2); if (s.ch) tag('CHoCH', mid(g, x0, x1), y, s.d, col(s.d)); else text('BOS', mid(g, x0, x1), y, s.d, col(s.d), true); }
        if (p.liq && s.sweep) this.paintLiq(g, s.sweep, s.d, cols, line, text);
      }
      const w = r.now; if (!p.next || !w.dir) return;
      if (w.swept && p.liq) this.paintLiq(g, w.swept, w.dir, cols, line, text);
      c.textAlign = 'right';
      if (w.level) { const y = g.y(w.level.p); line(g.xi(w.level.i), g.w, y, FC.hexA(col(w.dir), 0.9), 1, [6, 4]); text(`${w.ch ? 'CHoCH' : 'BOS'} attendu ` + g.fmt(w.level.p), g.w - 6, y, w.dir, col(w.dir)); }
      if (w.liq && !w.swept && p.liq) { const y = g.y(w.liq.p); line(g.xi(w.liq.i), g.w, y, FC.hexA(cols.liq, 0.9), 1, [2, 3]); text('Liquidité à prendre ' + g.fmt(w.liq.p), g.w - 6, y, -w.dir, cols.liq); }
    },
    paintLiq(g, q, d, cols, line, text) {
      const x0 = g.xi(q.from), x1 = g.xi(q.at); if (x1 < 0 || x0 > g.w) return;
      const y = g.y(q.p), c = g.ctx; line(x0, x1, y, cols.liq, 1, [2, 3]);
      c.strokeStyle = cols.liq; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x1 - 3, y - 3); c.lineTo(x1 + 3, y + 3); c.moveTo(x1 + 3, y - 3); c.lineTo(x1 - 3, y + 3); c.stroke();
      text(q.src === 'pd' ? (d === 1 ? 'Liq. PDL' : 'Liq. PDH') : q.eq ? (d === 1 ? 'Liq. EQL' : 'Liq. EQH') : 'Liq.', mid(g, x0, x1), y, -d, cols.liq);
    }
  };

  FC.smc = { run };
})(window.FC);
