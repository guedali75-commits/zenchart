/* Analyse ponctuelle d'un marché (lancée à la main) : structure SMC D1/H4/H1/M15, règles BrokenZones et continuation, dernières bougies. */
import {createRequire} from 'node:module';
const {smc, toBars, SYMS, brokenZone, sdzCont} = createRequire(import.meta.url)('./core.cjs');
const SYM = process.env.SYM || '1HZ10V';
const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
let rid = 0; const wait = new Map();
const req = msg => new Promise(res => { const id = ++rid; wait.set(id, res); ws.send(JSON.stringify({...msg, req_id: id})); setTimeout(() => { if (wait.has(id)) { wait.delete(id); res({error: {code: 'Timeout'}}); } }, 20000); });
ws.onmessage = e => { const m = JSON.parse(e.data); const f = wait.get(m.req_id); if (f) { wait.delete(m.req_id); f(m); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
SYMS[SYM] = {dg: 3};
const out = {sym: SYM, now: new Date().toISOString(), tf: {}};
const bars = {};
for (const [name, tf] of [['D1', 86400], ['H4', 14400], ['H1', 3600], ['M15', 900], ['M5', 300]]) {
  const m = await req({ticks_history: SYM, count: 600, end: 'latest', style: 'candles', granularity: tf});
  if (m.error) { out.tf[name] = m.error; continue; }
  bars[name] = toBars(m.candles); const r = smc(bars[name]);
  out.tf[name] = r;
}
out.price = bars.M15.at(-1).c;
out.bz = brokenZone(bars.H4, bars.D1, bars.M15.at(-2).c, bars.M15.at(-1).t);
out.sdb = sdzCont(bars.M15, bars.H4);
const f = b => [new Date(b.t * 1000).toISOString().slice(5, 16), b.o, b.h, b.l, b.c].join(' ');
out.lastD1 = bars.D1.slice(-12).map(f); out.lastH4 = bars.H4.slice(-30).map(f); out.lastH1 = bars.H1.slice(-48).map(f); out.lastM15 = bars.M15.slice(-48).map(f);
console.log('ANALYSE_JSON_START'); console.log(JSON.stringify(out)); console.log('ANALYSE_JSON_END');
if (process.env.DUMP) { console.log('BARS_JSON_START'); console.log(JSON.stringify(Object.fromEntries(Object.entries(bars).map(([k, v]) => [k, v.map(b => [b.t, b.o, b.h, b.l, b.c])])))); console.log('BARS_JSON_END'); }
ws.close();
