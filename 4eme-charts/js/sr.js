/* 4eme Charts — supports et résistances majeurs
   Seuls les grands points hauts et bas comptent : un point est majeur si le prix est venu de loin et est reparti loin
   (au moins K fois l'ATR de chaque côté). Les petits points de la structure interne sont ignorés.
   1) un sommet majeur donne une résistance, un creux majeur un support ; la zone va de la mèche au corps de la bougie du point
   2) deux points majeurs au même endroit font une seule zone, plus forte
   3) une zone reste valable tant qu'elle n'est pas cassée ; cassée en clôture, elle change de rôle (résistance → support)
   4) une zone traversée 3 fois sans nouveau point majeur n'est plus respectée : elle est retirée
   Tout est calculé bougie par bougie sur des bougies closes : une zone affichée ne bouge plus.  */
(function (FC) {
  'use strict';
  const BRK = 0.5, MERGE = 0.3, MINW = 0.2, MAXW = 0.6, MAXU = 0.7, WORN = 3;

  function run(b, o) {
    o = o || {};
    const K = o.k || 8, n = o.closed != null ? o.closed : b.length, atr = FC.indMath.atr(b, 50), zones = [], pts = [];
    let dir = 0, hi = 0, lo = 0, e = 0, live = [];
    const add = (i, typ, at) => { // point majeur i, confirmé à la bougie « at »
      const x = b[i], a = atr[i] || atr[at], up = typ === 1; pts.push({ i, typ, at, p: up ? x.high : x.low });
      const body = up ? Math.max(x.open, x.close) : Math.min(x.open, x.close), w = Math.min(MAXW * a, Math.max(MINW * a, Math.abs((up ? x.high : x.low) - body)));
      const z = up ? { h: x.high, l: x.high - w } : { l: x.low, h: x.low + w };
      const q = live.find(s => z.l <= s.h + MERGE * a && z.h >= s.l - MERGE * a);
      if (q) { // même endroit : une seule zone, qui grandit un peu si besoin
        const h = Math.max(q.h, z.h), l = Math.min(q.l, z.l); if (h - l <= MAXU * a) { q.h = h; q.l = l; }
        q.pts.push({ i, typ, p: up ? x.high : x.low }); q.cross = 0; q.role = b[at].close > (q.h + q.l) / 2 ? 1 : -1; q.away = true; return;
      }
      const s = { i, at, typ, h: z.h, l: z.l, role: -typ, pts: [{ i, typ, p: up ? x.high : x.low }], cross: 0, flips: 0, touch: 0, away: true, flipAt: -1, end: -1 };
      zones.push(s); live.push(s);
    };
    // vrai extrême opposé depuis le point qui vient d'être confirmé (l'ATR varie : ce n'est pas toujours la bougie de confirmation)
    const ext = (from, to, d) => { let k = to; for (let j = to; j > from; j--) if (d === 1 ? b[j].high > b[k].high : b[j].low < b[k].low) k = j; return k; };
    for (let i = 0; i < n; i++) {
      const x = b[i], a = atr[i]; if (!(a > 0)) { if (x.high > b[hi].high) hi = i; if (x.low < b[lo].low) lo = i; continue; }
      const th = K * a;
      // vie des zones déjà connues
      let dead = false;
      for (const s of live) {
        if (s.role === 1 ? x.close < s.l - BRK * a : x.close > s.h + BRK * a) { // cassée en clôture
          s.role = -s.role; s.cross++; s.flips++; s.flipAt = i; s.away = false; if (s.cross >= WORN) { s.end = i; dead = true; }
        } else if (s.role === 1 ? x.low <= s.h : x.high >= s.l) { if (s.away) { s.touch++; s.last = i; s.away = false; if (o.onTouch) o.onTouch(s, i, a); } }
        else if (s.role === 1 ? x.low > s.h + 1.5 * a : x.high < s.l - 1.5 * a) s.away = true;
      }
      if (dead) live = live.filter(s => s.end < 0);
      // grands points : retour d'au moins K ATR depuis l'extrême
      if (!dir) {
        if (x.high > b[hi].high) hi = i; if (x.low < b[lo].low) lo = i;
        if (b[hi].high - b[lo].low >= th) { dir = hi > lo ? 1 : -1; e = hi > lo ? hi : lo; add(hi > lo ? lo : hi, -dir, i); }
      } else if (dir === 1) {
        if (x.high > b[e].high) e = i; else if (b[e].high - x.low >= th) { add(e, 1, i); dir = -1; e = ext(e, i, -1); }
      } else if (x.low < b[e].low) e = i; else if (x.high - b[e].low >= th) { add(e, -1, i); dir = 1; e = ext(e, i, 1); }
    }
    // dernier extrême, tant que le prix n'est pas reparti assez loin pour en faire un point majeur
    let form = null; if (dir && n - 1 - e >= 5) { const p = dir === 1 ? b[e].high : b[e].low, back = dir === 1 ? p - b[n - 1].close : b[n - 1].close - p; if (back >= 0.25 * K * atr[n - 1]) form = { i: e, typ: dir, p }; }
    return { zones, live, pts, form, atr: n ? atr[n - 1] : 0 };
  }

  // ---------- bougies d'une unité plus grande (mises en cache) ----------
  const SEC = { 240: 14400, '1D': 86400 }, NAME = { 240: '4H', '1D': '1J' };
  const big = new Map(), busy = new Set(), bad = new Map(), memo = new Map();
  function bars(sym, tf) {
    const k = sym + '|' + tf, q = big.get(k);
    if ((!q || (q.live && Date.now() - q.at > 15 * 60000)) && !busy.has(k) && Date.now() - (bad.get(k) || 0) > 60000) {
      busy.add(k);
      FC.data.load(sym, tf).then(r => { big.set(k, { bars: r.bars, at: Date.now(), live: r.live }); }).catch(() => bad.set(k, Date.now()))
        .then(() => { busy.delete(k); FC.app && FC.app.views.forEach(v => { if (v.st.sym === sym) v.schedCalc(true); }); });
    }
    return q || null;
  }
  // mouvement minimum (en ATR) de chaque côté du point : plus l'unité est grande, moins il faut d'ATR pour un grand mouvement
  const kFor = (sec, size) => (sec <= 3600 ? 8 : sec <= 14400 ? 6 : sec <= 86400 ? 5 : 4) * (size === 'max' ? 1.6 : size === 'mid' ? 0.6 : 1);
  function calcZ(id, b, closed, k) {
    const x = b[closed - 1], key = [id, k, b[0].time, x.time, x.close, closed].join('|'); let r = memo.get(key);
    if (!r) { r = run(b, { k, closed }); if (memo.size > 16) memo.delete(memo.keys().next().value); memo.set(key, r); }
    return r;
  }
  const near = (r, price, n) => [1, -1].flatMap(role => r.live.filter(z => z.role === role).sort((a, c) => Math.abs((a.h + a.l) / 2 - price) - Math.abs((c.h + c.l) / 2 - price)).slice(0, n));
  const lap = (a, c) => a.l <= c.h && a.h >= c.l;

  const OPT = (k, l, d, t, extra) => Object.assign({ k, l, d, t }, extra || {});
  FC.IND.sr = {
    id: 'sr', name: 'Supports et résistances majeurs (grands points hauts et bas)', short: 'S/R', cat: 'Niveaux', overlay: true, custom: true,
    inputs: [
      OPT('n', 'Zones de chaque côté du prix', 3, 'num', { min: 1 }),
      OPT('size', 'Points retenus', 'maj', 'select', { o: [['maj', 'Majeurs'], ['max', 'Très grands seulement'], ['mid', 'Majeurs et moyens']] }),
      OPT('up', 'Zones d\'une unité plus grande', 'auto', 'select', { o: [['auto', 'Auto (4H ou 1J)'], ['240', '4H'], ['1D', '1J'], ['no', 'Aucune']] }),
      OPT('form', 'Dernier sommet ou creux, pas encore confirmé (en gris)', true, 'bool'),
      OPT('lab', 'Étiquettes', true, 'bool'),
      OPT('w_op', 'Couleur du fond en % (0 = aucun fond)', 8, 'num', { min: 0 })
    ],
    plots: [{ k: 'res', l: 'Résistance', c: '#f23645' }, { k: 'sup', l: 'Support', c: '#089981' }].map(q => Object.assign(q, { type: 'line', w: 1, nolegend: true })),
    calc(b, p, ctx) {
      if (b.length < 80) return { msg: 'pas assez de bougies' };
      const N = b.length, sec = ctx.tfSec, closed = b[N - 1].time + sec <= Date.now() / 1000 ? N : N - 1, price = b[N - 1].close, n = Math.max(1, Math.min(10, +p.n || 3));
      const R = calcZ(ctx.sym + sec, b, closed, kFor(sec, p.size)), own = near(R, price, n).map(z => ({ z, t: b[z.i].time, pts: z.pts.map(q => ({ t: b[q.i].time, p: q.p })), tf: '' }));
      // unité plus grande : 4H sous 1H, 1J jusqu'à 4H ; seulement les bougies déjà closes à cet instant
      const up = p.up === 'no' ? null : p.up && p.up !== 'auto' ? p.up : sec < 3600 ? '240' : sec < 86400 ? '1D' : null, list = own; let wait = '';
      if (up && SEC[up] > sec) {
        const B = bars(ctx.sym, up), end = Math.min(b[N - 1].time + sec, Date.now() / 1000);
        if (B) {
          const B0 = B.bars; let c = B0.length; while (c > 0 && B0[c - 1].time + SEC[up] > end) c--;
          if (c > 60) near(calcZ(ctx.sym + up, B0, c, kFor(SEC[up], p.size)), price, Math.min(2, n)).forEach(z => {
            const same = own.find(q => !q.tf && q.z.role === z.role && lap(q.z, z));
            if (same) same.plus = NAME[up]; // les deux unités voient la même zone
            else list.push({ z, t: B0[z.i].time, pts: z.pts.map(q => ({ t: B0[q.i].time, p: q.p })), tf: NAME[up] });
          });
        } else wait = bad.has(ctx.sym + '|' + up) ? '' : ' · lecture ' + NAME[up] + '…';
      }
      const dec = FC.detectDec(b), f = role => { const q = list.filter(x => x.z.role === role).sort((a, c) => Math.abs((a.z.h + a.z.l) / 2 - price) - Math.abs((c.z.h + c.z.l) / 2 - price))[0]; return q ? FC.fmtNum(q.z.typ === 1 ? q.z.h : q.z.l, dec) : 'aucune zone'; };
      return { list, form: p.form === false ? null : R.form, msg: `résistance ${f(-1)} · support ${f(1)}${wait}` };
    },
    paint(g, r, p, cols) {
      if (!r.list) return;
      const c = g.ctx, op = Math.min(40, Math.max(0, isFinite(+p.w_op) ? +p.w_op : 8)) / 100, used = [];
      // place libre pour une étiquette : ni sur des bougies, ni sur la légende, ni sur une autre étiquette
      const i0 = g.xi(0), busyAt = (x, y, w) => {
        if ((x < 330 && y < 100) || (x + w > g.w - 45 && y > g.h - 45)) return true;
        if (used.some(u => Math.abs(u.y - y) < 12 && x < u.x + u.w && x + w > u.x)) return true;
        for (let i = Math.max(0, Math.floor((x - i0) / g.bs)), m = Math.min(g.bars.length - 1, Math.ceil((x + w - i0) / g.bs)); i <= m; i++) { const q = g.bars[i]; if (g.y(q.high) < y + 2 && g.y(q.low) > y - 11) return true; } return false;
      };
      const place = (t, xp, top, yl) => { // à côté du point s'il est visible ; à sa gauche s'il est près du bord droit, où l'indicateur SMC écrit déjà
        const w = c.measureText(t).width, y = top ? yl - 4 : yl + 13, xs = xp < 0 ? [] : xp + w + 150 > g.w ? [xp - w - 6, xp + 6] : [xp + 6], all = xs.concat([g.w - w - 6, g.w * 0.66 - w / 2, g.w * 0.5 - w / 2, g.w * 0.3 - w / 2, 6]).filter(x => x >= 4 && x + w <= g.w);
        let x = all.find(v => !busyAt(v, y, w)), yy = y; if (x == null) { x = all.length ? all[0] : 6; while (used.some(u => Math.abs(u.y - yy) < 12 && x < u.x + u.w && x + w > u.x)) yy += top ? -12 : 12; }
        used.push({ x, y: yy, w }); c.textBaseline = 'alphabetic'; c.fillText(t, x, yy);
      };
      c.font = '11px Inter,sans-serif'; c.textAlign = 'left'; c.lineWidth = 1;
      const seen = {};
      for (const q of r.list) {
        const z = q.z, sup = z.role === 1, col = sup ? cols.sup : cols.res, x0 = Math.max(-2, g.x(q.t)), y0 = g.y(z.h), y1 = g.y(z.l); if (x0 > g.w || y1 < -20 || y0 > g.h + 20) continue;
        if (y1 > 0 && y0 < g.h) seen[z.role] = true;
        const h = Math.max(2, y1 - y0);
        if (op > 0) { c.fillStyle = FC.hexA(col, q.tf || q.plus ? op * 1.5 : op); c.fillRect(x0, y0, g.w - x0, h); }
        // trait plein du côté du point ; pointillé si la zone a changé de rôle
        const ye = z.typ === 1 ? y0 : y1; c.strokeStyle = FC.hexA(col, 0.75); c.setLineDash(z.flips % 2 ? [5, 4] : []); c.beginPath(); c.moveTo(x0, ye); c.lineTo(g.w, ye); c.stroke(); c.setLineDash([]);
        c.fillStyle = col; for (const s of q.pts) { const x = g.x(s.t); if (x < 0 || x > g.w) continue; c.beginPath(); c.arc(x, g.y(s.p), 2.5, 0, 7); c.fill(); }
        if (!p.lab) continue;
        const ex = z.flips % 2 ? (sup ? ' (ancienne résistance)' : ' (ancien support)') : '', t = `${sup ? 'Support' : 'Résistance'}${q.tf ? ' ' + q.tf : q.plus ? ' + ' + q.plus : ''} ${g.fmt(z.typ === 1 ? z.h : z.l)}${ex}`;
        place(t, x0 >= 0 ? x0 : -1, z.typ === 1, z.typ === 1 ? y0 : y1);
      }
      // aucune zone visible d'un côté : une flèche dit où se trouve la plus proche
      if (p.lab) for (const role of [-1, 1]) {
        if (seen[role]) continue; const off = r.list.filter(q => q.z.role === role && (role === -1 ? g.y(q.z.l) < 0 : g.y(q.z.h) > g.h)).sort((a, b) => role === -1 ? a.z.l - b.z.l : b.z.h - a.z.h)[0]; if (!off) continue;
        const t = `${role === 1 ? '↓ Support' : '↑ Résistance'}${off.tf ? ' ' + off.tf : ''} ${g.fmt(off.z.typ === 1 ? off.z.h : off.z.l)}`, w = c.measureText(t).width, x = role === 1 ? (g.w - w) / 2 : g.w - w - 8, y = role === 1 ? g.h - 8 : g.w < 500 ? 84 : 16;
        c.fillStyle = role === 1 ? cols.sup : cols.res; c.textBaseline = 'alphabetic'; c.fillText(t, x, y); used.push({ x, y, w });
      }
      if (r.form) {
        const q = r.form, x0 = g.xi(q.i), y = g.y(q.p); if (x0 > g.w) return;
        c.strokeStyle = 'rgba(135,140,155,0.7)'; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(Math.max(0, x0), y); c.lineTo(g.w, y); c.stroke(); c.setLineDash([]);
        if (p.lab) { c.fillStyle = '#878c9b'; place(`${q.typ === 1 ? 'Sommet' : 'Creux'} pas encore confirmé ${g.fmt(q.p)}`, x0, q.typ === 1, y); }
      }
    }
  };
  FC.sr = { run, kFor };
})(window.FC);
