/* 4eme Charts — utilitaires communs */
window.FC = window.FC || {};
(function (FC) {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (id, cls) => `<svg${cls ? ` class="${cls}"` : ''}><use href="#i-${id}"/></svg>`;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const store = {
    get(k, d) { try { const v = localStorage.getItem('4c.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('4c.' + k, JSON.stringify(v)); } catch (e) { } },
    del(k) { try { localStorage.removeItem('4c.' + k); } catch (e) { } }
  };

  // Unités de temps
  const TFS = [
    { id: '1', label: '1m', name: '1 minute', sec: 60 },
    { id: '5', label: '5m', name: '5 minutes', sec: 300 },
    { id: '15', label: '15m', name: '15 minutes', sec: 900 },
    { id: '30', label: '30m', name: '30 minutes', sec: 1800 },
    { id: '60', label: '1H', name: '1 heure', sec: 3600 },
    { id: '240', label: '4H', name: '4 heures', sec: 14400 },
    { id: '1D', label: '1J', name: '1 jour', sec: 86400 },
    { id: '1W', label: '1S', name: '1 semaine', sec: 604800 },
    { id: '1M', label: '1M', name: '1 mois', sec: 2592000 }
  ];
  const tfById = id => TFS.find(t => t.id === id) || TFS[2];

  // Agrégation vers une unité supérieure. bars: [{time,open,high,low,close,volume}]
  function bucketOf(t, tf) {
    if (tf.id === '1W') return Math.floor((t + 3 * 3600 - 4 * 86400) / 604800) * 604800 + 4 * 86400;
    if (tf.id === '1M') { const d = new Date((t + 3 * 3600) * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
    if (tf.id === '1D') return Math.floor((t + 3 * 3600) / 86400) * 86400;
    return Math.floor(t / tf.sec) * tf.sec;
  }
  function aggregate(bars, tf, keepFirstTime) {
    const out = [];
    let cur = null, key = null;
    for (const b of bars) {
      const k = bucketOf(b.time, tf);
      if (k !== key) {
        if (cur) out.push(cur);
        key = k;
        cur = { time: keepFirstTime ? b.time : k, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 };
      } else {
        if (b.high > cur.high) cur.high = b.high;
        if (b.low < cur.low) cur.low = b.low;
        cur.close = b.close; cur.volume += b.volume || 0;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  // Fuseaux horaires et décalages (mis en cache par heure)
  const offCache = new Map();
  function tzOffset(tz, t) { // minutes à ajouter à l'UTC
    if (!tz || tz === 'UTC') return 0;
    const h = Math.floor(t / 3600), key = tz + h;
    let v = offCache.get(key);
    if (v !== undefined) return v;
    try {
      const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(h * 3600000));
      const g = n => +p.find(x => x.type === n).value;
      const loc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
      v = Math.round((loc - h * 3600000) / 60000);
    } catch (e) { v = 0; }
    if (offCache.size > 20000) offCache.clear();
    offCache.set(key, v);
    return v;
  }
  const localSec = (tz, t) => t + tzOffset(tz, t) * 60; // secondes "heure locale" exprimées en UTC
  // Journée de trading : forex/métaux/indices = 17h New York, le reste = minuit UTC
  function dayKey(t, kind) {
    if (kind === 'fx') return Math.floor((localSec('America/New_York', t) + 7 * 3600) / 86400);
    return Math.floor(t / 86400);
  }
  function weekKey(t, kind) { return Math.floor((dayKey(t, kind) - 4) / 7); }
  function monthKey(t, kind) { const d = new Date(dayKey(t, kind) * 86400000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }

  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const pad = n => String(n).padStart(2, '0');
  function fmtTime(t, tz, withTime = true) {
    const d = new Date(localSec(tz, t) * 1000);
    const s = `${JOURS[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
    return withTime ? s + ` ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : s;
  }
  function fmtDur(sec) {
    sec = Math.abs(Math.round(sec));
    const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
    if (d) return `${d} j ${h ? h + ' h' : ''}`.trim();
    if (h) return `${h} h ${m ? m + ' min' : ''}`.trim();
    return `${m} min`;
  }
  function fmtNum(v, dec) {
    if (v == null || !isFinite(v)) return '—';
    return Number(v).toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function fmtVol(v) {
    if (v == null || !isFinite(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(2).replace('.', ',') + ' Md';
    if (a >= 1e6) return (v / 1e6).toFixed(2).replace('.', ',') + ' M';
    if (a >= 1e3) return (v / 1e3).toFixed(2).replace('.', ',') + ' k';
    return String(Math.round(v));
  }
  function detectDec(bars) {
    let d = 0;
    for (let i = Math.max(0, bars.length - 300); i < bars.length; i++) {
      for (const v of [bars[i].open, bars[i].close, bars[i].high, bars[i].low]) {
        const s = String(v); const p = s.indexOf('.');
        if (p >= 0) d = Math.max(d, Math.min(6, s.length - p - 1));
      }
    }
    return d;
  }
  const hexA = (hex, a) => {
    if (!hex) return `rgba(128,128,128,${a})`;
    if (hex.startsWith('rgba')) return hex;
    if (hex.startsWith('rgb(')) return hex.replace('rgb(', 'rgba(').replace(')', `,${a})`);
    let h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
  };

  function toast(msg, kind, ms) {
    const box = $('#toasts'); if (!box) return;
    const d = document.createElement('div');
    d.className = 'toast' + (kind ? ' ' + kind : '');
    d.textContent = msg;
    box.appendChild(d);
    setTimeout(() => d.remove(), ms || 3800);
  }
  let actx = null;
  function beep() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(actx.destination);
      o.start(); o.stop(actx.currentTime + 0.25);
    } catch (e) { }
  }

  // Petite boîte de dialogue intégrée (pas d'alert/prompt dans la fenêtre de test)
  function modal(html, opts = {}) {
    const m = $('#modal'), d = $('.dlg', m);
    d.className = 'dlg' + (opts.small ? ' sm' : '');
    d.innerHTML = html;
    m.hidden = false;
    const close = () => { m.hidden = true; d.innerHTML = ''; opts.onClose && opts.onClose(); document.removeEventListener('keydown', key, true); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', key, true);
    m.onpointerdown = e => { if (e.target === m) close(); };
    $$('[data-close]', d).forEach(b => b.onclick = close);
    return { el: d, close };
  }
  function ask(title, label, value, cb) {
    const m = modal(`<div class="dh">${esc(title)}<button data-close>${icon('close')}</button></div>
      <div class="form"><textarea id="askIn" rows="3" aria-label="${esc(label)}" placeholder="${esc(label)}">${esc(value || '')}</textarea></div>
      <div class="df"><button class="btn" data-close>Annuler</button><button class="btn pri" id="askOk">OK</button></div>`, { small: true });
    const inp = $('#askIn', m.el); setTimeout(() => inp.focus(), 30);
    $('#askOk', m.el).onclick = () => { const v = inp.value; m.close(); cb(v); };
  }
  function menu(anchor, items, onPick) {
    const mn = $('#menu');
    mn.innerHTML = items.map((it, i) => it.h ? `<div class="mh">${esc(it.h)}</div>` : it.sep ? '<div class="ms"></div>' :
      `<button data-i="${i}" class="${it.on ? 'on' : ''}">${it.icon ? icon(it.icon) : ''}<span>${esc(it.label)}</span></button>`).join('');
    mn.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = mn.offsetWidth, h = mn.offsetHeight;
    mn.style.left = clamp(r.left, 6, innerWidth - w - 6) + 'px';
    mn.style.top = (r.bottom + h + 6 > innerHeight ? Math.max(6, r.top - h - 4) : r.bottom + 4) + 'px';
    const close = () => { mn.hidden = true; document.removeEventListener('pointerdown', out, true); };
    const out = e => { if (!mn.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
    $$('button', mn).forEach(b => b.onclick = () => { close(); onPick(items[+b.dataset.i]); });
  }

  // journal des erreurs : visible dans l'onglet Données et aide, pour savoir ce qui coince sans ouvrir la console
  const errs = [];
  function logErr(msg) {
    msg = String(msg || '').slice(0, 300); if (!msg) return;
    const last = errs[errs.length - 1]; if (last && last.msg === msg) { last.n++; last.t = Date.now(); return; }
    errs.push({ t: Date.now(), msg, n: 1 }); if (errs.length > 40) errs.shift();
  }
  if (typeof addEventListener === 'function') {
    addEventListener('error', e => logErr(`${e.message || 'erreur'}${e.filename ? ' (' + String(e.filename).split('/').pop().replace(/\?.*$/, '') + ':' + e.lineno + ')' : ''}`));
    addEventListener('unhandledrejection', e => logErr('promesse rejetée : ' + (e.reason && e.reason.message || e.reason)));
  }
  // notification du système (téléphone ou ordinateur) quand la page est en arrière-plan
  async function notify(title, body) {
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden) return;
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      const o = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: title };
      if (reg) reg.showNotification(title, o); else new Notification(title, o);
    } catch (e) { logErr('notification : ' + e.message); }
  }
  Object.assign(FC, { errs, logErr, notify });
  Object.assign(FC, { $, $$, esc, icon, uid, clamp, store, TFS, tfById, aggregate, bucketOf, tzOffset, localSec, dayKey, weekKey, monthKey, fmtTime, fmtDur, fmtNum, fmtVol, detectDec, hexA, toast, beep, modal, ask, menu, pad, MOIS });
})(window.FC);
