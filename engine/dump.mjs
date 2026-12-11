/* Export de l'historique (D1, H4, H1, M15) d'un marché, pour des tests hors ligne. Usage : SYM=frxXAUUSD node engine/dump.mjs → hist-<SYM>.json */
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
const {toBars} = createRequire(import.meta.url)('./core.cjs');
const SYM = process.env.SYM;
const ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
let rid = 0; const wait = new Map();
const req = msg => new Promise(res => { const id = ++rid; wait.set(id, res); ws.send(JSON.stringify({...msg, req_id: id})); setTimeout(() => { if (wait.has(id)) { wait.delete(id); res({error: {code: 'Timeout'}}); } }, 30000); });
ws.onmessage = e => { const m = JSON.parse(e.data); const f = wait.get(m.req_id); if (f) { wait.delete(m.req_id); f(m); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
async function history(tf){
  let end = 'latest', all = [];
  for (let page = 0; page < 40; page++) {
    const m = await req({ticks_history: SYM, count: 5000, end, style: 'candles', granularity: tf});
    if (m.error || !m.candles || !m.candles.length) break;
    const b = toBars(m.candles).filter(x => !all.length || x.t < all[0].t);
    if (!b.length) break;
    all = b.concat(all); end = all[0].t - 1;
  }
  return all.map(b => [b.t, b.o, b.h, b.l, b.c]);
}
const out = {sym: SYM};
for (const [n, tf] of [['D1', 86400], ['H4', 14400], ['H1', 3600], ['M15', 900]]) out[n] = await history(tf);
ws.close();
console.log(SYM, Object.entries(out).filter(([k]) => k !== 'sym').map(([k, v]) => k + ':' + v.length).join(' '));
writeFileSync(`hist-${SYM}.json`, JSON.stringify(out));
