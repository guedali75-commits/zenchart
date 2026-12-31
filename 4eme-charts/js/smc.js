/* 4eme Charts — analyse ICT / SMC : structure de l'unité affichée, lue dans le sens du Daily
   Structure haussière (l'inverse pour une structure baissière) :
   1) le prix fait un sommet ; l'IDM est le dernier petit creux avant ce sommet (une bougie qui passe sous la précédente) ;
   2) le sommet n'est validé que lorsque le repli prend une liquidité (l'IDM, ou un petit creux du repli lui-même)
      et mesure au moins M fois l'ATR ;
   3) BOS : clôture au-dessus du sommet validé. Le plus bas du repli devient le creux protégé ;
   4) CHoCH : clôture sous le creux protégé. La structure devient baissière.
   Une mèche qui dépasse un point sans clôture ne casse rien. Si le prix repart ensuite d'au moins M fois l'ATR,
   le bout de la mèche devient le nouveau point.
   La tendance Daily est celle du panneau Signaux (dernière cassure du ZigZag D1), sur bougies D1 closes.
   Tout est calculé bougie après bougie, sur bougies closes : une cassure tracée ne bouge plus.                        */
(function (FC) {
  'use strict';
  const ATRN = 50;

  // Structure d'une série de bougies : cassures, état final et sens après chaque bougie
  function structure(b, n, M, PD) {
    const H = i => b[i].high, L = i => b[i].low, all = [], dirs = new Int8Array(n);
    const micro = { 1: [], '-1': [] };                       // petits sommets (1) et petits creux (-1)
    let a = n ? H(0) - L(0) : 0, g = 0, ref = n ? b[0] : null, mh = 0, ml = 0; // lecture bougie par bougie
    let T = 0, prot = null, ext = null, fix = null, taken = null; // T : sens ; prot : point protégé ; ext : extrême ; fix : extrême validé
    let fw = null, pw = null;                                // mèches au-delà de fix et de prot, en attente
    const top = (i0, i1) => { let k = i0; for (let j = i0; j <= i1; j++) if (H(j) >= H(k)) k = j; return { i: k, p: H(k) }; };
    const bot = (i0, i1) => { let k = i0; for (let j = i0; j <= i1; j++) if (L(j) <= L(k)) k = j; return { i: k, p: L(k) }; };
    const far = (s, i0, i1) => s === 1 ? top(i0, i1) : bot(i0, i1); // extrême du côté s
    const beyond = (s, x, p) => s === 1 ? x > p : x < p;
    // IDM d'un extrême e : dernier petit repli avant lui, à l'intérieur du mouvement
    const idmOf = e => { const m = micro[-T]; for (let k = m.length - 1; k >= 0 && m[k].i > prot.i; k--) if (m[k].i < e.i) return m[k]; return null; };
    // liquidité prise par le repli qui suit e : l'IDM d'abord ; à défaut, un petit creux du repli lui-même
    const takenAfter = (e, i) => {
      const s = T, hit = (q, j0) => { for (let j = j0; j <= i; j++) if (beyond(-s, s === 1 ? L(j) : H(j), q.p)) return j; return -1; };
      const q = idmOf(e); if (q) { const at = hit(q, e.i + 1); if (at >= 0) return { from: q.i, p: q.p, at, k: 'IDM' }; }
      for (const r of micro[-s]) if (r.i > e.i) { const at = hit(r, r.i + 1); if (at >= 0) return { from: r.i, p: r.p, at, k: 'Liq.' }; }
      return pdIn(s, e.i + 1, i);
    };
    // PDL (s = 1) ou PDH (s = -1) pris pour la première fois de la journée entre deux bougies ; la prise la plus récente compte
    function pdIn(s, j0, j1) {
      if (PD) for (let j = j1; j >= j0; j--) if (s === 1 ? PD.xl[j] : PD.xh[j]) { const f = s === 1 ? PD.li[j] : PD.hi[j]; return { from: f >= 0 ? f : j, p: s === 1 ? PD.l[j] : PD.h[j], at: j, k: s === 1 ? 'PDL' : 'PDH' }; }
      return null;
    }
    for (let i = 0; i < n; i++) {
      const x = b[i];
      if (i) { const pc = b[i - 1].close; a += (Math.max(x.high - x.low, Math.abs(x.high - pc), Math.abs(x.low - pc)) - a) / Math.min(ATRN, i + 1); }
      // petits sommets et creux : la bougie prend le bas (ou le haut) de la précédente ; les bougies intérieures ne comptent pas
      if (i) {
        const hiT = x.high > ref.high, loT = x.low < ref.low;
        if (g >= 0) { if (x.high >= H(mh)) mh = i; if (loT) { micro[1].push({ i: mh, p: H(mh) }); g = -1; ml = i; } }
        else { if (x.low <= L(ml)) ml = i; if (hiT) { micro[-1].push({ i: ml, p: L(ml) }); g = 1; mh = i; } }
        if (hiT || loT) ref = x;
        for (const k of [1, -1]) if (micro[k].length > 400) micro[k].splice(0, 200);
      }
      // départ : premier mouvement de 3 ATR
      if (!T) {
        const t = top(0, i), o = bot(0, i);
        if (t.p - o.p >= 3 * a && i > 5) { T = t.i > o.i ? 1 : -1; prot = T === 1 ? o : t; ext = T === 1 ? t : o; }
        dirs[i] = T; continue;
      }
      const s = T, tip = s === 1 ? x.high : x.low, back = s === 1 ? x.low : x.high;
      if (beyond(-s, x.close, prot.p)) { // CHoCH : clôture au-delà du point protégé
        const e = far(s, prot.i, i);
        all.push({ d: -s, ch: true, i, t: x.time, from: prot.i, p: prot.p, ext: e.p, exti: e.i, liq: liqOf(-s, prot.i, e) });
        T = -s; prot = e; ext = { i, p: back }; fix = null; taken = null; fw = pw = null;
      } else if (fix && beyond(s, x.close, fix.p)) { // BOS : clôture au-delà de l'extrême validé
        const e = far(-s, fix.i, i);
        all.push({ d: s, ch: false, i, t: x.time, from: fix.i, p: fix.p, ext: e.p, exti: e.i, liq: taken });
        prot = e; ext = { i, p: tip }; fix = null; taken = null; fw = pw = null;
      } else {
        // une mèche au-delà d'un point sans clôture : même mouvement si elle est à 3 bougies au plus, sinon il faut un vrai rejet
        if (beyond(-s, back, (pw || prot).p)) { if (i - prot.i <= 3) { prot = { i, p: back }; pw = null; } else pw = { i, p: back }; }
        if (pw && i > pw.i && Math.abs(far(s, pw.i, i).p - pw.p) >= M * a) { prot = pw; pw = null; }
        if (fix) {
          if (beyond(s, tip, (fw || fix).p)) { if (i - fix.i <= 3) { ext = { i, p: tip }; fix = null; taken = null; fw = null; } else fw = { i, p: tip }; }
          if (fw && i > fw.i && Math.abs(fw.p - far(-s, fw.i, i).p) >= M * a) { const q = takenAfter(fw, i); if (q) { fix = ext = fw; taken = pdIn(s, fw.i + 1, i) || q; fw = null; } }
        } else if (beyond(s, tip, ext.p)) ext = { i, p: tip };
        if (!fix && i > ext.i && Math.abs(ext.p - far(-s, ext.i, i).p) >= M * a) { taken = takenAfter(ext, i); if (taken) { fix = ext; taken = pdIn(s, ext.i + 1, i) || taken; } }
        if (fix && i > fix.i) taken = pdIn(s, i, i) || taken;                // le PDL ou le PDH passe avant l'IDM
      }
      dirs[i] = T;
    }
    // liquidité d'un CHoCH : dernier sommet (ou creux) dépassé par l'extrême avant le retournement
    function liqOf(d, i0, e) {
      const pd = pdIn(d, i0 + 1, e.i); if (pd) return pd;
      const m = micro[-d]; let best = null;
      for (let k = m.length - 1; k >= 0 && m[k].i > i0; k--) { const q = m[k]; if (q.i < e.i && beyond(-d, e.p, q.p) && (!best || beyond(-d, q.p, best.p))) best = q; }
      if (!best) return null;
      let at = e.i; for (let j = best.i + 1; j <= e.i; j++) if (beyond(-d, d === 1 ? L(j) : H(j), best.p)) { at = j; break; }
      return { from: best.i, p: best.p, at, k: 'Liq.' };
    }
    const idm = T && !fix ? idmOf(ext) : null;
    return { all, dirs, T, prot, ext, fix, idm, taken: T && !fix ? takenAfter(ext, n - 1) : taken };
  }

  function dailyAt(D) { // sens du Daily connu à l'instant t
    const z = FC.signals.zz(D), close = FC.signals.closeTimes(D, 86400), dir = z.st.map(q => FC.signals.trendDir(z.piv, q));
    let k = -1; return t => { while (k + 1 < D.length && close[k + 1] <= t) k++; return k >= 0 ? dir[k] : 0; };
  }

  function run(b, D, o) {
    const n = o.closed != null ? o.closed : b.length, M = o.m || 3, trend = dailyAt(D), end = o.sec >= 86400 ? 129600 : o.sec; // en Daily, la bougie qui casse compte aussi (vendredi compris)
    const r = structure(b, n, M, o.sec < 86400 ? FC.prevDay(b, D) : null); let j = 0, dir = 0;
    for (const s of r.all) { s.dir = trend(s.t + end); s.real = s.dir === s.d; }
    dir = !n ? 0 : trend(b[n - 1].time + end);
    for (const s of r.all) { let ob = null; const e = s.exti; for (j = e; j >= Math.max(0, e - 6); j--) if (s.d === 1 ? b[j].close < b[j].open : b[j].close > b[j].open) { ob = { i: j, h: b[j].high, l: b[j].low }; break; } s.ob = ob; }
    return { all: r.all, now: { dir, T: r.T, prot: r.prot, fix: r.fix, idm: r.idm, taken: r.taken, ext: r.ext } };
  }

  // ---------- bougies D1 (mises en cache) ----------
  const days = new Map(), busy = new Map(), bad = new Map(), memo = new Map();
  function loadD(sym) {
    if (busy.has(sym)) return;
    busy.set(sym, FC.data.load(sym, '1D').then(r => { days.set(sym, { bars: r.bars, at: Date.now(), live: r.live }); bad.delete(sym); }).catch(() => { bad.set(sym, Date.now()); })
      .then(() => { busy.delete(sym); FC.app && FC.app.views.forEach(v => { if (v.st.sym === sym) v.schedCalc(true); }); }));
  }

  function daily(sym) { // bougies D1 du marché, ou null le temps de les lire
    const D = days.get(sym);
    if (!D || (D.live && Date.now() - D.at > 30 * 60000)) { if (!bad.has(sym) || Date.now() - bad.get(sym) > 60000) loadD(sym); }
    return D ? D.bars : null;
  }

  const mid = (g, x0, x1) => (Math.max(x0, 0) + Math.min(x1, g.w)) / 2; // l'étiquette reste dans la partie visible
  const OPT = (k, l, d, t, extra) => Object.assign({ k, l, d, t }, extra || {});
  FC.IND.smc = {
    id: 'smc', name: 'ICT / SMC : vrai BOS et CHoCH (sens du Daily, après prise de liquidité)', short: 'SMC', cat: 'ICT / SMC', overlay: true, custom: true,
    inputs: [
      OPT('n', 'Nombre de cassures affichées', 10, 'num', { min: 1 }),
      OPT('m', 'Repli minimum pour valider un point (en ATR)', 3, 'num', { min: 0.5, step: 0.5 }),
      OPT('liq', 'Montrer la liquidité prise (IDM, PDH, PDL)', true, 'bool'),
      OPT('next', 'Montrer la prochaine cassure attendue', true, 'bool'),
      OPT('ob', 'Montrer l\'order block de la dernière cassure', true, 'bool'),
      OPT('anti', 'Montrer en gris les cassures contre le Daily (retracement)', true, 'bool')
    ],
    plots: [{ k: 'up', l: 'Haussier', c: '#089981' }, { k: 'dn', l: 'Baissier', c: '#f23645' }, { k: 'liq', l: 'Liquidité', c: '#ff9800' }, { k: 'weak', l: 'Contre le Daily', c: '#787b86' }].map(q => Object.assign(q, { type: 'line', w: 1, nolegend: true })),
    calc(b, p, ctx) {
      if (ctx.tfSec > 86400) return { msg: 'L\'analyse suit le Daily : choisis une unité de 1 jour ou moins.' };
      daily(ctx.sym); const D = days.get(ctx.sym);
      if (!D) return { msg: bad.has(ctx.sym) ? 'il manque les bougies Daily de ce marché' : 'Lecture du Daily…' };
      if (b.length < 30) return { msg: 'pas assez de bougies' };
      const N = b.length, closed = b[N - 1].time + ctx.tfSec <= Date.now() / 1000 ? N : N - 1, m = isFinite(+p.m) ? Math.max(0.5, +p.m) : 3;
      const key = [ctx.sym, ctx.tfSec, m, b[0].time, b[closed - 1].time, b[closed - 1].close, closed, D.at].join('|');
      let r = memo.get(key);
      if (!r) { r = run(b, D.bars, { m, sec: ctx.tfSec, closed }); if (memo.size > 12) memo.delete(memo.keys().next().value); memo.set(key, r); }
      const list = (p.anti ? r.all : r.all.filter(s => s.real)).slice(-p.n), last = r.all.filter(s => s.real).pop();
      const w = r.now, dec = FC.detectDec(b), up = w.dir === 1, name = d => d === 1 ? 'haussier' : 'baissier', f = v => FC.fmtNum(v, dec);
      const next = !w.dir || !w.T ? null : w.T !== w.dir ? { q: w.prot, t: 'CHoCH' } : w.fix ? { q: w.fix, t: 'BOS' } : null;
      let msg = 'structure en formation';
      if (w.dir && w.T) {
        msg = `Daily ${name(w.dir)} · ` + (ctx.tfSec >= 86400 ? (w.T !== w.dir ? `structure majeure encore ${w.T === 1 ? 'haussière' : 'baissière'} · ` : '') : `ici ${name(w.T)}${w.T !== w.dir ? ' (retracement)' : ''} · `);
        msg += next ? `${next.t} si clôture ${up ? 'au-dessus de' : 'sous'} ${f(next.q.p)}` : w.idm && !w.taken ? `attend la prise de l'IDM à ${f(w.idm.p)}` : 'repli encore trop petit';
      }
      let ob = null;
      if (p.ob && last && last.ob && last.d === w.dir && w.T === w.dir) { let ok = true; for (let j = last.i + 1; j < closed; j++) if (last.d === 1 ? b[j].close < last.ob.l : b[j].close > last.ob.h) { ok = false; break; } if (ok) ob = Object.assign({ d: last.d }, last.ob); }
      return { list, now: w, next, ob, closed, msg };
    },
    paint(g, r, p, cols) {
      if (!r.list) return;
      const c = g.ctx, col = d => d === 1 ? cols.up : cols.dn; c.textAlign = 'center';
      const line = (x0, x1, y, color, w, dash) => { c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash || []); c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); c.setLineDash([]); };
      const text = (t, x, y, d, color, bold) => { c.font = `${bold ? '600 ' : ''}11px Inter,sans-serif`; c.fillStyle = color; c.textBaseline = d === 1 ? 'bottom' : 'top'; c.fillText(t, x, y + (d === 1 ? -3 : 4)); };
      const tag = (t, x, y, d, color) => { // étiquette pleine : le CHoCH se distingue du BOS d'un coup d'œil
        c.font = '600 11px Inter,sans-serif'; const w = c.measureText(t).width + 10, h = 16, y0 = d === 1 ? y - h - 3 : y + 3;
        c.fillStyle = color; c.fillRect(x - w / 2, y0, w, h); c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.fillText(t, x, y0 + h / 2 + 0.5);
      };
      if (r.ob) {
        const x0 = g.xi(r.ob.i) - g.bs / 2, y0 = g.y(r.ob.h), y1 = g.y(r.ob.l);
        c.fillStyle = FC.hexA(col(r.ob.d), 0.07); c.fillRect(x0, y0, g.w - x0, Math.max(2, y1 - y0));
        c.font = '11px Inter,sans-serif'; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillStyle = col(r.ob.d); c.fillText('OB', g.w - 6, (y0 + y1) / 2); c.textAlign = 'center';
      }
      for (const s of r.list) {
        const x0 = g.xi(s.from), x1 = g.xi(s.i), y = g.y(s.p), on = x1 >= 0 && x0 <= g.w, nm = s.ch ? 'CHoCH' : 'BOS';
        if (!s.real) { if (on) { line(x0, x1, y, cols.weak, 1, [2, 3]); text(nm, mid(g, x0, x1), y, s.d, cols.weak); } continue; }
        if (on) { line(x0, x1, y, col(s.d), 2); if (s.ch) tag(nm, mid(g, x0, x1), y, s.d, col(s.d)); else text(nm, mid(g, x0, x1), y, s.d, col(s.d), true); }
        if (p.liq && s.liq) this.paintLiq(g, s.liq, s.d, cols, line, text);
      }
      const w = r.now; if (!p.next || !w.dir) return;
      c.textAlign = 'right';
      const lvl = (q, t, d, color) => { const y = g.y(q.p); line(g.xi(q.i), g.w, y, FC.hexA(color, 0.9), 1, [6, 4]); text(t + ' ' + g.fmt(q.p), g.w - 6, y, d, color); };
      if (r.next) lvl(r.next.q, r.next.t + ' attendu', w.dir, col(w.dir));
      else if (w.T === w.dir && w.idm && !w.taken && p.liq) lvl(w.idm, 'IDM à prendre', -w.dir, cols.liq);
      c.textAlign = 'center';
      if (r.next && r.next.t === 'BOS' && w.taken && p.liq) this.paintLiq(g, w.taken, w.dir, cols, line, text);
    },
    paintLiq(g, q, d, cols, line, text) {
      const x0 = g.xi(q.from), x1 = g.xi(q.at); if (x1 < 0 || x0 > g.w) return;
      const y = g.y(q.p), c = g.ctx; line(x0, x1, y, cols.liq, 1, [2, 3]);
      c.strokeStyle = cols.liq; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x1 - 3, y - 3); c.lineTo(x1 + 3, y + 3); c.moveTo(x1 + 3, y - 3); c.lineTo(x1 - 3, y + 3); c.stroke();
      text(q.k, mid(g, x0, x1), y, -d, cols.liq);
    }
  };

  FC.smc = { run, daily };
})(window.FC);
