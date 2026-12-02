/* contrôle ponctuel de signaux (hors journal public) */
import {createRequire} from 'node:module';
const {evalSig, toBars} = createRequire(import.meta.url)('./core.cjs');
const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
let rid = 0; const wait = new Map();
const req = m => new Promise(r => { const id = ++rid; wait.set(id, r); ws.send(JSON.stringify({...m, req_id: id})); });
ws.onmessage = e => { const m = JSON.parse(e.data); const f = wait.get(m.req_id); if (f) { wait.delete(m.req_id); f(m); } };
await new Promise(r => ws.onopen = r);
const list = JSON.parse(process.env.SIGS);
const now = Math.floor(Date.now() / 1000);
for (const s of list) {
  const m = await req({ticks_history: s.sym, start: s.t, end: Math.min(s.t + 2 * 86400, now), style: 'candles', granularity: 900, count: 5000});
  const B = toBars(m.candles); const r = evalSig(s, B);
  const hi = Math.max(...B.map(b => b.h)), lo = Math.min(...B.map(b => b.l)), last = B[B.length - 1];
  console.log('RESULT', s.name, JSON.stringify(r), 'plus haut', hi, 'plus bas', lo, 'dernier', last && last.c, new Date(last.t * 1000).toISOString());
}
ws.close();
