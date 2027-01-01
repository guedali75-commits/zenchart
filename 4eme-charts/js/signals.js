/* 4eme Charts — signaux d'achat et de vente
   Règle commune : dans le sens de la tendance D1, et seulement APRÈS la prise du PDL (achat) ou du PDH (vente).
   A) Structure 1H (js/smc.js) : BOS ou CHoCH 1H, PDL/PDH pris dans les 48 h avant ; entrée à la clôture de la bougie 1H,
      stop au-delà du retournement, objectif 2 fois le risque, sortie au bout de 10 jours.
   B) Fibo fractal D1 · H1 · M15, PDL/PDH pris dans les 24 h avant :
      1) impulsion H1 dans le sens D1 (ZigZag ATR, K = 3), repli vers la zone 50 à 88,6 %
      2) M15 : prise de liquidité puis clôture au-delà du dernier sommet ou creux, prix encore sous le 38,2 %
      3) stop au-delà du 88,6 %, objectif 127,2 % de l'impulsion H1, sortie au bout de 5 jours
   Les signaux sans prise du PDL/PDH sont calculés mais mis de côté (« weak »).  */
(function (FC) {
  'use strict';
  const K = 3, ATRN = 14, STOP = 0.886, ZONE = 0.5, MAXE = 0.382, TGT = 1.272, TIMEOUT = 480;
  const S_RR = 2, S_TIMEOUT = 960, S_PD = 192, F_PD = 96; // en bougies M15

  function closeTimes(b, sec) { const n = b.length, o = new Array(n); for (let i = 0; i < n; i++) o[i] = i + 1 < n ? Math.min(b[i + 1].time, b[i].time + sec * 1.5) : b[i].time + sec; return o; }

  // ZigZag ATR « en ligne » : état après chaque bougie
  function zz(b) {
    const N = b.length, piv = [], st = new Array(N);
    let a = N ? b[0].high - b[0].low : 0, d = 0, ext = 0, ei = 0, hi = N ? b[0].high : 0, lo = N ? b[0].low : 0, hidx = 0, lidx = 0;
    for (let i = 0; i < N; i++) {
      if (i) { const pc = b[i - 1].close; const tr = Math.max(b[i].high - b[i].low, Math.abs(b[i].high - pc), Math.abs(b[i].low - pc)); a += (tr - a) / ATRN; }
      const th = K * a, x = b[i];
      if (d === 0) {
        if (x.high > hi) { hi = x.high; hidx = i; } if (x.low < lo) { lo = x.low; lidx = i; }
        if (hi - lo >= th) { if (hidx > lidx) { piv.push({ i: lidx, p: lo, typ: -1 }); d = 1; ext = hi; ei = hidx; } else { piv.push({ i: hidx, p: hi, typ: 1 }); d = -1; ext = lo; ei = lidx; } }
      } else if (d === 1) {
        if (x.high > ext) { ext = x.high; ei = i; } else if (ext - x.low >= th) { piv.push({ i: ei, p: ext, typ: 1 }); d = -1; ext = x.low; ei = i; }
      } else {
        if (x.low < ext) { ext = x.low; ei = i; } else if (x.high - ext >= th) { piv.push({ i: ei, p: ext, typ: -1 }); d = 1; ext = x.high; ei = i; }
      }
      st[i] = { d, ext, ei, n: piv.length };
    }
    return { piv, st };
  }
  function trendDir(piv, s) {
    const n = s.n; if (n < 3 || !s.d) return 0;
    const prev = piv[n - 2].p; const imp = s.d === 1 ? s.ext > prev : s.ext < prev;
    if (imp) return s.d;
    for (let j = n - 2; j >= 1; j--) {
      const li = piv[j].typ === -1 ? piv[j + 1].p > piv[j - 1].p : piv[j + 1].p < piv[j - 1].p;
      if (li) return piv[j + 1].p > piv[j].p ? 1 : -1;
    }
    return 0;
  }
  function h1Setup(piv, s, tdir, hb) {
    const n = s.n; if (n < 3 || !s.d) return null;
    const last = piv[n - 1], prev = piv[n - 2], prev2 = piv[n - 3];
    const imp = s.d === 1 ? s.ext > prev.p : s.ext < prev.p;
    if (s.d === 1) {
      if (imp && tdir === 1) return { A: last.p, B: s.ext, Bt: hb[s.ei].time, At: hb[last.i].time, sid: hb[last.i].time };
      if (!imp && tdir === -1 && last.p < prev2.p && s.ext < prev.p) return { A: prev.p, B: last.p, Bt: hb[last.i].time, At: hb[prev.i].time, sid: hb[prev.i].time };
    } else {
      if (imp && tdir === -1) return { A: last.p, B: s.ext, Bt: hb[s.ei].time, At: hb[last.i].time, sid: hb[last.i].time };
      if (!imp && tdir === 1 && last.p > prev2.p && s.ext > prev.p) return { A: prev.p, B: last.p, Bt: hb[last.i].time, At: hb[prev.i].time, sid: hb[prev.i].time };
    }
    return null;
  }

  // Zone de valeur TPO par journée (lettres de 30 min, 70 %)
  function tpoDays(m, kind) {
    const out = new Map(); let key = null, rows = null, t0 = 0, H = -Infinity, L = Infinity, start = 0;
    const flush = () => {
      if (!rows || !rows.size) return;
      const step = FC.indMath.niceStep((H - L) / 40 || 1);
      const r2 = new Map(); rows.forEach((set, k) => { const kk = Math.floor(k * 0.01 / step); r2.set(kk, (r2.get(kk) || new Set())); set.forEach(x => r2.get(kk).add(x)); });
      let poc = 0, pc = -1, tot = 0, lo = Infinity, hi = -Infinity;
      r2.forEach((s, k) => { tot += s.size; lo = Math.min(lo, k); hi = Math.max(hi, k); if (s.size > pc) { pc = s.size; poc = k; } });
      let vl = poc, vh = poc, acc = pc;
      while (acc < tot * 0.7 && (vl > lo || vh < hi)) {
        const u = vh < hi ? (r2.get(vh + 1) || new Set()).size : -1, d = vl > lo ? (r2.get(vl - 1) || new Set()).size : -1;
        if (u >= d) { vh++; acc += Math.max(0, u); } else { vl--; acc += Math.max(0, d); }
      }
      out.set(key, { poc: (poc + 0.5) * step, vah: (vh + 1) * step, val: vl * step, i0: start });
    };
    for (let i = 0; i < m.length; i++) {
      const k = FC.dayKey(m[i].time, kind);
      if (k !== key) { flush(); key = k; rows = new Map(); t0 = m[i].time; H = -Infinity; L = Infinity; start = i; }
      const per = Math.floor((m[i].time - t0) / 1800);
      const a = Math.floor(m[i].low * 100), z = Math.floor(m[i].high * 100), stp = Math.max(1, Math.ceil((z - a) / 60));
      for (let r = a; r <= z; r += stp) { let s = rows.get(r); if (!s) rows.set(r, s = new Set()); s.add(per); }
      H = Math.max(H, m[i].high); L = Math.min(L, m[i].low);
    }
    flush();
    const keys = Array.from(out.keys()); out.prevOf = k => { let lo = -1; for (const x of keys) { if (x < k) lo = x; else break; } return lo >= 0 || keys.includes(lo) ? out.get(lo) || null : null; };
    return out;
  }

  function supertrendDir(b) {
    const n = b.length, a = FC.indMath.atr(b, 10), dir = new Int8Array(n); let fu = NaN, fd = NaN, tr = 1;
    for (let i = 0; i < n; i++) {
      if (!(a[i] === a[i])) { dir[i] = 0; continue; }
      const hl = (b[i].high + b[i].low) / 2; let bu = hl - 3 * a[i], bd = hl + 3 * a[i]; const pc = i ? b[i - 1].close : b[i].close;
      if (fu === fu) { bu = pc > fu ? Math.max(bu, fu) : bu; bd = pc < fd ? Math.min(bd, fd) : bd; if (tr === -1 && b[i].close > fd) tr = 1; else if (tr === 1 && b[i].close < fu) tr = -1; }
      fu = bu; fd = bd; dir[i] = tr;
    }
    return dir;
  }

  // Moteur principal : rejoue toutes les bougies M15 sans regarder le futur
  function run(m, h, D, opt) {
    opt = opt || {};
    const kind = opt.kind || 'fx', volReal = !!opt.volReal;
    const zD = zz(D), zH = zz(h), dClose = closeTimes(D, 86400), hClose = closeTimes(h, 3600);
    const dTrend = zD.st.map(s => trendDir(zD.piv, s));
    const stH = supertrendDir(h);
    const vol = FC.indMath.vols(m, { volReal });
    const vwap = new Float64Array(m.length); { let key = null, pv = 0, vv = 0; for (let i = 0; i < m.length; i++) { const k = FC.dayKey(m[i].time, kind); if (k !== key) { key = k; pv = 0; vv = 0; } const tp = (m[i].high + m[i].low + m[i].close) / 3, w = vol[i] || 1e-9; pv += tp * w; vv += w; vwap[i] = pv / vv; } }
    const tpo = tpoDays(m, kind);
    const used = new Set(), sweep = new Map(), sigs = [];
    const mEnd = opt.mClosed != null ? opt.mClosed : m.length; // pas d'entrée sur une bougie M15 encore ouverte
    let pos = null, iD = -1, iH = -1, lastFL = null, lastFH = null, ctxNow = null;
    for (let i = 0; i < m.length; i++) {
      const x = m[i], tEnd = x.time + 900;
      while (iD + 1 < D.length && dClose[iD + 1] <= tEnd) iD++;
      while (iH + 1 < h.length && hClose[iH + 1] <= tEnd) iH++;
      if (pos && i > pos.i) {
        const d = pos.d; let ex = null, how = '';
        if ((d === 1 && x.low <= pos.sl) || (d === -1 && x.high >= pos.sl)) { ex = pos.sl; how = 'stop'; }
        else if ((d === 1 && x.high >= pos.tp) || (d === -1 && x.low <= pos.tp)) { ex = pos.tp; how = 'objectif'; }
        else if (i - pos.i >= TIMEOUT) { ex = x.close; how = 'temps'; }
        if (ex != null) { pos.exitT = x.time; pos.exit = ex; pos.how = how; pos.r = d * (ex - pos.e) / Math.abs(pos.e - pos.sl); pos.status = 'fini'; pos = null; }
      }
      let ctx = null;
      if (iD >= 0 && iH >= 0) {
        const d = dTrend[iD];
        const set = d ? h1Setup(zH.piv, zH.st[iH], d, h) : null;
        ctx = { d, set, iD, iH };
        if (!pos && d && set && i < mEnd && !used.has(set.sid + ':' + d)) {
          const key = set.sid + ':' + d, rng = set.B - set.A, lv = f => set.B - f * rng;
          const sl = lv(STOP), z50 = lv(ZONE), l382 = lv(MAXE);
          let e = null;
          if (d === 1) {
            if (!sweep.has(key)) { if (lastFL && m[lastFL.j].time >= set.Bt && x.low < lastFL.p && x.close > lastFL.p && x.low > sl && x.low <= z50) sweep.set(key, { i, lvl: lastFL.p, t: x.time, ext: x.low }); }
            else { const sw = sweep.get(key); if (x.low <= sl) used.add(key); else if (lastFH && lastFH.j > sw.i - 4 && x.close > lastFH.p && x.close < l382) e = x.close; }
          } else {
            if (!sweep.has(key)) { if (lastFH && m[lastFH.j].time >= set.Bt && x.high > lastFH.p && x.close < lastFH.p && x.high < sl && x.high >= z50) sweep.set(key, { i, lvl: lastFH.p, t: x.time, ext: x.high }); }
            else { const sw = sweep.get(key); if (x.high >= sl) used.add(key); else if (lastFL && lastFL.j > sw.i - 4 && x.close < lastFL.p && x.close > l382) e = x.close; }
          }
          if (e != null) {
            const tp = set.A + TGT * rng;
            if (d * (tp - e) > 0.2 * Math.abs(e - sl)) {
              used.add(key);
              const sw = sweep.get(key), prevDay = tpo.prevOf(FC.dayKey(x.time, kind));
              const conf = [];
              let qa = false;
              if (prevDay) {
                qa = d === 1 ? e > prevDay.vah : e < prevDay.val;
                const where = e > prevDay.vah ? 'au-dessus de' : e < prevDay.val ? 'sous' : 'dans';
                conf.push({ k: 'tpo', ok: qa, t: `Prix ${where} la zone de valeur TPO de la veille (${FC.fmtNum(prevDay.val, opt.dec)} à ${FC.fmtNum(prevDay.vah, opt.dec)}, POC ${FC.fmtNum(prevDay.poc, opt.dec)})` });
              }
              conf.push({ k: 'vwap', t: `Prix ${e >= vwap[i] ? 'au-dessus' : 'en dessous'} du VWAP du jour (${FC.fmtNum(vwap[i], opt.dec)})` });
              conf.push({ k: 'st', t: `Supertrend H1 ${stH[iH] === 1 ? 'haussier' : 'baissier'}` });
              const retr = d === 1 ? (set.B - sw.ext) / rng : (set.B - sw.ext) / rng;
              pos = {
                id: x.time + ':' + d, src: 'Fibo', d, i, t: x.time, e, sl, tp, A: set.A, B: set.B, At: set.At, Bt: set.Bt, sweepT: sw.t, sweepLvl: sw.lvl, retr,
                status: 'en cours', r: null, conf, q: qa ? 'A' : 'B',
                why: [
                  `Tendance D1 ${d === 1 ? 'haussière' : 'baissière'} : la dernière cassure de structure journalière va vers le ${d === 1 ? 'haut' : 'bas'}.`,
                  `Impulsion H1 de ${FC.fmtNum(set.A, opt.dec)} à ${FC.fmtNum(set.B, opt.dec)}, repli jusqu'à ${(retr * 100).toFixed(1).replace('.', ',')} % (zone 50 à 88,6 %).`,
                  `M15 : prise de liquidité ${d === 1 ? 'sous le creux' : 'au-dessus du sommet'} à ${FC.fmtNum(sw.lvl, opt.dec)}, puis clôture ${d === 1 ? 'au-dessus du dernier sommet' : 'sous le dernier creux'} (changement de caractère).`
                ]
              };
              sigs.push(pos);
            }
          }
        }
      }
      if (i === m.length - 1) ctxNow = ctx;
      if (i >= 4) {
        const j = i - 2, L = m[j].low, H = m[j].high;
        if (L < m[j - 1].low && L < m[j - 2].low && L < m[j + 1].low && L < m[j + 2].low) lastFL = { p: L, j };
        if (H > m[j - 1].high && H > m[j - 2].high && H > m[j + 1].high && H > m[j + 2].high) lastFH = { p: H, j };
      }
    }
    // prise du PDL (achat) ou du PDH (vente) dans les w bougies M15 qui finissent en i
    const PD = FC.prevDay(m, D);
    const pdTaken = (i, d, w) => { for (let j = i; j > i - w && j > 0; j--) if (d === 1 ? m[j].low < PD.l[j] : m[j].high > PD.h[j]) return { p: d === 1 ? PD.l[j] : PD.h[j], t: m[j].time, k: d === 1 ? 'PDL' : 'PDH' }; return null; };
    const pdText = q => `${q.k === 'PDL' ? 'Plus bas' : 'Plus haut'} de la veille (${q.k}) pris à ${FC.fmtNum(q.p, opt.dec)} avant le signal : la liquidité est prise.`;
    sigs.forEach(s => { s.pd = pdTaken(s.i, s.d, F_PD); if (s.pd) s.why.splice(1, 0, pdText(s.pd)); });
    // signaux de structure 1H
    const sm = FC.smc.run(h, D, { m: 3, sec: 3600, closed: opt.hClosed }), sSigs = [], busy = { true: -1, false: -1 }; // une position à la fois ; un signal écarté ne bloque pas un vrai signal
    let from = 0;
    for (const q of sm.all) {
      if (!q.real) continue;
      const tE = q.t + 3600; while (from < m.length && m[from].time < tE) from++;
      const i = from - 1; if (i < 0 || m[i].time < tE - 3600) continue; // pas de M15 pour cette heure
      const pd = pdTaken(i, q.d, S_PD); if (i < busy[!!pd]) continue;
      const e = h[q.i].close, sl = q.ext - q.d * 0.05 * Math.abs(q.p - q.ext), risk = Math.abs(e - sl); if (!(risk > 0)) continue;
      const nm = q.ch ? 'CHoCH' : 'BOS', up = q.d === 1;
      const s = { id: 'S' + q.t + ':' + q.d, src: nm + ' 1H', d: q.d, i, t: m[i].time, e, sl, tp: e + q.d * S_RR * risk, status: 'en cours', r: null, pd, conf: [], why: [
        `Tendance D1 ${up ? 'haussière' : 'baissière'}.`,
        `${nm} 1H : une bougie 1H a clôturé ${up ? 'au-dessus de' : 'sous'} ${FC.fmtNum(q.p, opt.dec)}${q.ch ? ', la structure 1H revient dans le sens du Daily' : ', la structure 1H continue dans le sens du Daily'}.`,
        `Stop au-delà du retournement (${FC.fmtNum(q.ext, opt.dec)}), objectif 2 fois le risque.`] };
      if (pd) s.why.splice(1, 0, pdText(pd));
      s.conf.push({ k: 'vwap', t: `Prix ${e >= vwap[i] ? 'au-dessus' : 'en dessous'} du VWAP du jour (${FC.fmtNum(vwap[i], opt.dec)})` });
      let j = i + 1;
      for (; j < m.length; j++) {
        const x = m[j]; let ex = null, how = '';
        if (up ? x.low <= sl : x.high >= sl) { ex = sl; how = 'stop'; } else if (up ? x.high >= s.tp : x.low <= s.tp) { ex = s.tp; how = 'objectif'; } else if (j - i >= S_TIMEOUT) { ex = x.close; how = 'temps'; }
        if (ex != null) { s.exitT = x.time; s.exit = ex; s.how = how; s.r = s.d * (ex - e) / risk; s.status = 'fini'; break; }
      }
      busy[!!pd] = j; sSigs.push(s);
    }
    const every = sigs.concat(sSigs).sort((a, b) => a.t - b.t), kept = every.filter(s => s.pd), weak = every.filter(s => !s.pd);
    // état du jour
    const aD = FC.indMath.atr(D, 14);
    const now = { d: 0, atrD: D.length ? aD[D.length - 1] : 0, set: null, stage: 'none', price: m.length ? m[m.length - 1].close : null, t: m.length ? m[m.length - 1].time : 0 };
    if (ctxNow) {
      now.d = ctxNow.d; now.set = ctxNow.set;
      if (pos) now.stage = 'used';
      else if (ctxNow.set) {
        const s = ctxNow.set, rng = s.B - s.A, key = s.sid + ':' + ctxNow.d, lv = f => s.B - f * rng;
        now.levels = { z50: lv(ZONE), z618: lv(0.618), sl: lv(STOP), l382: lv(MAXE), tp: s.A + TGT * rng };
        if (used.has(key)) now.stage = 'used';
        else if (sweep.has(key)) { now.stage = 'swept'; now.sweep = sweep.get(key); }
        else { const p = now.price; now.stage = (ctxNow.d === 1 ? p <= now.levels.z50 : p >= now.levels.z50) ? 'inzone' : 'waiting'; }
      }
    }
    now.vwap = m.length ? vwap[m.length - 1] : null;
    now.tpo = tpo.prevOf(FC.dayKey(now.t, kind));
    now.st = h.length ? stH[h.length - 1] : 0;
    const nS = sm.now, L0 = m.length - 1, nx = !nS.dir || !nS.T ? null : nS.T !== nS.dir ? { p: nS.prot.p, k: 'CHoCH' } : nS.fix ? { p: nS.fix.p, k: 'BOS' } : null;
    now.struct = { d: nS.dir, T: nS.T, next: nx, idm: nS.idm && !nS.taken ? nS.idm.p : null, pd: nS.dir && L0 > 0 ? pdTaken(L0, nS.dir, S_PD) : null, level: L0 > 0 && nS.dir ? (nS.dir === 1 ? PD.l[L0] : PD.h[L0]) : null };
    now.fpd = now.d && L0 > 0 ? pdTaken(L0, now.d, F_PD) : null;
    now.open = kept.filter(s => s.status === 'en cours');
    const mk = L => { const f = L.filter(s => s.status === 'fini'), o = { n: f.length, win: f.filter(s => s.r > 0).length, sumR: f.reduce((a, s) => a + s.r, 0) }; o.avgR = o.n ? o.sumR / o.n : 0; return o; };
    const fin = kept.filter(s => s.status === 'fini').sort((a, b) => a.exitT - b.exitT);
    const stats = { n: fin.length, win: fin.filter(s => s.r > 0).length, sumR: fin.reduce((a, s) => a + s.r, 0) };
    stats.avgR = fin.length ? stats.sumR / fin.length : 0;
    let eq = 0, peak = 0, dd = 0; fin.forEach(s => { eq += s.r; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }); stats.dd = dd;
    stats.from = m.length ? m[0].time : 0; stats.to = now.t;
    stats.S = mk(kept.filter(s => s.src !== 'Fibo')); stats.F = mk(kept.filter(s => s.src === 'Fibo')); stats.weak = mk(weak);
    return { sigs: kept, weak, now, stats };
  }

  // ---------- chargement et cache ----------
  const cache = new Map(), pending = new Map(), failed = new Map();
  async function get(symId, force) {
    const c = cache.get(symId);
    const slot = t => Math.floor((t - 6000) / 900000); // 6 s après chaque clôture M15, on relit le marché sans attendre
    if (c && !force && (!c.live || (Date.now() - c.at < 5 * 60000 && slot(Date.now()) === slot(c.at)))) return c;
    if (pending.has(symId)) return pending.get(symId);
    const p = (async () => {
      const sym = FC.data.bySym(symId);
      const [m, h, D] = await Promise.all([FC.data.load(symId, '15'), FC.data.load(symId, '60'), FC.data.load(symId, '1D')]);
      const extend = async (res, pages) => { for (let k = 0; k < pages && res.loadMore && res.bars.length; k++) { try { const first = res.bars[0].time; const older = (await res.loadMore(first)).filter(b => b.time < first); if (!older.length) break; res.bars = older.concat(res.bars); } catch (e) { break; } } };
      if (m.live) await Promise.all([extend(m, m.source === 'Binance' ? 9 : 4), extend(h, m.source === 'Binance' ? 6 : 1)]);
      const shut = (a, sec) => a.length && a[a.length - 1].time + sec > Date.now() / 1000 ? a.length - 1 : a.length;
      const r = run(m.bars, h.bars, D.bars, { kind: sym.kind, volReal: m.volReal, dec: m.dec != null ? m.dec : 2, hClosed: shut(h.bars, 3600), mClosed: shut(m.bars, 900) });
      r.at = Date.now(); r.live = m.live; r.source = m.source; r.dec = m.dec != null ? m.dec : 2; r.sym = symId; r.volReal = m.volReal;
      const old = cache.get(symId);
      if (old && r.live) {
        const known = new Set(old.sigs.map(s => s.id));
        r.sigs.filter(s => !known.has(s.id)).forEach(s => { const t = `Nouveau signal ${s.d === 1 ? 'd\'achat' : 'de vente'} (${s.src}) sur ${symId} à ${FC.fmtNum(s.e, r.dec)}`; FC.toast(t, 'alert', 12000); FC.beep(); FC.notify && FC.notify('4eme Charts · ' + symId, `${t}. Stop ${FC.fmtNum(s.sl, r.dec)}, objectif ${FC.fmtNum(s.tp, r.dec)}.`); });
      }
      cache.set(symId, r);
      return r;
    })();
    pending.set(symId, p);
    try { const r = await p; failed.delete(symId); return r; } catch (e) { failed.set(symId, Date.now()); throw e; } finally { pending.delete(symId); }
  }

  FC.signals = { run, get, cache, zz, closeTimes, trendDir, P: { K, STOP, ZONE, MAXE, TGT, TIMEOUT } };

  // ---------- indicateur : signaux sur le graphique ----------
  FC.IND.signals = {
    id: 'signals', name: 'Signaux après prise du PDH/PDL (BOS, CHoCH 1H et Fibo)', short: 'Signaux', cat: 'Signaux', overlay: true, custom: true,
    inputs: [{ k: 'past', l: 'Afficher les signaux passés', d: true, t: 'bool' }, { k: 'lv', l: 'Afficher les niveaux de l\'impulsion H1 suivie', d: true, t: 'bool' }, { k: 'weak', l: 'Montrer en gris les signaux écartés (sans prise du PDH/PDL)', d: false, t: 'bool' }, { k: 'w_op', l: 'Couleur du fond en % (0 = aucun fond)', d: 5, t: 'num', min: 0 }, { k: 'n', l: 'Nombre de signaux passés', d: 30, t: 'num', min: 1 }],
    plots: [{ k: 'buy', l: 'Achat', c: '#089981', type: 'line', w: 1, nolegend: true }, { k: 'sell', l: 'Vente', c: '#f23645', type: 'line', w: 1, nolegend: true }, { k: 'lvl', l: 'Niveaux Fibo', c: '#ff9800', type: 'line', w: 1, nolegend: true }],
    calc(b, p, ctx) {
      const r = cache.get(ctx.sym);
      if (!r && failed.has(ctx.sym) && Date.now() - failed.get(ctx.sym) < 120000) return { msg: 'signaux indisponibles : il manque les données D1, H1 et M15 de ce marché ici' };
      if (!r) {
        get(ctx.sym).then(() => FC.app && FC.app.views.forEach(v => { if (v.st.sym === ctx.sym) v.schedCalc(true); })).catch(() => { });
        return { msg: 'Analyse en cours…' };
      }
      if (!b.length) return {};
      const fin = b[b.length - 1].time + Math.max(0, (ctx.tfSec || 60) - 1), replay = fin + (ctx.tfSec || 60) < r.now.t - 60, lastT = replay ? fin : Math.max(fin, r.now.t); // marché fermé : la dernière bougie 1H peut manquer, ce n'est pas une relecture
      const times = b.map(x => x.time);
      const barAt = t => { let lo = 0, hi = times.length - 1; if (t < times[0]) return -1; while (hi - lo > 1) { const mI = (lo + hi) >> 1; if (times[mI] <= t) lo = mI; else hi = mI; } return times[hi] <= t ? hi : lo; };
      let list = r.sigs.filter(s => s.t <= lastT);
      if (!p.past) list = list.filter(s => s.status === 'en cours' || (s.exitT && s.exitT > lastT));
      list = list.slice(-p.n);
      const markers = [];
      const weak = p.weak ? r.weak.filter(s => s.t <= lastT).slice(-p.n) : [];
      list.forEach(s => { const k = barAt(s.t); if (k >= 0) markers.push({ time: times[k], position: s.d === 1 ? 'belowBar' : 'aboveBar', color: FC.hexA(s.d === 1 ? '#089981' : '#f23645', s.exitT && s.exitT <= lastT ? 0.55 : 1), size: 0.8, shape: s.d === 1 ? 'arrowUp' : 'arrowDown' }); });
      return { list, weak, markers, now: replay ? null : r.now, lastT, dec: r.dec, msg: replay ? 'relecture : signaux connus à cette date' : '' };
    },
    paint(g, r, p, cols) {
      if (!r.list) return; const c = g.ctx; c.font = '11px Inter,sans-serif';
      for (const s of r.weak || []) { const x0 = g.x(s.t); if (x0 < 0 || x0 > g.w) continue; c.fillStyle = '#787b86'; c.textAlign = 'center'; c.textBaseline = s.d === 1 ? 'top' : 'bottom'; c.fillText(`écarté (${s.src})`, x0, g.y(s.sl)); }
      // discret par défaut : fond presque invisible, traits fins ; les signaux passés sont encore plus légers
      const op = Math.min(40, Math.max(0, isFinite(+p.w_op) ? +p.w_op : 5)) / 100, sg = v => `${v >= 0 ? '+' : ''}${v.toFixed(2).replace('.', ',')} R`;
      const seg = (x0, y0, x1, y1, color, dash) => { c.strokeStyle = color; c.lineWidth = 1; c.setLineDash(dash || []); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.setLineDash([]); };
      const put = (t, x, y, color, base) => { c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = base; c.fillText(t, x, y); };
      for (const s of r.list) {
        const done = s.exitT && s.exitT <= r.lastT;
        const x0 = g.x(s.t), x1 = done ? g.x(s.exitT) : g.w; if (x1 < 0 || x0 > g.w) continue;
        const ye = g.y(s.e), yt = g.y(s.tp), ys = g.y(s.sl), w = Math.max(4, x1 - x0), col = s.d === 1 ? cols.buy : cols.sell, a = done ? op / 2 : op;
        if (a > 0) {
          c.fillStyle = FC.hexA(g.up, a); c.fillRect(x0, Math.min(ye, yt), w, Math.abs(yt - ye));
          c.fillStyle = FC.hexA(g.dn, a); c.fillRect(x0, Math.min(ye, ys), w, Math.abs(ys - ye));
        }
        if (done) { // passé : un trait de l'entrée à la sortie, et le résultat
          const rc = s.r >= 0 ? g.up : g.dn, yx = g.y(s.exit);
          seg(x0, ye, x1, yx, FC.hexA(rc, 0.55), [2, 3]);
          if (w > 26) { const above = yx < ye; c.fillStyle = FC.hexA(rc, 0.85); c.textAlign = 'center'; c.textBaseline = above ? 'bottom' : 'top'; c.fillText(sg(s.r), x1, yx + (above ? -6 : 7)); }
        } else {
          const xl = Math.max(4, x0 + 4), up = s.d === 1;
          seg(x0, ye, g.w, ye, FC.hexA(col, 0.8)); seg(x0, ys, g.w, ys, FC.hexA(g.dn, 0.6), [4, 4]); seg(x0, yt, g.w, yt, FC.hexA(g.up, 0.6), [4, 4]);
          put(`${up ? 'Achat' : 'Vente'} ${s.src} ${g.fmt(s.e)}`, xl, ye + (up ? -3 : 4), col, up ? 'bottom' : 'top');
          put(`Stop ${g.fmt(s.sl)}`, xl, ys + (up ? 4 : -3), g.dn, up ? 'top' : 'bottom');
          put(`Objectif ${g.fmt(s.tp)}`, xl, yt + (up ? -3 : 4), g.up, up ? 'bottom' : 'top');
        }
      }
      const n = r.now;
      if (p.lv && n && n.set && n.levels && n.fpd && n.stage !== 'used' && !n.open.length) {
        const s = n.set, x0 = Math.max(0, g.x(s.At)), L = [[s.A, '0 %'], [s.B, '100 %'], [n.levels.z50, '50 %'], [n.levels.z618, '61,8 %'], [n.levels.sl, '88,6 % stop'], [n.levels.tp, '127,2 % objectif']];
        c.setLineDash([4, 4]); c.lineWidth = 1;
        L.forEach(([v, t], k) => { const y = g.y(v); c.strokeStyle = k === 4 ? g.dn : k === 5 ? g.up : cols.lvl; c.beginPath(); c.moveTo(x0, y); c.lineTo(g.w, y); c.stroke(); c.fillStyle = c.strokeStyle; c.textAlign = 'right'; c.textBaseline = 'bottom'; c.fillText(`${t} ${g.fmt(v)}`, g.w - 4, y - 2); });
        c.setLineDash([]);
        const y1 = g.y(n.levels.z50), y2 = g.y(n.levels.sl); c.fillStyle = FC.hexA(cols.lvl, 0.07); c.fillRect(x0, Math.min(y1, y2), g.w - x0, Math.abs(y2 - y1));
      }
    }
  };
})(window.FC);
