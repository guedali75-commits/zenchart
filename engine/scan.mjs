/* ZenChart : émission et suivi des signaux officiels, lancé toutes les 15 minutes par GitHub Actions.
   Mêmes règles que l'Analyse auto du site (engine/core.cjs est généré depuis le code du site).
   Un signal émis est figé ; seul son statut évolue (en attente → en cours → objectif / stop / expiré). */
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
const {smc, makeSetup, evalSig, toBars, SYMS, SIG_LIFE} = createRequire(import.meta.url)('./core.cjs');

const WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const MARKETS = ['frxXAUUSD', 'frxEURUSD', 'frxGBPUSD', 'frxUSDJPY', 'OTC_SPC', 'OTC_NDX', 'OTC_DJI', 'R_10', 'R_75', '1HZ10V', '1HZ75V', 'BOOM1000', 'CRASH1000', 'R_25', 'stpRNG', 'cryBTCUSD'];
const TFS = [['D1', 86400], ['H4', 14400], ['H1', 3600], ['M15', 900]];
const FILE = new URL('../data/signals.json', import.meta.url);
const FINAL = ['tp', 'be', 'sl', 'expired', 'closed'];

const ws = new WebSocket(WS_URL);
let rid = 0; const wait = new Map();
const req = msg => new Promise(res => { const id = ++rid; wait.set(id, res); ws.send(JSON.stringify({...msg, req_id: id})); setTimeout(() => { if (wait.has(id)) { wait.delete(id); res({error: {code: 'Timeout'}}); } }, 20000); });
ws.onmessage = e => { const m = JSON.parse(e.data); const f = wait.get(m.req_id); if (f) { wait.delete(m.req_id); f(m); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

const names = {};
const act = await req({active_symbols: 'brief'});
for (const s of act.active_symbols || []) {
  const code = s.underlying_symbol || s.symbol, pip = +s.pip_size || 0.01;
  SYMS[code] = {dg: Math.max(0, Math.round(-Math.log10(pip)))}; names[code] = s.underlying_symbol_name || s.display_name || code;
}

const db = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {signals: []};
const before = JSON.stringify(db.signals);
const now = Math.floor(Date.now() / 1000);

/* 1. suivi des signaux en cours */
for (const s of db.signals) {
  if (s.final) continue;
  const m = await req({ticks_history: s.sym, start: s.t, end: Math.min(s.t + (s.life || SIG_LIFE), now), style: 'candles', granularity: 900, count: 5000});
  if (m.error) continue;
  s.res = evalSig(s, toBars(m.candles));
  s.res.r = Math.round(s.res.r * 100) / 100;
  if (FINAL.includes(s.res.st)) s.final = true;
}

/* 2. nouveaux signaux (un seul actif par marché) */
for (const sym of MARKETS) {
  if (!SYMS[sym]) continue;
  const R = {};
  for (const [name, tf] of TFS) {
    const m = await req({ticks_history: sym, count: 600, end: 'latest', style: 'candles', granularity: tf});
    if (!m.error) { const bars = toBars(m.candles), r = smc(bars); if (r) R[name] = r; if (name === 'H4' || name === 'D1' || name === 'M15') { R._b = R._b || {}; R._b[name] = bars; } }
  }
  const st = makeSetup(sym, R);
  console.log(sym.padEnd(10), Object.keys(R).join(','), '→', st.dir ? st.txt : st.short || st.txt);
  if (!st.dir || !R.M15) continue;
  if (db.signals.some(s => s.sym === sym && !s.final && (s.rule || '') === st.rule)) { console.log('   déjà un signal actif de cette règle'); continue; }  /* un seul signal actif par marché et par règle */
  db.signals.push({id: `${sym}:${R.M15.last.t}`, sym, name: names[sym] || sym, dir: st.dir, e: st.e, sl: st.sl, tp: st.tp, tp1: st.tp1, ext: st.ext, rr: Math.round(st.rr * 100) / 100,
    rule: st.rule || '', life: st.life || SIG_LIFE, be: st.be || 0, txt: st.txt, why: st.why, inval: st.inval, t: R.M15.last.t, issued: now, res: {st: 'pending', r: 0}});
}

ws.close();

/* 3. notifications sur le téléphone (application ntfy, canal zenchart-signaux-871b69) */
const TOPIC = 'zenchart-signaux-871b69', SITE = 'https://guedali75-commits.github.io/zenchart/app.html';
const MSG = {pending: ['Nouveau signal', 'chart_with_upwards_trend', 4], open: ['Ordre déclenché', 'zap', 4], tp1: ['TP1 atteint · stop remonté à l’entrée', 'white_check_mark', 3],
  tp: ['Objectif atteint ✓', 'trophy', 4], be: ['TP1 pris, reste sorti à l’entrée', 'white_check_mark', 3], sl: ['Stop touché ✗', 'x', 3], expired: ['Non déclenché (expiré)', 'hourglass', 2], closed: ['Fin de validité', 'hourglass', 2]};
for (const s of db.signals) {
  const st = s.res ? (s.res.st === 'open' && s.res.hit1 ? 'tp1' : s.res.st) : 'pending';
  if (s.n === st || !MSG[st]) continue;
  const [what, tag, prio] = MSG[st], r = s.res && s.res.r ? ` · ${s.res.r >= 0 ? '+' : ''}${s.res.r}R` : '';
  try {
    await fetch('https://ntfy.sh', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({topic: TOPIC, title: `${s.name} : ${what}${['tp', 'be', 'sl', 'closed'].includes(st) ? r : ''}`, message: `${s.txt}\n${st === 'pending' ? s.why : s.inval}`, tags: [tag], priority: prio, click: SITE})});
    s.n = st;
  } catch (e) { console.log('notification impossible', e.message); }
}
db.signals = db.signals.slice(-500);
if (JSON.stringify(db.signals) !== before) {
  const fin = db.signals.filter(s => ['tp', 'be', 'sl', 'closed'].includes(s.res && s.res.st));
  db.stats = {n: db.signals.length, done: fin.length, wins: fin.filter(s => s.res.r > 0).length, sumR: Math.round(fin.reduce((a, s) => a + s.res.r, 0) * 100) / 100};
  db.updated = now;
  writeFileSync(FILE, JSON.stringify(db, null, 1));
  console.log('signaux mis à jour :', db.stats);
} else console.log('aucun changement');
