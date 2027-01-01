/* 4eme Charts : surveille les signaux de tous les marchés et les envoie sur le téléphone (application ntfy).
   Lancé par GitHub Actions (.github/workflows/4eme-signaux.yml) toutes les 15 minutes, même quand l'application est fermée.
   Il utilise exactement le code de l'application (js/*.js) : mêmes règles, mêmes données Deriv et Binance.
   Fichier d'état : data/4eme-signaux.json (signaux déjà envoyés, pour ne rien envoyer deux fois). */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../', import.meta.url);
const STATE = process.env.STATE ? new URL('file://' + process.env.STATE) : new URL('data/4eme-signaux.json', ROOT);
const SITE = process.env.SITE || '';
const ONLY = (process.env.MARKETS || '').split(',').map(s => s.trim()).filter(Boolean);
// le canal vient du secret GitHub NTFY_TOPIC : il ne doit jamais être écrit dans ce dépôt, qui est public
const topic = (process.env.NTFY_TOPIC || '').trim();
if (!/^[A-Za-z0-9_-]{6,64}$/.test(topic)) { console.log('secret NTFY_TOPIC manquant ou invalide : rien à envoyer'); process.exit(0); }

// ---------- le code de l'application, dans un faux navigateur ----------
const mem = new Map();
const w = {
  console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, URL, Promise, Map, Set, Intl,
  fetch: (...a) => fetch(...a), WebSocket: globalThis.WebSocket,
  localStorage: { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
  document: { hidden: true, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() { }, remove() { } }, appendChild() { }, remove() { } }), body: { appendChild() { } } },
  navigator: {}, addEventListener() { }, innerWidth: 1200, innerHeight: 800,
};
w.window = w; w.self = w; vm.createContext(w);
for (const f of ['util', 'data', 'ind', 'signals', 'smc']) vm.runInContext(readFileSync(new URL(`js/${f}.js`, ROOT), 'utf8'), w, { filename: f + '.js' });
const FC = w.FC; FC.toast = () => { }; FC.beep = () => { }; FC.notify = () => { };

// ---------- état ----------
const first = !existsSync(STATE);
const db = first ? { sent: {} } : JSON.parse(readFileSync(STATE, 'utf8'));
const before = JSON.stringify(db.sent);
const now = +process.env.NOW || Date.now() / 1000; // NOW : seulement pour les essais
const markets = FC.data.SYMBOLS.filter(s => !s.file && (!ONLY.length || ONLY.includes(s.id)));
const fmt = (x, d) => FC.fmtNum(x, d), sg = r => `${r >= 0 ? '+' : ''}${r.toFixed(2).replace('.', ',')} R`;
const when = t => new Intl.DateTimeFormat('fr-FR', { timeZone: process.env.TZ_USER || 'Africa/Lubumbashi', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(t * 1000));
const out = [];
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('trop long')), ms))]);

for (const sym of markets) {
  let r; FC.data.net.deriv = null; FC.data.net.binance = null; // une coupure sur un marché ne bloque pas les suivants
  try { r = await withTimeout(FC.signals.get(sym.id, true), 120000); }
  catch (e) { console.log(sym.id.padEnd(10), 'pas de données :', e.message); continue; }
  const dec = r.dec;
  for (const s of r.sigs) {
    const id = sym.id + '|' + s.id, prev = db.sent[id]; // avec le marché : deux marchés peuvent donner un signal à la même heure
    const head = `${sym.id} : ${s.d === 1 ? 'achat' : 'vente'} ${s.src}`;
    if (!prev && s.status === 'en cours' && (!first || now - s.t < 6 * 3600) && now - s.t < 2 * 86400) {
      out.push({ title: `Nouveau signal · ${head}`, tags: [s.d === 1 ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend'], priority: 4,
        message: `Entrée ${fmt(s.e, dec)} · Stop ${fmt(s.sl, dec)} · Objectif ${fmt(s.tp, dec)}\n${when(s.t)}\n${s.why.join('\n')}\nAucun signal n'est garanti.`, id, set: { st: 'en cours', t: s.t } });
    } else if (!prev) db.sent[id] = { st: s.status, t: s.t }; // déjà ancien : on le note sans l'envoyer
    else if (prev.st === 'en cours' && s.status === 'fini') {
      const how = s.how === 'objectif' ? 'Objectif atteint' : s.how === 'stop' ? 'Stop touché' : 'Fin du délai';
      out.push({ title: `${how} · ${head} · ${sg(s.r)}`, tags: [s.r > 0 ? 'white_check_mark' : 'x'], priority: 3, message: `Entrée ${fmt(s.e, dec)}, sortie ${fmt(s.exit, dec)} (${when(s.exitT)}).`, id, set: { st: 'fini', t: s.t, r: Math.round(s.r * 100) / 100 } });
    }
  }
  const o = r.now.open[r.now.open.length - 1];
  console.log(sym.id.padEnd(10), r.source, `${r.sigs.length} signaux`, o ? `en cours : ${o.d === 1 ? 'achat' : 'vente'} ${o.src} à ${fmt(o.e, dec)}` : 'aucun en cours');
}

// ---------- envoi sur ntfy ----------
// un signal n'est noté « envoyé » que si ntfy a répondu oui ; sinon il repart au prochain passage
let ok = 0;
for (const { id, set, ...n } of out) {
  try {
    const res = await fetch('https://ntfy.sh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ topic }, n, SITE ? { click: SITE } : {})) });
    if (!res.ok) throw new Error('réponse ' + res.status);
    db.sent[id] = set; ok++; console.log('envoyé :', n.title);
  } catch (e) { console.log('envoi impossible, nouvel essai au prochain passage :', n.title, e.message); }
}
// garder les 1500 derniers
const keys = Object.keys(db.sent).sort((a, b) => db.sent[a].t - db.sent[b].t); for (const k of keys.slice(0, Math.max(0, keys.length - 1500))) delete db.sent[k];
if (JSON.stringify(db.sent) !== before || first) {
  db.updated = Math.floor(now);
  mkdirSync(new URL('.', STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(db));
  console.log('état mis à jour,', ok, 'notification(s) sur', out.length);
} else console.log('rien de nouveau');
process.exit(0);
