/* 4eme Charts — indicateurs */
(function (FC) {
  'use strict';
  const NaNs = n => new Float64Array(n).fill(NaN);
  const ok = v => v === v && v != null && isFinite(v);

  function src(b, k) {
    const n = b.length, o = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const x = b[i];
      o[i] = k === 'open' ? x.open : k === 'high' ? x.high : k === 'low' ? x.low : k === 'hl2' ? (x.high + x.low) / 2 :
        k === 'hlc3' ? (x.high + x.low + x.close) / 3 : k === 'ohlc4' ? (x.open + x.high + x.low + x.close) / 4 : x.close;
    }
    return o;
  }
  const vols = (b, ctx) => { const o = new Float64Array(b.length); for (let i = 0; i < b.length; i++) o[i] = ctx && !ctx.volReal ? (b[i].high - b[i].low) : (b[i].volume || 0); return o; };
  const firstValid = (a, from = 0) => { for (let i = from; i < a.length; i++) if (ok(a[i])) return i; return a.length; };

  function sma(a, n) {
    const o = NaNs(a.length); let s = 0, c = 0;
    for (let i = 0; i < a.length; i++) {
      if (!ok(a[i])) { s = 0; c = 0; continue; }
      s += a[i]; c++;
      if (c > n) { s -= a[i - n]; c = n; }
      if (c === n) o[i] = s / n;
    }
    return o;
  }
  function emaK(a, n, k) {
    const o = NaNs(a.length); const st = firstValid(a);
    if (st + n > a.length) return o;
    let s = 0; for (let i = st; i < st + n; i++) s += a[i];
    let v = s / n; o[st + n - 1] = v;
    for (let i = st + n; i < a.length; i++) { if (ok(a[i])) v = a[i] * k + v * (1 - k); o[i] = v; }
    return o;
  }
  const ema = (a, n) => emaK(a, n, 2 / (n + 1));
  const rma = (a, n) => emaK(a, n, 1 / n);
  function wma(a, n) {
    const o = NaNs(a.length), d = n * (n + 1) / 2;
    for (let i = n - 1; i < a.length; i++) {
      let s = 0, bad = false;
      for (let j = 0; j < n; j++) { const v = a[i - j]; if (!ok(v)) { bad = true; break; } s += v * (n - j); }
      if (!bad) o[i] = s / d;
    }
    return o;
  }
  function hma(a, n) {
    const h = wma(a, Math.max(1, Math.round(n / 2))), f = wma(a, n), d = NaNs(a.length);
    for (let i = 0; i < a.length; i++) if (ok(h[i]) && ok(f[i])) d[i] = 2 * h[i] - f[i];
    return wma(d, Math.max(1, Math.round(Math.sqrt(n))));
  }
  function stdev(a, n) {
    const o = NaNs(a.length), m = sma(a, n);
    for (let i = n - 1; i < a.length; i++) {
      if (!ok(m[i])) continue; let s = 0;
      for (let j = 0; j < n; j++) { const d = a[i - j] - m[i]; s += d * d; }
      o[i] = Math.sqrt(s / n);
    }
    return o;
  }
  function highest(a, n) { const o = NaNs(a.length); for (let i = n - 1; i < a.length; i++) { let m = -Infinity; for (let j = 0; j < n; j++) m = Math.max(m, a[i - j]); o[i] = m; } return o; }
  function lowest(a, n) { const o = NaNs(a.length); for (let i = n - 1; i < a.length; i++) { let m = Infinity; for (let j = 0; j < n; j++) m = Math.min(m, a[i - j]); o[i] = m; } return o; }
  function trueRange(b) { const o = new Float64Array(b.length); for (let i = 0; i < b.length; i++) { const p = i ? b[i - 1].close : b[i].open; o[i] = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - p), Math.abs(b[i].low - p)); } return o; }
  const atr = (b, n) => rma(trueRange(b), n);
  function rsi(a, n) {
    const g = NaNs(a.length), l = NaNs(a.length);
    for (let i = 1; i < a.length; i++) { const d = a[i] - a[i - 1]; g[i] = d > 0 ? d : 0; l[i] = d < 0 ? -d : 0; }
    const ag = rma(g, n), al = rma(l, n), o = NaNs(a.length);
    for (let i = 0; i < a.length; i++) if (ok(ag[i])) o[i] = al[i] === 0 ? 100 : 100 - 100 / (1 + ag[i] / al[i]);
    return o;
  }
  function stochRaw(c, h, l, n) {
    const hh = highest(h, n), ll = lowest(l, n), o = NaNs(c.length);
    for (let i = 0; i < c.length; i++) if (ok(hh[i]) && ok(c[i])) o[i] = hh[i] === ll[i] ? 50 : 100 * (c[i] - ll[i]) / (hh[i] - ll[i]);
    return o;
  }
  function sumN(a, n) { const o = NaNs(a.length); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s; } return o; }

  const anchorKey = (t, anc, kind) => anc === 'week' ? FC.weekKey(t, kind) : anc === 'month' ? FC.monthKey(t, kind) : FC.dayKey(t, kind);
  function groupsBy(b, keyFn) { // [{key,i0,i1}]
    const g = []; let k = null;
    for (let i = 0; i < b.length; i++) { const kk = keyFn(b[i].time); if (kk !== k) { g.push({ key: kk, i0: i, i1: i }); k = kk; } else g[g.length - 1].i1 = i; }
    return g;
  }
  function niceStep(x) { if (!(x > 0)) return 1; const p = Math.pow(10, Math.floor(Math.log10(x))); const m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }
  function avwapFrom(b, i0, ctx) {
    const v = vols(b, ctx), o = NaNs(b.length); let pv = 0, vv = 0;
    for (let i = Math.max(0, i0); i < b.length; i++) { const tp = (b[i].high + b[i].low + b[i].close) / 3; pv += tp * v[i]; vv += v[i]; o[i] = vv ? pv / vv : tp; }
    return o;
  }

  const SRC = { t: 'select', o: [['close', 'Clôture'], ['open', 'Ouverture'], ['high', 'Plus haut'], ['low', 'Plus bas'], ['hl2', '(H+B)/2'], ['hlc3', '(H+B+C)/3'], ['ohlc4', '(O+H+B+C)/4']] };
  const inp = (k, l, d, extra) => Object.assign({ k, l, d, t: typeof d === 'boolean' ? 'bool' : typeof d === 'number' ? 'num' : 'select' }, extra || {});
  const pl = (k, l, c, w, extra) => Object.assign({ k, l, c, w: w || 1.5, type: 'line' }, extra || {});
  const VOLNOTE = 'volume estimé (amplitude des bougies), ce marché ne publie pas de volume';

  const IND = {};
  const def = (id, o) => { o.id = id; IND[id] = o; };

  // ---------- Tendance (sur le prix) ----------
  def('sma', { name: 'Moyenne mobile simple', short: 'SMA', cat: 'Tendance', overlay: true,
    inputs: [inp('len', 'Période', 20, { min: 1 }), Object.assign(inp('src', 'Source', 'close'), SRC)], plots: [pl('v', 'SMA', '#2962ff', 2)],
    calc: (b, p) => ({ v: sma(src(b, p.src), p.len) }) });
  def('ema', { name: 'Moyenne mobile exponentielle', short: 'EMA', cat: 'Tendance', overlay: true,
    inputs: [inp('len', 'Période', 50, { min: 1 }), Object.assign(inp('src', 'Source', 'close'), SRC)], plots: [pl('v', 'EMA', '#ff9800', 2)],
    calc: (b, p) => ({ v: ema(src(b, p.src), p.len) }) });
  def('wma', { name: 'Moyenne mobile pondérée', short: 'WMA', cat: 'Tendance', overlay: true,
    inputs: [inp('len', 'Période', 20, { min: 1 }), Object.assign(inp('src', 'Source', 'close'), SRC)], plots: [pl('v', 'WMA', '#ab47bc', 2)],
    calc: (b, p) => ({ v: wma(src(b, p.src), p.len) }) });
  def('hma', { name: 'Moyenne mobile de Hull', short: 'HMA', cat: 'Tendance', overlay: true,
    inputs: [inp('len', 'Période', 21, { min: 2 }), Object.assign(inp('src', 'Source', 'close'), SRC)], plots: [pl('v', 'HMA', '#00bcd4', 2)],
    calc: (b, p) => ({ v: hma(src(b, p.src), p.len) }) });
  def('ma3', { name: 'Ruban de moyennes (3 EMA)', short: 'EMA 20/50/200', cat: 'Tendance', overlay: true,
    inputs: [inp('a', 'Rapide', 20), inp('b', 'Moyenne', 50), inp('c', 'Lente', 200)],
    plots: [pl('a', 'Rapide', '#2962ff', 1.5), pl('b', 'Moyenne', '#ff9800', 1.5), pl('c', 'Lente', '#f23645', 2)],
    calc: (b, p) => { const c = src(b, 'close'); return { a: ema(c, p.a), b: ema(c, p.b), c: ema(c, p.c) }; } });

  def('supertrend', { name: 'Supertrend', short: 'Supertrend', cat: 'Tendance', overlay: true,
    inputs: [inp('len', 'Période ATR', 10, { min: 1 }), inp('mult', 'Multiplicateur', 3, { step: 0.1 }), inp('sig', 'Afficher les signaux', true), inp('fill', 'Remplir la zone', true)],
    plots: [pl('up', 'Tendance haussière', '#089981', 2), pl('dn', 'Tendance baissière', '#f23645', 2)],
    fills: [{ a: 'up', b: 'mid', c: '#089981', alpha: 0.1, when: 'fill' }, { a: 'dn', b: 'mid', c: '#f23645', alpha: 0.1, when: 'fill' }],
    calc(b, p) {
      const n = b.length, a = atr(b, p.len), up = NaNs(n), dn = NaNs(n), mid = NaNs(n), markers = [];
      let fu = NaN, fd = NaN, tr = 1;
      for (let i = 0; i < n; i++) {
        if (!ok(a[i])) continue;
        const hl = (b[i].high + b[i].low) / 2; let bu = hl - p.mult * a[i], bd = hl + p.mult * a[i];
        const pc = i ? b[i - 1].close : b[i].close;
        if (ok(fu)) { bu = pc > fu ? Math.max(bu, fu) : bu; bd = pc < fd ? Math.min(bd, fd) : bd; }
        const prevTr = tr;
        if (ok(fu)) { if (tr === -1 && b[i].close > fd) tr = 1; else if (tr === 1 && b[i].close < fu) tr = -1; }
        fu = bu; fd = bd;
        mid[i] = (b[i].open + b[i].close) / 2;
        if (tr === 1) up[i] = bu; else dn[i] = bd;
        if (prevTr !== tr && p.sig) markers.push(tr === 1 ? { time: b[i].time, position: 'belowBar', color: '#089981', shape: 'arrowUp', text: 'Achat' } : { time: b[i].time, position: 'aboveBar', color: '#f23645', shape: 'arrowDown', text: 'Vente' });
      }
      return { up, dn, mid, markers };
    } });

  def('psar', { name: 'SAR parabolique', short: 'SAR', cat: 'Tendance', overlay: true,
    inputs: [inp('start', 'Départ', 0.02, { step: 0.01 }), inp('inc', 'Pas', 0.02, { step: 0.01 }), inp('max', 'Maximum', 0.2, { step: 0.01 })],
    plots: [pl('v', 'SAR', '#2962ff', 2, { type: 'dots' })],
    calc(b, p) {
      const n = b.length, o = NaNs(n); if (n < 3) return { v: o };
      let up = b[1].close >= b[0].close, af = p.start, ep = up ? b[0].high : b[0].low, sar = up ? b[0].low : b[0].high;
      for (let i = 1; i < n; i++) {
        sar = sar + af * (ep - sar);
        if (up) {
          sar = Math.min(sar, b[i - 1].low, i > 1 ? b[i - 2].low : b[i - 1].low);
          if (b[i].low < sar) { up = false; sar = ep; ep = b[i].low; af = p.start; }
          else if (b[i].high > ep) { ep = b[i].high; af = Math.min(p.max, af + p.inc); }
        } else {
          sar = Math.max(sar, b[i - 1].high, i > 1 ? b[i - 2].high : b[i - 1].high);
          if (b[i].high > sar) { up = true; sar = ep; ep = b[i].high; af = p.start; }
          else if (b[i].low < ep) { ep = b[i].low; af = Math.min(p.max, af + p.inc); }
        }
        o[i] = sar;
      }
      return { v: o };
    } });

  def('ichimoku', { name: 'Nuage d\'Ichimoku', short: 'Ichimoku', cat: 'Tendance', overlay: true,
    inputs: [inp('t', 'Tenkan', 9), inp('k', 'Kijun', 26), inp('s', 'Senkou B', 52), inp('d', 'Décalage', 26)],
    plots: [pl('ten', 'Tenkan-sen', '#2962ff', 1), pl('kij', 'Kijun-sen', '#b71c1c', 1), pl('chi', 'Chikou', '#43a047', 1), pl('sa', 'Senkou A', '#a5d6a7', 1), pl('sb', 'Senkou B', '#ef9a9a', 1)],
    fills: [{ a: 'sa', b: 'sb', c: '#4caf50', c2: '#f44336', alpha: 0.12 }],
    calc(b, p) {
      const n = b.length, h = src(b, 'high'), l = src(b, 'low'), c = src(b, 'close');
      const mid = len => { const hh = highest(h, len), ll = lowest(l, len), o = NaNs(n); for (let i = 0; i < n; i++) o[i] = (hh[i] + ll[i]) / 2; return o; };
      const ten = mid(p.t), kij = mid(p.k), sbb = mid(p.s), N = n + p.d;
      const T = NaNs(N), K = NaNs(N), CH = NaNs(N), SA = NaNs(N), SB = NaNs(N);
      for (let i = 0; i < n; i++) { T[i] = ten[i]; K[i] = kij[i]; if (i - p.d >= 0) CH[i - p.d] = c[i]; SA[i + p.d] = (ten[i] + kij[i]) / 2; SB[i + p.d] = sbb[i]; }
      return { ten: T, kij: K, chi: CH, sa: SA, sb: SB, future: p.d };
    } });

  // ---------- Volume et VWAP ----------
  def('vwap', { name: 'VWAP (prix moyen pondéré par le volume)', short: 'VWAP', cat: 'Volume', overlay: true,
    inputs: [inp('anchor', 'Remise à zéro', 'day', { t: 'select', o: [['day', 'Chaque jour'], ['week', 'Chaque semaine'], ['month', 'Chaque mois']] }), Object.assign(inp('src', 'Source', 'hlc3'), SRC),
      inp('b1', 'Bande 1 (écarts-types)', 1, { step: 0.1 }), inp('b2', 'Bande 2', 2, { step: 0.1 }), inp('b3', 'Bande 3', 0, { step: 0.1 }), inp('fill', 'Remplir les bandes', true)],
    plots: [pl('v', 'VWAP', '#2962ff', 2), pl('u1', 'Haut 1', '#4caf50', 1), pl('l1', 'Bas 1', '#4caf50', 1), pl('u2', 'Haut 2', '#808000', 1), pl('l2', 'Bas 2', '#808000', 1), pl('u3', 'Haut 3', '#00897b', 1), pl('l3', 'Bas 3', '#00897b', 1)],
    fills: [{ a: 'u1', b: 'l1', c: '#4caf50', alpha: 0.07, when: 'fill' }, { a: 'u2', b: 'u1', c: '#808000', alpha: 0.05, when: 'fill' }, { a: 'l1', b: 'l2', c: '#808000', alpha: 0.05, when: 'fill' }],
    volNote: true,
    calc(b, p, ctx) {
      if ((ctx.tfSec || 0) >= 7 * 86400) return { msg: 'Le VWAP se lit en unité de 1 jour ou moins.' };
      // en 1J, une remise à zéro chaque jour ne garde qu'une bougie : les lignes se superposent. On passe alors au mois.
      const anchor = (ctx.tfSec || 0) >= 86400 && p.anchor === 'day' ? 'month' : p.anchor;
      const n = b.length, s = src(b, p.src), v = vols(b, ctx), o = {}; ['v', 'u1', 'l1', 'u2', 'l2', 'u3', 'l3'].forEach(k => o[k] = NaNs(n));
      if (anchor !== p.anchor) o.msg = 'en 1J, remise à zéro chaque mois';
      let key = null, pv = 0, vv = 0, pv2 = 0; o.breaks = new Set();
      for (let i = 0; i < n; i++) {
        const k = anchorKey(b[i].time, anchor, ctx.kind);
        if (k !== key) { if (i) o.breaks.add(i); key = k; pv = 0; vv = 0; pv2 = 0; }
        const w = v[i] || 1e-9; pv += s[i] * w; vv += w; pv2 += s[i] * s[i] * w;
        const m = pv / vv, sd = Math.sqrt(Math.max(0, pv2 / vv - m * m));
        o.v[i] = m;
        [[p.b1, 'u1', 'l1'], [p.b2, 'u2', 'l2'], [p.b3, 'u3', 'l3']].forEach(([mm, u, l]) => { if (mm > 0) { o[u][i] = m + mm * sd; o[l][i] = m - mm * sd; } });
      }
      return o;
    } });

  def('volume', { name: 'Volume', short: 'Vol', cat: 'Volume', overlay: true, volPane: true,
    inputs: [inp('ma', 'Moyenne du volume', 20), inp('showma', 'Afficher la moyenne', false)],
    plots: [pl('v', 'Volume', '#26a69a', 1, { type: 'hist', upc: 'rgba(8,153,129,.5)', dnc: 'rgba(242,54,69,.5)' }), pl('m', 'Moyenne', '#2962ff', 1, { when: 'showma' })],
    volNote: true,
    calc(b, p, ctx) { const v = vols(b, ctx); return { v, m: sma(v, p.ma) }; } });

  def('obv', { name: 'On Balance Volume', short: 'OBV', cat: 'Volume', pane: true, volNote: true,
    inputs: [inp('ma', 'Moyenne', 0)], plots: [pl('v', 'OBV', '#2962ff', 1.5), pl('m', 'Moyenne', '#ff9800', 1, { when: 'ma' })],
    calc(b, p, ctx) { const v = vols(b, ctx), o = new Float64Array(b.length); for (let i = 1; i < b.length; i++) o[i] = o[i - 1] + (b[i].close > b[i - 1].close ? v[i] : b[i].close < b[i - 1].close ? -v[i] : 0); return { v: o, m: p.ma > 0 ? sma(o, p.ma) : NaNs(b.length) }; } });

  def('ad', { name: 'Accumulation / Distribution', short: 'A/D', cat: 'Volume', pane: true, volNote: true,
    inputs: [inp('ma', 'Moyenne', 0)], plots: [pl('v', 'A/D', '#ab47bc', 1.5), pl('m', 'Moyenne', '#ff9800', 1, { when: 'ma' })],
    calc(b, p, ctx) {
      const v = vols(b, ctx), o = new Float64Array(b.length); let s = 0;
      for (let i = 0; i < b.length; i++) { const r = b[i].high - b[i].low; const clv = r ? ((b[i].close - b[i].low) - (b[i].high - b[i].close)) / r : 0; s += clv * v[i]; o[i] = s; }
      return { v: o, m: p.ma > 0 ? sma(o, p.ma) : NaNs(b.length) };
    } });

  def('cmf', { name: 'Chaikin Money Flow', short: 'CMF', cat: 'Volume', pane: true, volNote: true,
    inputs: [inp('len', 'Période', 20)], plots: [pl('v', 'CMF', '#26a69a', 1.5)], levels: [0],
    calc(b, p, ctx) { const v = vols(b, ctx), mf = new Float64Array(b.length); for (let i = 0; i < b.length; i++) { const r = b[i].high - b[i].low; mf[i] = r ? ((b[i].close - b[i].low) - (b[i].high - b[i].close)) / r * v[i] : 0; } const a = sumN(mf, p.len), c = sumN(v, p.len), o = NaNs(b.length); for (let i = 0; i < b.length; i++) if (ok(a[i]) && c[i]) o[i] = a[i] / c[i]; return { v: o }; } });

  def('mfi', { name: 'Money Flow Index', short: 'MFI', cat: 'Volume', pane: true, volNote: true,
    inputs: [inp('len', 'Période', 14)], plots: [pl('v', 'MFI', '#7e57c2', 1.5)], levels: [80, 20], range: [0, 100],
    calc(b, p, ctx) { const v = vols(b, ctx), tp = src(b, 'hlc3'), pos = new Float64Array(b.length), neg = new Float64Array(b.length); for (let i = 1; i < b.length; i++) { const f = tp[i] * v[i]; if (tp[i] > tp[i - 1]) pos[i] = f; else if (tp[i] < tp[i - 1]) neg[i] = f; } const P = sumN(pos, p.len), Nn = sumN(neg, p.len), o = NaNs(b.length); for (let i = 0; i < b.length; i++) if (ok(P[i])) o[i] = Nn[i] === 0 ? 100 : 100 - 100 / (1 + P[i] / Nn[i]); return { v: o }; } });

  // ---------- Profils (dessinés sur le graphique) ----------
  def('tpo', { name: 'Profil de marché TPO', short: 'TPO', cat: 'Profils', overlay: true, custom: true,
    inputs: [inp('period', 'Durée d\'une lettre (min)', 30, { min: 5 }), inp('row', 'Taille d\'une ligne (0 = auto)', 0, { step: 0.01 }), inp('va', 'Zone de valeur (%)', 70),
      inp('mode', 'Affichage', 'letters', { t: 'select', o: [['letters', 'Lettres'], ['blocks', 'Blocs']] }), inp('ib', 'Initial balance (1re heure)', true), inp('last', 'Nombre de séances', 12, { min: 1 })],
    plots: [pl('poc', 'POC', '#ff5252', 1.5, { nolegend: true }), pl('va', 'VAH / VAL', '#2962ff', 1, { nolegend: true }), pl('cell', 'Lettres', '#5c6bc0', 1, { nolegend: true })],
    calc(b, p, ctx) {
      const tfSec = ctx.tfSec; const per = Math.max(p.period * 60, tfSec);
      if (tfSec >= 86400) return { msg: 'Le TPO se lit en unité de temps de 1 heure ou moins.' };
      const groups = groupsBy(b, t => FC.dayKey(t, ctx.kind)).slice(-p.last);
      const dr = groups.map(g => { let h = -Infinity, l = Infinity; for (let i = g.i0; i <= g.i1; i++) { h = Math.max(h, b[i].high); l = Math.min(l, b[i].low); } return h - l; }).sort((a, c) => a - c);
      const step = p.row > 0 ? p.row : niceStep((dr[Math.floor(dr.length / 2)] || 1) / 45);
      const sessions = groups.map(g => {
        const t0 = b[g.i0].time, rows = new Map(); let lo = Infinity, hi = -Infinity, nP = 0, ibH = -Infinity, ibL = Infinity;
        for (let i = g.i0; i <= g.i1; i++) {
          const pi = Math.floor((b[i].time - t0) / per); nP = Math.max(nP, pi + 1);
          const a = Math.floor(b[i].low / step), z = Math.floor(b[i].high / step);
          for (let r = a; r <= z; r++) { let s = rows.get(r); if (!s) rows.set(r, s = new Set()); s.add(pi); }
          lo = Math.min(lo, a); hi = Math.max(hi, z);
          if (b[i].time - t0 < 3600) { ibH = Math.max(ibH, b[i].high); ibL = Math.min(ibL, b[i].low); }
        }
        let poc = lo, pc = -1, tot = 0; const mid = (lo + hi) / 2;
        rows.forEach((s, r) => { tot += s.size; if (s.size > pc || (s.size === pc && Math.abs(r - mid) < Math.abs(poc - mid))) { pc = s.size; poc = r; } });
        let vl = poc, vh = poc, acc = pc; const target = tot * p.va / 100;
        while (acc < target && (vl > lo || vh < hi)) {
          const up = vh < hi ? (rows.get(vh + 1) ? rows.get(vh + 1).size : 0) : -1, dn = vl > lo ? (rows.get(vl - 1) ? rows.get(vl - 1).size : 0) : -1;
          if (up >= dn) { vh++; acc += Math.max(0, up); } else { vl--; acc += Math.max(0, dn); }
        }
        return { i0: g.i0, i1: g.i1, rows, lo, hi, poc, vl, vh, nP, step, ibH, ibL };
      });
      return { sessions, step };
    },
    paint(g, r, p, cols) {
      if (!r.sessions) return;
      const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
      for (const s of r.sessions) {
        const xL = g.xi(s.i0) - g.bs / 2, xR = g.xi(s.i1) + g.bs / 2;
        if (xR < 0 || xL > g.w) continue;
        const width = xR - xL, cw = Math.max(1.5, Math.min(9, width * 0.9 / Math.max(1, s.nP)));
        const yA = g.y(s.lo * s.step), yB = g.y((s.lo + 1) * s.step); const rh = Math.max(1, Math.abs(yA - yB));
        const letters = p.mode === 'letters' && cw >= 6 && rh >= 7;
        g.ctx.font = `${Math.min(11, Math.floor(rh))}px Inter,sans-serif`; g.ctx.textBaseline = 'middle'; g.ctx.textAlign = 'left';
        s.rows.forEach((set, row) => {
          const y = g.y((row + 0.5) * s.step); const inVA = row >= s.vl && row <= s.vh;
          let k = 0;
          [...set].sort((a, c) => a - c).forEach(pi => {
            const x = xL + k * cw; k++;
            const col = row === s.poc ? cols.poc : (inVA ? cols.cell : FC.hexA(cols.cell, 0.45));
            if (letters) { g.ctx.fillStyle = col; g.ctx.fillText(L[pi % L.length], x, y); }
            else { g.ctx.fillStyle = FC.hexA(row === s.poc ? cols.poc : cols.cell, inVA ? 0.55 : 0.25); g.ctx.fillRect(x, y - rh / 2 + 0.5, cw - 0.5, rh - 1); }
          });
        });
        const ln = (price, c, dash) => { const y = g.y(price); g.ctx.strokeStyle = c; g.ctx.setLineDash(dash || []); g.ctx.beginPath(); g.ctx.moveTo(xL, y); g.ctx.lineTo(xR, y); g.ctx.stroke(); g.ctx.setLineDash([]); };
        g.ctx.lineWidth = 1.5; ln((s.poc + 0.5) * s.step, cols.poc);
        g.ctx.lineWidth = 1; ln((s.vh + 1) * s.step, cols.va, [4, 3]); ln(s.vl * s.step, cols.va, [4, 3]);
        if (p.ib && s.ibH > -Infinity) { g.ctx.strokeStyle = FC.hexA(cols.va, 0.9); g.ctx.lineWidth = 2; g.ctx.beginPath(); g.ctx.moveTo(xL - 3, g.y(s.ibH)); g.ctx.lineTo(xL - 3, g.y(s.ibL)); g.ctx.stroke(); }
      }
    } });

  function profileOf(b, i0, i1, rowsN, step, vol) {
    let lo = Infinity, hi = -Infinity;
    for (let i = i0; i <= i1; i++) { lo = Math.min(lo, b[i].low); hi = Math.max(hi, b[i].high); }
    if (!(hi > lo)) return null;
    if (!step) step = (hi - lo) / rowsN;
    const n = Math.max(1, Math.ceil((hi - lo) / step)); const up = new Float64Array(n), dn = new Float64Array(n);
    for (let i = i0; i <= i1; i++) {
      const v = vol[i]; if (!(v > 0)) continue;
      const r = Math.max(b[i].high - b[i].low, step * 1e-6);
      const a = Math.max(0, Math.floor((b[i].low - lo) / step)), z = Math.min(n - 1, Math.floor((b[i].high - lo) / step));
      for (let k = a; k <= z; k++) {
        const bl = lo + k * step, bh = bl + step; const ov = Math.max(0, Math.min(bh, b[i].high) - Math.max(bl, b[i].low));
        const part = b[i].high === b[i].low ? v : v * ov / r;
        if (b[i].close >= b[i].open) up[k] += part; else dn[k] += part;
      }
    }
    let poc = 0, mx = 0, tot = 0; for (let k = 0; k < n; k++) { const t = up[k] + dn[k]; tot += t; if (t > mx) { mx = t; poc = k; } }
    return { lo, step, n, up, dn, poc, mx, tot };
  }
  function valueArea(pr, pct) {
    let vl = pr.poc, vh = pr.poc, acc = pr.up[pr.poc] + pr.dn[pr.poc]; const tg = pr.tot * pct / 100;
    while (acc < tg && (vl > 0 || vh < pr.n - 1)) {
      const u = vh < pr.n - 1 ? pr.up[vh + 1] + pr.dn[vh + 1] : -1, d = vl > 0 ? pr.up[vl - 1] + pr.dn[vl - 1] : -1;
      if (u >= d) { vh++; acc += u; } else { vl--; acc += d; }
    }
    return [vl, vh];
  }
  def('vrvp', { name: 'Profil de volume de la zone visible (VRVP)', short: 'VRVP', cat: 'Profils', overlay: true, custom: true, volNote: true,
    inputs: [inp('rows', 'Nombre de lignes', 24, { min: 4 }), inp('va', 'Zone de valeur (%)', 70), inp('width', 'Largeur (% du graphique)', 30), inp('side', 'Placement', 'right', { t: 'select', o: [['right', 'À droite'], ['left', 'À gauche']] }), inp('poc', 'Prolonger le POC', true)],
    plots: [pl('upc', 'Volume acheteur', '#26a69a', 1, { nolegend: true }), pl('dnc', 'Volume vendeur', '#ef5350', 1, { nolegend: true }), pl('poc', 'POC', '#ffeb3b', 1.5, { nolegend: true })],
    calc: (b, p, ctx) => ({ vol: vols(b, ctx) }),
    paint(g, r, p, cols) {
      const i0 = Math.max(0, Math.ceil(g.from)), i1 = Math.min(g.bars.length - 1, Math.floor(g.to));
      if (i1 - i0 < 2) return;
      const pr = profileOf(g.bars, i0, i1, p.rows, 0, r.vol); if (!pr || !pr.mx) return;
      const [vl, vh] = valueArea(pr, p.va); const W = g.w * p.width / 100, c = g.ctx;
      for (let k = 0; k < pr.n; k++) {
        const y1 = g.y(pr.lo + (k + 1) * pr.step), y0 = g.y(pr.lo + k * pr.step), h = Math.max(1, y0 - y1 - 1);
        const inVA = k >= vl && k <= vh, a = inVA ? 0.7 : 0.3;
        const wu = W * pr.up[k] / pr.mx, wd = W * pr.dn[k] / pr.mx;
        if (p.side === 'left') { c.fillStyle = FC.hexA(cols.upc, a); c.fillRect(0, y1, wu, h); c.fillStyle = FC.hexA(cols.dnc, a); c.fillRect(wu, y1, wd, h); }
        else { c.fillStyle = FC.hexA(cols.upc, a); c.fillRect(g.w - wu - wd, y1, wu, h); c.fillStyle = FC.hexA(cols.dnc, a); c.fillRect(g.w - wd, y1, wd, h); }
      }
      const yp = g.y(pr.lo + (pr.poc + 0.5) * pr.step);
      c.strokeStyle = cols.poc; c.lineWidth = 1.5; c.beginPath();
      if (p.poc) { c.moveTo(g.xi(i0), yp); c.lineTo(g.w, yp); } else if (p.side === 'left') { c.moveTo(0, yp); c.lineTo(W, yp); } else { c.moveTo(g.w - W, yp); c.lineTo(g.w, yp); }
      c.stroke();
    } });
  def('svp', { name: 'Profil de volume par séance', short: 'Profil séance', cat: 'Profils', overlay: true, custom: true, volNote: true,
    inputs: [inp('rows', 'Nombre de lignes', 30, { min: 4 }), inp('va', 'Zone de valeur (%)', 70), inp('last', 'Nombre de séances', 10, { min: 1 })],
    plots: [pl('bar', 'Volume', '#5c6bc0', 1, { nolegend: true }), pl('va', 'Zone de valeur', '#26a69a', 1, { nolegend: true }), pl('poc', 'POC', '#ff5252', 1.5, { nolegend: true })],
    calc(b, p, ctx) {
      if (ctx.tfSec >= 86400) return { msg: 'Le profil par séance se lit en unité de temps de 1 heure ou moins.' };
      const v = vols(b, ctx); const groups = groupsBy(b, t => FC.dayKey(t, ctx.kind)).slice(-p.last);
      return { profs: groups.map(g => { const pr = profileOf(b, g.i0, g.i1, p.rows, 0, v); if (pr) { pr.i0 = g.i0; pr.i1 = g.i1; pr.va = valueArea(pr, p.va); } return pr; }).filter(Boolean) };
    },
    paint(g, r, p, cols) {
      if (!r.profs) return; const c = g.ctx;
      for (const pr of r.profs) {
        const xL = g.xi(pr.i0) - g.bs / 2, xR = g.xi(pr.i1) + g.bs / 2; if (xR < 0 || xL > g.w) continue;
        const W = (xR - xL) * 0.85;
        for (let k = 0; k < pr.n; k++) {
          const y1 = g.y(pr.lo + (k + 1) * pr.step), y0 = g.y(pr.lo + k * pr.step), h = Math.max(1, y0 - y1 - 0.5);
          const inVA = k >= pr.va[0] && k <= pr.va[1];
          c.fillStyle = FC.hexA(k === pr.poc ? cols.poc : inVA ? cols.va : cols.bar, inVA ? 0.45 : 0.25);
          c.fillRect(xL, y1, W * (pr.up[k] + pr.dn[k]) / pr.mx, h);
        }
        const yp = g.y(pr.lo + (pr.poc + 0.5) * pr.step); c.strokeStyle = cols.poc; c.lineWidth = 1.5; c.beginPath(); c.moveTo(xL, yp); c.lineTo(xR, yp); c.stroke();
      }
    } });

  // ---------- Niveaux ----------
  def('pdhl', { name: 'Plus haut / plus bas de la veille et de la semaine (PDH, PDL, PWH, PWL)', short: 'PDH/PDL', cat: 'Niveaux', overlay: true, custom: true,
    inputs: [inp('days', 'Jours affichés', 3, { min: 1 }), inp('week', 'Afficher la semaine (PWH/PWL)', true), inp('labels', 'Étiquettes', true)],
    plots: [pl('d', 'Veille', '#ff9800', 1.5, { nolegend: true }), pl('w', 'Semaine', '#e040fb', 1.5, { nolegend: true })],
    calc(b, p, ctx) {
      if (ctx.tfSec >= 86400 * 7) return { msg: 'Choisis une unité plus petite que la semaine.' };
      const out = [];
      const mk = (keyFn, tag, n) => {
        const gs = groupsBy(b, t => keyFn(t, ctx.kind));
        for (let j = Math.max(1, gs.length - n); j < gs.length; j++) {
          const pg = gs[j - 1]; let h = -Infinity, l = Infinity;
          for (let i = pg.i0; i <= pg.i1; i++) { h = Math.max(h, b[i].high); l = Math.min(l, b[i].low); }
          out.push({ tag, i0: gs[j].i0, i1: gs[j].i1, h, l });
        }
      };
      const D = ctx.tfSec >= 86400 ? b : FC.smc.daily(ctx.sym);
      if (!D) { // en attendant les bougies Daily
        if (ctx.tfSec < 86400) mk(FC.dayKey, 'd', p.days);
        if (p.week) mk(FC.weekKey, 'w', ctx.tfSec < 86400 ? 1 : 3);
        return { lv: out };
      }
      const P = prevDay(b, D), cut = (arr, tag, m, f) => { const g = []; for (let i = 0; i < b.length; i++) { if (P.day[i] < 0) continue; const q = g[g.length - 1]; if (q && q.k === arr[i]) q.i1 = i; else g.push({ k: arr[i], i0: i, i1: i }); } g.slice(-m).forEach(q => { const v = f(q); if (v && ok(v[0]) && ok(v[1])) out.push({ tag, i0: q.i0, i1: q.i1, h: v[0], l: v[1] }); }); };
      if (ctx.tfSec < 86400) cut(P.day, 'd', p.days, q => [P.h[q.i0], P.l[q.i0]]);
      if (p.week) { // semaine précédente, sur les mêmes bougies Daily
        const W = new Map(); D.forEach(x => { const k = weekOf(x.time), w = W.get(k); if (!w) W.set(k, [x.high, x.low]); else { w[0] = Math.max(w[0], x.high); w[1] = Math.min(w[1], x.low); } });
        cut(P.week, 'w', ctx.tfSec < 86400 ? 1 : 3, q => W.get(q.k - 1));
      }
      return { lv: out };
    },
    paint(g, r, p, cols) {
      if (!r.lv) return; const c = g.ctx; c.font = '11px Inter,sans-serif'; c.textBaseline = 'bottom';
      for (const L of r.lv) {
        const last = L.i1 >= g.bars.length - 1; const x0 = g.xi(L.i0) - g.bs / 2, x1 = last ? g.w : g.xi(L.i1) + g.bs / 2;
        const col = L.tag === 'd' ? cols.d : cols.w; c.strokeStyle = col; c.lineWidth = 1.5; c.setLineDash([6, 4]);
        [[L.h, L.tag === 'd' ? 'PDH' : 'PWH'], [L.l, L.tag === 'd' ? 'PDL' : 'PWL']].forEach(([v, t]) => {
          const y = g.y(v); c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
          if (p.labels) { c.fillStyle = col; c.textAlign = 'left'; c.fillText(t, Math.max(4, x0 + 4), y - 2); }
        });
        c.setLineDash([]);
      }
    } });

  def('pivots', { name: 'Points pivots', short: 'Pivots', cat: 'Niveaux', overlay: true, custom: true,
    inputs: [inp('type', 'Méthode', 'classic', { t: 'select', o: [['classic', 'Classique'], ['fib', 'Fibonacci'], ['cam', 'Camarilla']] }), inp('n', 'Périodes affichées', 5, { min: 1 }), inp('labels', 'Étiquettes', true)],
    plots: [pl('p', 'Pivot', '#ff9800', 1, { nolegend: true }), pl('r', 'Résistances', '#f23645', 1, { nolegend: true }), pl('s', 'Supports', '#089981', 1, { nolegend: true })],
    calc(b, p, ctx) {
      const keyFn = ctx.tfSec < 86400 ? t => FC.dayKey(t, ctx.kind) : ctx.tfSec < 604800 ? t => FC.weekKey(t, ctx.kind) : t => FC.monthKey(t, ctx.kind);
      const gs = groupsBy(b, keyFn), out = [];
      for (let j = Math.max(1, gs.length - p.n); j < gs.length; j++) {
        const pg = gs[j - 1]; let H = -Infinity, Lo = Infinity; const C = b[pg.i1].close;
        for (let i = pg.i0; i <= pg.i1; i++) { H = Math.max(H, b[i].high); Lo = Math.min(Lo, b[i].low); }
        const P = (H + Lo + C) / 3, R = H - Lo; let lv;
        if (p.type === 'fib') lv = { P, R1: P + .382 * R, R2: P + .618 * R, R3: P + R, S1: P - .382 * R, S2: P - .618 * R, S3: P - R };
        else if (p.type === 'cam') lv = { P, R1: C + R * 1.1 / 12, R2: C + R * 1.1 / 6, R3: C + R * 1.1 / 4, R4: C + R * 1.1 / 2, S1: C - R * 1.1 / 12, S2: C - R * 1.1 / 6, S3: C - R * 1.1 / 4, S4: C - R * 1.1 / 2 };
        else lv = { P, R1: 2 * P - Lo, R2: P + R, R3: H + 2 * (P - Lo), S1: 2 * P - H, S2: P - R, S3: Lo - 2 * (H - P) };
        out.push({ i0: gs[j].i0, i1: gs[j].i1, lv });
      }
      return { pv: out };
    },
    paint(g, r, p, cols) {
      if (!r.pv) return; const c = g.ctx; c.font = '11px Inter,sans-serif'; c.textBaseline = 'bottom'; c.lineWidth = 1;
      for (const P of r.pv) {
        const x0 = g.xi(P.i0) - g.bs / 2, x1 = P.i1 >= g.bars.length - 1 ? g.w : g.xi(P.i1) + g.bs / 2;
        for (const [k, v] of Object.entries(P.lv)) {
          const col = k === 'P' ? cols.p : k[0] === 'R' ? cols.r : cols.s; const y = g.y(v);
          c.strokeStyle = col; c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke();
          if (p.labels) { c.fillStyle = col; c.textAlign = 'left'; c.fillText(k, x0 + 3, y - 1); }
        }
      }
    } });

  def('sessions', { name: 'Séances (Asie, Londres, New York)', short: 'Séances', cat: 'Niveaux', overlay: true, custom: true,
    inputs: [inp('asia', 'Asie (9h-18h Tokyo)', true), inp('london', 'Londres (8h-17h Londres)', true), inp('ny', 'New York (8h-17h New York)', true), inp('n', 'Jours affichés', 10, { min: 1 }), inp('labels', 'Noms des séances', true)],
    plots: [pl('asia', 'Asie', '#7e57c2', 1, { nolegend: true }), pl('london', 'Londres', '#2962ff', 1, { nolegend: true }), pl('ny', 'New York', '#ff9800', 1, { nolegend: true })],
    calc(b, p, ctx) {
      if (ctx.tfSec > 3600) return { msg: 'Les séances se lisent en unité de temps de 1 heure ou moins.' };
      const defs = [['asia', 'Asie', 'Asia/Tokyo', 9, 18], ['london', 'Londres', 'Europe/London', 8, 17], ['ny', 'New York', 'America/New_York', 8, 17]].filter(d => p[d[0]]);
      const minT = b.length ? b[b.length - 1].time - (p.n + 1) * 86400 : 0; const out = [];
      for (const [k, name, tz, h0, h1] of defs) {
        let cur = null;
        for (let i = 0; i < b.length; i++) {
          if (b[i].time < minT) continue;
          const ls = FC.localSec(tz, b[i].time); const hr = (ls % 86400) / 3600; const day = Math.floor(ls / 86400);
          const inS = hr >= h0 && hr < h1;
          if (inS) {
            if (!cur || cur.day !== day) { cur && out.push(cur); cur = { k, name, day, i0: i, i1: i, h: b[i].high, l: b[i].low }; }
            else { cur.i1 = i; cur.h = Math.max(cur.h, b[i].high); cur.l = Math.min(cur.l, b[i].low); }
          }
        }
        cur && out.push(cur);
      }
      return { ss: out };
    },
    paint(g, r, p, cols) {
      if (!r.ss) return; const c = g.ctx; c.font = '11px Inter,sans-serif'; c.textBaseline = 'bottom'; c.textAlign = 'left';
      for (const s of r.ss) {
        const x0 = g.xi(s.i0) - g.bs / 2, x1 = g.xi(s.i1) + g.bs / 2; if (x1 < 0 || x0 > g.w) continue;
        const y0 = g.y(s.h), y1 = g.y(s.l); const col = cols[s.k];
        c.fillStyle = FC.hexA(col, 0.09); c.fillRect(x0, y0, x1 - x0, y1 - y0);
        c.strokeStyle = FC.hexA(col, 0.6); c.lineWidth = 1; c.strokeRect(x0 + .5, y0 + .5, x1 - x0, y1 - y0);
        if (p.labels && x1 - x0 > 40) { c.fillStyle = col; c.fillText(s.name, x0 + 3, y0 - 2); }
      }
    } });

  def('zigzag', { name: 'ZigZag (sommets et creux)', short: 'ZigZag', cat: 'Niveaux', overlay: true,
    inputs: [inp('dev', 'Écart minimum (%)', 0.5, { step: 0.1 }), inp('depth', 'Profondeur (bougies)', 10, { min: 2 })],
    plots: [pl('v', 'ZigZag', '#ff9800', 2, { sparse: true })],
    calc(b, p) {
      const n = b.length, o = NaNs(n); if (n < 3) return { v: o };
      let dir = 0, pi = 0, pp = b[0].close; const pts = [];
      for (let i = 1; i < n; i++) {
        const h = b[i].high, l = b[i].low;
        if (dir >= 0) {
          if (h > pp && dir === 1) { pi = i; pp = h; }
          else if (dir === 1 && (pp - l) / pp * 100 >= p.dev && i - pi >= 1) { pts.push([pi, pp]); dir = -1; pi = i; pp = l; }
          else if (dir === 0) { if ((h - pp) / pp * 100 >= p.dev) { pts.push([0, b[0].low]); dir = 1; pi = i; pp = h; } else if ((pp - l) / pp * 100 >= p.dev) { pts.push([0, b[0].high]); dir = -1; pi = i; pp = l; } }
        } else {
          if (l < pp) { pi = i; pp = l; }
          else if ((h - pp) / pp * 100 >= p.dev) { pts.push([pi, pp]); dir = 1; pi = i; pp = h; }
        }
      }
      pts.push([pi, pp]);
      for (const [i, v] of pts) o[i] = v;
      return { v: o };
    } });

  def('fractals', { name: 'Fractales de Williams', short: 'Fractales', cat: 'Niveaux', overlay: true,
    inputs: [inp('n', 'Bougies de chaque côté', 2, { min: 1 })], plots: [],
    calc(b, p) {
      const m = [];
      for (let i = p.n; i < b.length - p.n; i++) {
        let hi = true, lo = true;
        for (let j = 1; j <= p.n; j++) { if (b[i - j].high >= b[i].high || b[i + j].high > b[i].high) hi = false; if (b[i - j].low <= b[i].low || b[i + j].low < b[i].low) lo = false; }
        if (hi) m.push({ time: b[i].time, position: 'aboveBar', color: '#f23645', shape: 'arrowDown', size: 0.6 });
        if (lo) m.push({ time: b[i].time, position: 'belowBar', color: '#089981', shape: 'arrowUp', size: 0.6 });
      }
      return { markers: m };
    } });

  // ---------- Volatilité ----------
  def('bb', { name: 'Bandes de Bollinger', short: 'BB', cat: 'Volatilité', overlay: true,
    inputs: [inp('len', 'Période', 20), inp('mult', 'Écarts-types', 2, { step: 0.1 }), Object.assign(inp('src', 'Source', 'close'), SRC)],
    plots: [pl('m', 'Base', '#ff6d00', 1), pl('u', 'Haute', '#2962ff', 1), pl('l', 'Basse', '#2962ff', 1)], fills: [{ a: 'u', b: 'l', c: '#2962ff', alpha: 0.06 }],
    calc(b, p) { const s = src(b, p.src), m = sma(s, p.len), sd = stdev(s, p.len), u = NaNs(b.length), l = NaNs(b.length); for (let i = 0; i < b.length; i++) { u[i] = m[i] + p.mult * sd[i]; l[i] = m[i] - p.mult * sd[i]; } return { m, u, l }; } });
  def('kc', { name: 'Canaux de Keltner', short: 'Keltner', cat: 'Volatilité', overlay: true,
    inputs: [inp('len', 'Période', 20), inp('mult', 'Multiplicateur ATR', 2, { step: 0.1 })],
    plots: [pl('m', 'Base', '#2962ff', 1), pl('u', 'Haute', '#2962ff', 1), pl('l', 'Basse', '#2962ff', 1)], fills: [{ a: 'u', b: 'l', c: '#2962ff', alpha: 0.05 }],
    calc(b, p) { const m = ema(src(b, 'close'), p.len), a = atr(b, p.len), u = NaNs(b.length), l = NaNs(b.length); for (let i = 0; i < b.length; i++) { u[i] = m[i] + p.mult * a[i]; l[i] = m[i] - p.mult * a[i]; } return { m, u, l }; } });
  def('dc', { name: 'Canaux de Donchian', short: 'Donchian', cat: 'Volatilité', overlay: true,
    inputs: [inp('len', 'Période', 20)], plots: [pl('u', 'Haute', '#2962ff', 1), pl('m', 'Milieu', '#ff6d00', 1), pl('l', 'Basse', '#2962ff', 1)], fills: [{ a: 'u', b: 'l', c: '#2962ff', alpha: 0.05 }],
    calc(b, p) { const u = highest(src(b, 'high'), p.len), l = lowest(src(b, 'low'), p.len), m = NaNs(b.length); for (let i = 0; i < b.length; i++) m[i] = (u[i] + l[i]) / 2; return { u, m, l }; } });
  def('atr', { name: 'Average True Range', short: 'ATR', cat: 'Volatilité', pane: true,
    inputs: [inp('len', 'Période', 14)], plots: [pl('v', 'ATR', '#b71c1c', 1.5)], calc: (b, p) => ({ v: atr(b, p.len) }) });

  // ---------- Oscillateurs ----------
  def('rsi', { name: 'Relative Strength Index', short: 'RSI', cat: 'Oscillateurs', pane: true,
    inputs: [inp('len', 'Période', 14), Object.assign(inp('src', 'Source', 'close'), SRC), inp('ma', 'Moyenne du RSI', 14), inp('hi', 'Surachat', 70), inp('lo', 'Survente', 30)],
    plots: [pl('v', 'RSI', '#7e57c2', 1.5), pl('m', 'Moyenne', '#ffeb3b', 1, { when: 'ma' })], levelsFrom: ['hi', 'lo'], midLevel: 50, range: [0, 100],
    calc(b, p) { const r = rsi(src(b, p.src), p.len); return { v: r, m: p.ma > 0 ? sma(r, p.ma) : NaNs(b.length) }; } });
  def('macd', { name: 'MACD', short: 'MACD', cat: 'Oscillateurs', pane: true,
    inputs: [inp('f', 'Rapide', 12), inp('s', 'Lente', 26), inp('sig', 'Signal', 9), Object.assign(inp('src', 'Source', 'close'), SRC)],
    plots: [pl('h', 'Histogramme', '#26a69a', 1, { type: 'hist', upc: '#26a69a', dnc: '#ef5350', byValue: true }), pl('m', 'MACD', '#2962ff', 1.5), pl('s', 'Signal', '#ff6d00', 1.5)], levels: [0],
    calc(b, p) { const s = src(b, p.src), f = ema(s, p.f), sl = ema(s, p.s), m = NaNs(b.length); for (let i = 0; i < b.length; i++) m[i] = f[i] - sl[i]; const sg = ema(m, p.sig), h = NaNs(b.length); for (let i = 0; i < b.length; i++) h[i] = m[i] - sg[i]; return { h, m, s: sg }; } });
  def('stoch', { name: 'Stochastique', short: 'Stoch', cat: 'Oscillateurs', pane: true,
    inputs: [inp('k', '%K', 14), inp('sk', 'Lissage %K', 3), inp('d', '%D', 3), inp('hi', 'Haut', 80), inp('lo', 'Bas', 20)],
    plots: [pl('k', '%K', '#2962ff', 1.5), pl('d', '%D', '#ff6d00', 1.5)], levelsFrom: ['hi', 'lo'], range: [0, 100],
    calc(b, p) { const k = sma(stochRaw(src(b, 'close'), src(b, 'high'), src(b, 'low'), p.k), p.sk); return { k, d: sma(k, p.d) }; } });
  def('stochrsi', { name: 'RSI stochastique', short: 'Stoch RSI', cat: 'Oscillateurs', pane: true,
    inputs: [inp('k', '%K', 3), inp('d', '%D', 3), inp('rl', 'Période RSI', 14), inp('sl', 'Période stochastique', 14)],
    plots: [pl('k', '%K', '#2962ff', 1.5), pl('d', '%D', '#ff6d00', 1.5)], levels: [80, 20], range: [0, 100],
    calc(b, p) { const r = rsi(src(b, 'close'), p.rl); const k = sma(stochRaw(r, r, r, p.sl), p.k); return { k, d: sma(k, p.d) }; } });
  def('adx', { name: 'ADX et indicateurs directionnels', short: 'ADX DMI', cat: 'Oscillateurs', pane: true,
    inputs: [inp('len', 'Période DI', 14), inp('sm', 'Lissage ADX', 14)],
    plots: [pl('adx', 'ADX', '#f23645', 2), pl('p', '+DI', '#2962ff', 1), pl('m', '-DI', '#ff6d00', 1)], levels: [25],
    calc(b, p) {
      const n = b.length, pdm = NaNs(n), mdm = NaNs(n);
      for (let i = 1; i < n; i++) { const u = b[i].high - b[i - 1].high, d = b[i - 1].low - b[i].low; pdm[i] = u > d && u > 0 ? u : 0; mdm[i] = d > u && d > 0 ? d : 0; }
      const tr = trueRange(b); tr[0] = NaN; const atr_ = rma(tr, p.len), P = rma(pdm, p.len), M = rma(mdm, p.len), pi = NaNs(n), mi = NaNs(n), dx = NaNs(n);
      for (let i = 0; i < n; i++) if (ok(atr_[i]) && atr_[i]) { pi[i] = 100 * P[i] / atr_[i]; mi[i] = 100 * M[i] / atr_[i]; const s = pi[i] + mi[i]; dx[i] = s ? 100 * Math.abs(pi[i] - mi[i]) / s : 0; }
      return { adx: rma(dx, p.sm), p: pi, m: mi };
    } });
  def('cci', { name: 'Commodity Channel Index', short: 'CCI', cat: 'Oscillateurs', pane: true,
    inputs: [inp('len', 'Période', 20)], plots: [pl('v', 'CCI', '#2962ff', 1.5)], levels: [100, -100],
    calc(b, p) { const tp = src(b, 'hlc3'), m = sma(tp, p.len), o = NaNs(b.length); for (let i = p.len - 1; i < b.length; i++) { let md = 0; for (let j = 0; j < p.len; j++) md += Math.abs(tp[i - j] - m[i]); md /= p.len; o[i] = md ? (tp[i] - m[i]) / (0.015 * md) : 0; } return { v: o }; } });
  def('willr', { name: 'Williams %R', short: '%R', cat: 'Oscillateurs', pane: true,
    inputs: [inp('len', 'Période', 14)], plots: [pl('v', '%R', '#7e57c2', 1.5)], levels: [-20, -80], range: [-100, 0],
    calc(b, p) { const r = stochRaw(src(b, 'close'), src(b, 'high'), src(b, 'low'), p.len), o = NaNs(b.length); for (let i = 0; i < b.length; i++) o[i] = r[i] - 100; return { v: o }; } });
  def('mom', { name: 'Momentum', short: 'Mom', cat: 'Oscillateurs', pane: true,
    inputs: [inp('len', 'Période', 10)], plots: [pl('v', 'Momentum', '#2962ff', 1.5)], levels: [0],
    calc(b, p) { const c = src(b, 'close'), o = NaNs(b.length); for (let i = p.len; i < b.length; i++) o[i] = c[i] - c[i - p.len]; return { v: o }; } });

  FC.IND = IND;
  // Pour chaque bougie : haut et bas de la veille, lus sur les bougies D1 du même marché (donc identiques à la vue 1 jour).
  // xh / xl : la bougie est la première de sa journée à dépasser ce niveau.
  const weekOf = t => Math.floor((t + 43200 - 4 * 86400) / 604800);
  function prevDay(b, D) {
    const n = b.length, h = NaNs(n), l = NaNs(n), hi = new Int32Array(n).fill(-1), li = new Int32Array(n).fill(-1), day = new Int32Array(n).fill(-1), xh = new Uint8Array(n), xl = new Uint8Array(n), week = new Int32Array(n);
    let k = -1, cur = null, prev = null;
    for (let i = 0; i < n; i++) {
      const x = b[i]; while (k + 1 < D.length && D[k + 1].time <= x.time) k++;
      if (k < 0) continue;
      const id = x.time < D[k].time + 86400 ? k : k + 1; // après la fin d'une journée (dimanche soir) : c'est déjà la suivante
      if (!cur || cur.id !== id) {
        prev = cur; cur = { id, h: -Infinity, l: Infinity, hi: i, li: i, xh: false, xl: false };
        const q = D[id - 1], same = prev && prev.id === id - 1 && !D[id]; // bougie D1 close : son niveau exact ; sinon elle peut dater de quelques minutes
        cur.ph = q ? Math.max(q.high, same ? prev.h : -Infinity) : NaN; cur.pl = q ? Math.min(q.low, same ? prev.l : Infinity) : NaN;
        const near = prev && prev.id === id - 1; cur.phi = near ? prev.hi : -1; cur.pli = near ? prev.li : -1;
      }
      day[i] = id; week[i] = weekOf(D[id] ? D[id].time : x.time); h[i] = cur.ph; l[i] = cur.pl; hi[i] = cur.phi; li[i] = cur.pli;
      if (!cur.xh && x.high > cur.ph) { cur.xh = true; xh[i] = 1; } if (!cur.xl && x.low < cur.pl) { cur.xl = true; xl[i] = 1; }
      if (x.high > cur.h) { cur.h = x.high; cur.hi = i; } if (x.low < cur.l) { cur.l = x.low; cur.li = i; }
    }
    return { h, l, hi, li, day, week, xh, xl };
  }
  FC.prevDay = prevDay;
  FC.indMath = { sma, ema, rma, atr, avwapFrom, niceStep, profileOf, vols };
  FC.indDefaults = id => { const d = IND[id], p = {}; d.inputs.forEach(i => p[i.k] = i.d); return p; };
  FC.indColors = id => { const c = {}; IND[id].plots.forEach(pp => c[pp.k] = pp.c); return c; };
})(window.FC);
