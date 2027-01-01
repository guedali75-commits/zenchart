/* 4eme Charts — sources de données
   - Deriv (WebSocket public) : forex, or, argent, indices US, indices synthétiques
   - Binance (API publique) : crypto
   - Fichier CSV importé (export MT5 ou autre)                                   */
(function (FC) {
  'use strict';
  const { aggregate, tfById, detectDec } = FC;

  const S = (id, name, cat, src, extra) => Object.assign({ id, name, cat, kind: 'fx' }, src, extra || {});
  const SYMBOLS = [
    S('XAUUSD', 'Or / Dollar US', 'Métaux', { deriv: 'frxXAUUSD' }),
    S('XAGUSD', 'Argent / Dollar US', 'Métaux', { deriv: 'frxXAGUSD' }),
    S('EURUSD', 'Euro / Dollar US', 'Forex', { deriv: 'frxEURUSD' }),
    S('GBPUSD', 'Livre / Dollar US', 'Forex', { deriv: 'frxGBPUSD' }),
    S('USDJPY', 'Dollar US / Yen', 'Forex', { deriv: 'frxUSDJPY' }),
    S('USDCHF', 'Dollar US / Franc suisse', 'Forex', { deriv: 'frxUSDCHF' }),
    S('AUDUSD', 'Dollar australien / Dollar US', 'Forex', { deriv: 'frxAUDUSD' }),
    S('USDCAD', 'Dollar US / Dollar canadien', 'Forex', { deriv: 'frxUSDCAD' }),
    S('EURJPY', 'Euro / Yen', 'Forex', { deriv: 'frxEURJPY' }),
    S('GBPJPY', 'Livre / Yen', 'Forex', { deriv: 'frxGBPJPY' }),
    S('EURGBP', 'Euro / Livre', 'Forex', { deriv: 'frxEURGBP' }),
    S('US500', 'US 500 (S&P 500)', 'Indices US', { deriv: 'OTC_SPC' }),
    S('US100', 'US Tech 100 (Nasdaq)', 'Indices US', { deriv: 'OTC_NDX' }),
    S('US30', 'Wall Street 30 (Dow Jones)', 'Indices US', { deriv: 'OTC_DJI' }),
    S('V10', 'Volatility 10', 'Synthétiques', { deriv: 'R_10' }, { kind: 'syn' }),
    S('V25', 'Volatility 25', 'Synthétiques', { deriv: 'R_25' }, { kind: 'syn' }),
    S('V50', 'Volatility 50', 'Synthétiques', { deriv: 'R_50' }, { kind: 'syn' }),
    S('V75', 'Volatility 75', 'Synthétiques', { deriv: 'R_75' }, { kind: 'syn' }),
    S('V100', 'Volatility 100', 'Synthétiques', { deriv: 'R_100' }, { kind: 'syn' }),
    S('V10S', 'Volatility 10 (1s)', 'Synthétiques', { deriv: '1HZ10V' }, { kind: 'syn' }),
    S('V25S', 'Volatility 25 (1s)', 'Synthétiques', { deriv: '1HZ25V' }, { kind: 'syn' }),
    S('V50S', 'Volatility 50 (1s)', 'Synthétiques', { deriv: '1HZ50V' }, { kind: 'syn' }),
    S('V75S', 'Volatility 75 (1s)', 'Synthétiques', { deriv: '1HZ75V' }, { kind: 'syn' }),
    S('V100S', 'Volatility 100 (1s)', 'Synthétiques', { deriv: '1HZ100V' }, { kind: 'syn' }),
    S('BOOM1000', 'Boom 1000', 'Synthétiques', { deriv: 'BOOM1000' }, { kind: 'syn' }),
    S('BOOM500', 'Boom 500', 'Synthétiques', { deriv: 'BOOM500' }, { kind: 'syn' }),
    S('CRASH1000', 'Crash 1000', 'Synthétiques', { deriv: 'CRASH1000' }, { kind: 'syn' }),
    S('CRASH500', 'Crash 500', 'Synthétiques', { deriv: 'CRASH500' }, { kind: 'syn' }),
    S('STEP', 'Step Index', 'Synthétiques', { deriv: 'stpRNG' }, { kind: 'syn' }),
    S('BTCUSD', 'Bitcoin / Dollar US', 'Crypto', { binance: 'BTCUSDT' }, { kind: 'crypto' }),
    S('ETHUSD', 'Ethereum / Dollar US', 'Crypto', { binance: 'ETHUSDT' }, { kind: 'crypto' }),
    S('SOLUSD', 'Solana / Dollar US', 'Crypto', { binance: 'SOLUSDT' }, { kind: 'crypto' }),
    S('BNBUSD', 'BNB / Dollar US', 'Crypto', { binance: 'BNBUSDT' }, { kind: 'crypto' }),
    S('XRPUSD', 'XRP / Dollar US', 'Crypto', { binance: 'XRPUSDT' }, { kind: 'crypto' })
  ];
  const CATS = ['Métaux', 'Forex', 'Indices US', 'Synthétiques', 'Crypto', 'Mes fichiers'];
  const bySym = id => SYMBOLS.find(s => s.id === id);

  // ---------- état réseau ----------
  // live: null = pas encore testé, true = marche, false = bloqué (fenêtre de test)
  const net = { deriv: null, binance: null, listeners: new Set() };
  const setNet = (k, v) => { if (net[k] !== v) { net[k] = v; net.listeners.forEach(f => f()); } };

  // ---------- Deriv ----------
  const DERIV_URLS = ['wss://api.derivws.com/trading/v1/options/ws/public', 'wss://ws.derivws.com/websockets/v3?app_id=1089'];
  const DGRAN = { '1': 60, '5': 300, '15': 900, '30': 1800, '60': 3600, '240': 14400, '1D': 86400 };
  class Deriv {
    constructor(url) { this.url = url; this.ws = null; this.id = 1; this.pending = new Map(); this.streams = new Map(); this.opening = null; }
    open() {
      if (this.ws && this.ws.readyState === 1) return Promise.resolve();
      if (this.opening) return this.opening;
      this.opening = new Promise((res, rej) => {
        let ws, settled = false;
        const fail = err => {
          if (settled) return; settled = true; clearTimeout(to); this.opening = null;
          if (this.ws === ws) this.ws = null; FC.logErr && FC.logErr(`Deriv : pas de connexion à ${this.url.replace(/^wss:\/\//, '').replace(/[/?].*$/, '')} (${err && err.message || 'refusée'})`); rej(err);
        };
        const to = setTimeout(() => { fail(new Error('délai dépassé')); try { ws && ws.close(); } catch (e) { } }, 8000);
        try { ws = new WebSocket(this.url); } catch (e) { fail(e); return; }
        this.ws = ws;
        ws.onopen = () => { if (settled) { ws.close(); return; } settled = true; clearTimeout(to); this.opening = null; setNet('deriv', true); clearInterval(this.ping); this.ping = setInterval(() => this.raw({ ping: 1 }), 25000); res(); };
        ws.onerror = () => fail(new Error('connexion refusée'));
        ws.onclose = () => {
          if (!settled) { fail(new Error('connexion refusée')); return; }
          if (this.ws !== ws) return; // une ancienne connexion ne doit pas couper la nouvelle
          clearInterval(this.ping); this.ws = null;
          this.pending.forEach(p => p.rej(new Error('connexion fermée'))); this.pending.clear();
          if (this.streams.size) setTimeout(() => this.resubscribe(), 2500);
        };
        ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (er) { return; } this.onMsg(m); };
      });
      return this.opening;
    }
    raw(o) { try { this.ws && this.ws.readyState === 1 && this.ws.send(JSON.stringify(o)); } catch (e) { } }
    req(o) {
      return this.open().then(() => new Promise((res, rej) => {
        const id = this.id++; o.req_id = id;
        this.pending.set(id, { res, rej });
        this.raw(o);
        setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('pas de réponse')); } }, 20000);
      }));
    }
    onMsg(m) {
      const id = m.req_id;
      if (m.msg_type === 'ohlc' || m.msg_type === 'tick') {
        const s = this.streams.get(id);
        if (s) { if (m.subscription) s.subId = m.subscription.id; s.cb(m); }
      }
      if (id && this.pending.has(id)) {
        const p = this.pending.get(id); this.pending.delete(id);
        m.error ? p.rej(new Error(m.error.message)) : p.res(m);
      }
    }
    stream(o, cb) { // abonnement
      const key = { o, cb, subId: null, reqId: 0, off: false, wait: 3000 };
      const go = () => {
        if (key.off) return;
        this.open().then(() => {
          if (key.off) return;
          key.wait = 3000; key.subId = null;
          const id = this.id++; key.reqId = id; this.streams.set(id, key);
          this.raw(Object.assign({}, o, { subscribe: 1, req_id: id }));
        }).catch(() => { setTimeout(go, key.wait); key.wait = Math.min(key.wait * 2, 30000); }); // réseau coupé : on réessaie
      };
      key.go = go; go();
      return () => { key.off = true; this.streams.delete(key.reqId); if (key.subId) this.raw({ forget: key.subId }); };
    }
    resubscribe() { const all = Array.from(this.streams.values()); this.streams.clear(); all.forEach(k => k.go()); }
  }
  const derivs = DERIV_URLS.map(u => new Deriv(u));
  const derivOf = sym => derivs[sym.dv || 0];

  // Nouveau point d'accès d'abord ; si un marché ou la connexion échoue, l'ancien prend le relais pour ce marché seulement
  async function derivHistory(sym, tfId, end, count) {
    const g = DGRAN[tfId] || 86400, first = sym.dv || 0;
    let err, opened = false;
    for (const i of [first, 1 - first]) {
      try { await derivs[i].open(); } catch (e) { err = err || e; continue; }
      opened = true;
      try { const b = await derivHistory1(derivs[i], sym, g, end, count); sym.dv = i; return b; }
      catch (e) { err = e; }
    }
    if (!opened) setNet('deriv', false);
    throw err;
  }
  async function derivHistory1(cx, sym, g, end, count) {
    const m = await cx.req({ ticks_history: sym.deriv, adjust_start_time: 1, count: count || 5000, end: String(end || 'latest'), granularity: g, style: 'candles' });
    return (m.candles || []).map(c => ({ time: c.epoch, open: +c.open, high: +c.high, low: +c.low, close: +c.close, volume: 0 }));
  }

  // ---------- Binance ----------
  const BIN_REST = ['https://data-api.binance.vision', 'https://api.binance.com'];
  const BIN_WS = ['wss://data-stream.binance.vision/ws/', 'wss://stream.binance.com:9443/ws/'];
  const BINT = { '1': '1m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '240': '4h', '1D': '1d', '1W': '1w', '1M': '1M' };
  let binHost = 0;
  async function binHistory(sym, tfId, endMs, limit) {
    let lastErr;
    for (let i = binHost; i < BIN_REST.length; i++) {
      try {
        const u = `${BIN_REST[i]}/api/v3/klines?symbol=${sym.binance}&interval=${BINT[tfId]}&limit=${limit || 1000}${endMs ? '&endTime=' + endMs : ''}`;
        const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status);
        const a = await r.json(); binHost = i; setNet('binance', true);
        return a.map(k => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
      } catch (e) { lastErr = e; }
    }
    setNet('binance', false); FC.logErr && FC.logErr('Binance : ' + (lastErr && lastErr.message || 'indisponible')); throw lastErr || new Error('Binance indisponible');
  }
  function binStream(sym, tfId, cb) {
    let ws, dead = false, tries = 0;
    const go = () => {
      if (dead) return;
      try { ws = new WebSocket(BIN_WS[(binHost + tries) % 2] + sym.binance.toLowerCase() + '@kline_' + BINT[tfId]); } catch (e) { return; }
      ws.onmessage = e => { try { const k = JSON.parse(e.data).k; cb({ time: Math.floor(k.t / 1000), open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v }); } catch (er) { } };
      ws.onclose = () => { if (!dead) { tries++; setTimeout(go, 3000); } };
    };
    go();
    return () => { dead = true; try { ws && ws.close(); } catch (e) { } };
  }

  // ---------- Historique intégré ----------
  const snapCache = new Map();
  async function snapLoad(sym, tfId) {
    const base = ({ '1W': '1D', '1M': '1D' })[tfId] || tfId;
    const key = sym.snap + '_' + base;
    if (!snapCache.has(key)) {
      snapCache.set(key, fetch(`data/${key}.json`).then(r => { if (!r.ok) throw new Error('fichier manquant'); return r.json(); })
        .then(a => a.map(r => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], volume: r[5] })))
        .catch(e => { snapCache.delete(key); throw e; }));
    }
    const bars = await snapCache.get(key);
    return base === tfId ? bars : aggregate(bars, tfById(tfId));
  }

  // ---------- Fichiers importés ----------
  const files = new Map(); // id -> {sym, bars, tfSec}
  function parseCSV(text, name) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) throw new Error('fichier vide');
    const delim = [',', ';', '\t'].map(d => [d, lines[0].split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const out = [];
    const toEpoch = (a, b) => {
      a = a.replace(/["<>]/g, '').trim(); b = (b || '').replace(/["<>]/g, '').trim();
      if (/^\d{9,13}$/.test(a)) { const n = +a; return n > 1e12 ? Math.floor(n / 1000) : n; }
      const m = a.match(/^(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
      const m2 = a.match(/^(\d{1,2})[.\-\/](\d{1,2})[.\-\/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
      let Y, M, D, h = 0, mi = 0, s = 0;
      if (m) { Y = +m[1]; M = +m[2]; D = +m[3]; if (m[4]) { h = +m[4]; mi = +m[5]; s = +(m[6] || 0); } }
      else if (m2) { D = +m2[1]; M = +m2[2]; Y = +m2[3]; if (m2[4]) { h = +m2[4]; mi = +m2[5]; s = +(m2[6] || 0); } }
      else return null;
      const tm = b.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      let used = false;
      if (tm && !(m && m[4]) && !(m2 && m2[4])) { h = +tm[1]; mi = +tm[2]; s = +(tm[3] || 0); used = true; }
      return { t: Date.UTC(Y, M - 1, D, h, mi, s) / 1000, used };
    };
    for (const line of lines) {
      const f = line.split(delim);
      if (f.length < 5) continue;
      const te = toEpoch(f[0], f[1]);
      if (te == null) continue;
      const t = typeof te === 'number' ? te : te.t;
      const start = typeof te === 'number' ? 1 : (te.used ? 2 : 1);
      const n = f.slice(start).map(x => parseFloat(String(x).replace(/["<>]/g, '')));
      if (n.length < 4 || n.slice(0, 4).some(x => !isFinite(x))) continue;
      out.push({ time: t, open: n[0], high: Math.max(n[0], n[1], n[3]), low: Math.min(n[0], n[2], n[3]), close: n[3], volume: isFinite(n[4]) ? n[4] : 0 });
    }
    if (out.length < 10) throw new Error('aucune bougie lisible (il faut date, ouverture, plus haut, plus bas, clôture)');
    out.sort((a, b) => a.time - b.time);
    const dedup = out.filter((b, i) => i === 0 || b.time !== out[i - 1].time);
    const diffs = []; for (let i = 1; i < Math.min(dedup.length, 400); i++) diffs.push(dedup[i].time - dedup[i - 1].time);
    diffs.sort((a, b) => a - b);
    const tfSec = diffs[Math.floor(diffs.length / 2)] || 60;
    const clean = name.replace(/\.(csv|txt)$/i, '').replace(/[^\w\- ]/g, '').slice(0, 24) || 'Fichier';
    const id = 'F_' + clean.replace(/\s+/g, '_').toUpperCase();
    const sym = { id, name: `Fichier importé (${dedup.length} bougies)`, cat: 'Mes fichiers', kind: 'fx', file: true, tfSec };
    files.set(id, { sym, bars: dedup, tfSec });
    if (!SYMBOLS.find(s => s.id === id)) SYMBOLS.push(sym);
    return sym;
  }

  // ---------- API commune ----------
  // Renvoie { bars, source, live, volReal, note, dec, loadMore(beforeTime) }
  async function load(symId, tfId) {
    const sym = bySym(symId);
    if (!sym) throw new Error('marché inconnu');
    if (sym.file) {
      const f = files.get(sym.id); const tf = tfById(tfId);
      if (tf.sec < f.tfSec * 0.9) throw new Error(`ton fichier est en ${Math.round(f.tfSec / 60)} min : choisis une unité égale ou plus grande`);
      const bars = tf.sec <= f.tfSec * 1.1 ? f.bars : aggregate(f.bars, tf);
      return { bars, source: 'Fichier', live: false, volReal: bars.some(b => b.volume > 0), dec: detectDec(bars) };
    }
    if (sym.binance) {
      if (net.binance !== false) {
        try {
          const bars = await binHistory(sym, tfId);
          return { bars, source: 'Binance', live: true, volReal: true, dec: detectDec(bars), loadMore: async before => binHistory(sym, tfId, before * 1000 - 1) };
        } catch (e) { /* bloqué */ }
      }
      throw new Error('offline');
    }
    if (sym.deriv && net.deriv !== false) {
      try {
        const agg = tfId === '1W' || tfId === '1M';
        let bars = await derivHistory(sym, agg ? '1D' : tfId);
        if (agg) bars = aggregate(bars, tfById(tfId));
        return {
          bars, source: 'Deriv', live: true, volReal: false, dec: detectDec(bars),
          loadMore: agg ? null : async before => derivHistory(sym, tfId, before - 1)
        };
      } catch (e) { if (net.deriv !== false && !sym.snap) throw e; }
    }
    if (sym.snap) {
      const bars = await snapLoad(sym, tfId);
      return { bars, source: 'Historique', live: false, volReal: true, dec: 2, note: 'historique intégré jusqu\'au 3 déc. 2026' };
    }
    throw new Error('offline');
  }
  // Mises à jour en direct : cb(bar) avec bar à l'heure de début de bougie
  function subscribe(symId, tfId, cb) {
    const sym = bySym(symId); if (!sym) return () => { };
    if (sym.binance && net.binance) return binStream(sym, tfId, cb);
    if (sym.deriv && net.deriv) {
      const agg = tfId === '1W' || tfId === '1M';
      const tf = tfById(tfId);
      return derivOf(sym).stream({ ticks_history: sym.deriv, adjust_start_time: 1, count: 1, end: 'latest', granularity: DGRAN[agg ? '1D' : tfId], style: 'candles' }, m => {
        if (!m.ohlc) return;
        const o = m.ohlc;
        const t = agg ? FC.bucketOf(+o.open_time, tf) : +o.open_time;
        cb({ time: t, open: +o.open, high: +o.high, low: +o.low, close: +o.close, volume: 0, _agg: agg });
      });
    }
    return () => { };
  }
  // Cotation pour la liste de surveillance : cb({last, prev})
  const quoteCache = new Map();
  function quote(symId, cb) {
    const sym = bySym(symId); if (!sym) return () => { };
    const done = q => { quoteCache.set(symId, Object.assign(quoteCache.get(symId) || {}, q)); cb(quoteCache.get(symId)); };
    if (quoteCache.has(symId)) cb(quoteCache.get(symId));
    let stop = () => { };
    if (sym.file) { const f = files.get(sym.id); const b = f.bars; done({ last: b[b.length - 1].close, prev: b[b.length - 2] ? b[b.length - 2].close : null, dec: detectDec(b) }); return stop; }
    if (sym.binance && net.binance !== false) {
      binHistory(sym, '1D', null, 2).then(b => {
        done({ last: b[b.length - 1].close, prev: b.length > 1 ? b[b.length - 2].close : null, dec: detectDec(b) });
        stop = binStream(sym, '1D', bar => done({ last: bar.close }));
      }).catch(() => done({ off: true }));
      return () => stop();
    }
    if (sym.deriv && net.deriv !== false) {
      derivHistory(sym, '1D', 'latest', 2).then(b => {
        done({ last: b[b.length - 1].close, prev: b.length > 1 ? b[b.length - 2].close : null, dec: detectDec(b) });
        stop = derivOf(sym).stream({ ticks: sym.deriv }, m => { if (m.tick) done({ last: +m.tick.quote }); });
      }).catch(() => {
        if (sym.snap) snapLoad(sym, '1D').then(b => done({ last: b[b.length - 1].close, prev: b[b.length - 2].close, dec: 2, hist: true }));
        else done({ off: true });
      });
      return () => stop();
    }
    if (sym.snap) { snapLoad(sym, '1D').then(b => done({ last: b[b.length - 1].close, prev: b[b.length - 2].close, dec: 2, hist: true })); return stop; }
    done({ off: true });
    return stop;
  }
  function availability(sym) {
    if (sym.file) return 'file';
    if (sym.binance) return net.binance === false ? 'off' : (net.binance ? 'live' : '?');
    if (sym.deriv) {
      if (net.deriv === false) return sym.snap ? 'hist' : 'off';
      return net.deriv ? 'live' : '?';
    }
    return 'off';
  }
  // Teste le réseau au démarrage
  function probe() {
    derivs[0].open().catch(() => derivs[1].open()).catch(() => setNet('deriv', false));
    binHistory(bySym('BTCUSD'), '1D', null, 1).catch(() => { });
  }

  FC.data = { SYMBOLS, CATS, bySym, load, subscribe, quote, parseCSV, availability, probe, net };
})(window.FC);
