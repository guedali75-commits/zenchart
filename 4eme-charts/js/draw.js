/* 4eme Charts — outils de dessin : définitions, rendu et détection du clic */
(function (FC) {
  'use strict';
  const FIB_LEVELS = () => [
    { v: 0, c: '#787b86', on: true }, { v: 0.236, c: '#f23645', on: true }, { v: 0.382, c: '#ff9800', on: true }, { v: 0.5, c: '#4caf50', on: true },
    { v: 0.618, c: '#089981', on: true }, { v: 0.705, c: '#00897b', on: false }, { v: 0.786, c: '#00bcd4', on: true }, { v: 0.886, c: '#2196f3', on: false },
    { v: 1, c: '#787b86', on: true }, { v: 1.272, c: '#7e57c2', on: false }, { v: 1.618, c: '#2962ff', on: true }, { v: 2.618, c: '#f23645', on: false }
  ];
  const FIBEXT_LEVELS = () => [
    { v: 0, c: '#787b86', on: true }, { v: 0.618, c: '#ff9800', on: true }, { v: 1, c: '#089981', on: true }, { v: 1.272, c: '#00bcd4', on: true },
    { v: 1.618, c: '#2962ff', on: true }, { v: 2, c: '#7e57c2', on: false }, { v: 2.618, c: '#f23645', on: true }
  ];
  // n = nombre de points à poser (-1 = trait libre)
  const TOOLS = [
    { id: 'cross', name: 'Curseur en croix', icon: 'cross', cursor: true },
    { id: 'dot', name: 'Curseur point', icon: 'dot', cursor: true },
    { id: 'arrowcur', name: 'Flèche', icon: 'arrowcur', cursor: true },
    { sep: 1 },
    { id: 'trend', name: 'Ligne de tendance', icon: 'trend', n: 2, key: 't' },
    { id: 'ray', name: 'Rayon', icon: 'ray', n: 2 },
    { id: 'extline', name: 'Ligne prolongée', icon: 'extline', n: 2 },
    { id: 'hline', name: 'Ligne horizontale', icon: 'hline', n: 1, key: 'h' },
    { id: 'hray', name: 'Rayon horizontal', icon: 'hray', n: 1, key: 'j' },
    { id: 'vline', name: 'Ligne verticale', icon: 'vline', n: 1, key: 'v' },
    { id: 'channel', name: 'Canal parallèle', icon: 'channel', n: 3 },
    { sep: 1 },
    { id: 'fib', name: 'Retracement de Fibonacci', icon: 'fib', n: 2, key: 'f' },
    { id: 'fibext', name: 'Extension de Fibonacci', icon: 'fibext', n: 3 },
    { sep: 1 },
    { id: 'rect', name: 'Rectangle', icon: 'rect', n: 2, key: 'r' },
    { id: 'ellipse', name: 'Cercle / ellipse', icon: 'ellipse', n: 2 },
    { id: 'arrow', name: 'Flèche', icon: 'arrow', n: 2 },
    { id: 'brush', name: 'Pinceau', icon: 'brush', n: -1 },
    { id: 'text', name: 'Texte', icon: 'text', n: 1 },
    { sep: 1 },
    { id: 'long', name: 'Position acheteuse', icon: 'long', n: 1 },
    { id: 'short', name: 'Position vendeuse', icon: 'short', n: 1 },
    { id: 'measure', name: 'Mesure prix et durée', icon: 'measure', n: 2 },
    { id: 'avwap', name: 'VWAP ancré', icon: 'avwap', n: 1 },
    { sep: 1 },
    { id: 'magnet', name: 'Mode aimant (colle aux bougies)', icon: 'magnet', toggle: true },
    { id: 'lockall', name: 'Verrouiller tous les dessins', icon: 'lock', toggle: true },
    { id: 'hideall', name: 'Masquer tous les dessins', icon: 'eyeoff', toggle: true },
    { id: 'trashall', name: 'Supprimer tous les dessins', icon: 'trash', action: true }
  ];
  const toolById = id => TOOLS.find(t => t.id === id);
  const NAMES = Object.fromEntries(TOOLS.filter(t => t.n).map(t => [t.id, t.name]));

  function defaults(type, theme) {
    const s = { color: '#2962ff', width: 2, dash: 0, fill: true, text: '', size: 14, extL: false, extR: false };
    if (type === 'hline' || type === 'hray') s.color = '#ff9800';
    if (type === 'vline') s.color = '#787b86';
    if (type === 'rect') { s.color = '#9c27b0'; s.width = 1; }
    if (type === 'ellipse') { s.color = '#00bcd4'; s.width = 1; }
    if (type === 'fib') { s.color = '#787b86'; s.width = 1; s.levels = FIB_LEVELS(); s.extR = false; }
    if (type === 'fibext') { s.color = '#787b86'; s.width = 1; s.levels = FIBEXT_LEVELS(); }
    if (type === 'brush') { s.color = '#e91e63'; s.width = 2; }
    if (type === 'text') { s.color = theme === 'light' ? '#131722' : '#d1d4dc'; s.size = 14; }
    if (type === 'measure') { s.color = '#2962ff'; s.width = 1; }
    if (type === 'avwap') { s.color = '#ff9800'; s.width = 2; }
    if (type === 'channel') { s.color = '#2962ff'; s.width = 1; }
    if (type === 'long' || type === 'short') { s.width = 1; s.qty = 1; }
    return s;
  }

  // ---------- géométrie ----------
  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
    let t = L ? ((px - x1) * dx + (py - y1) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  function extendLine(x1, y1, x2, y2, w, h, left, right) {
    const dx = x2 - x1, dy = y2 - y1; if (!dx && !dy) return [x1, y1, x2, y2];
    const big = (w + h) * 4 / Math.hypot(dx, dy);
    return [left ? x1 - dx * big : x1, left ? y1 - dy * big : y1, right ? x2 + dx * big : x2, right ? y2 + dy * big : y2];
  }
  function setStroke(c, st, w) { c.strokeStyle = st.color; c.lineWidth = w || st.width; c.setLineDash(st.dash === 1 ? [6, 4] : st.dash === 2 ? [2, 3] : []); }
  function label(c, text, x, y, bg, fg, align) {
    c.font = '11px Inter,sans-serif'; const w = c.measureText(text).width + 10, h = 18;
    let lx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    c.fillStyle = bg; c.beginPath(); c.roundRect ? c.roundRect(lx, y - h / 2, w, h, 3) : c.rect(lx, y - h / 2, w, h); c.fill();
    c.fillStyle = fg; c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(text, lx + 5, y + 0.5);
  }
  function handle(c, x, y, g) { c.setLineDash([]); c.fillStyle = g.bg; c.strokeStyle = g.acc; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 5, 0, Math.PI * 2); c.fill(); c.stroke(); }

  // Points écran d'un dessin
  const P = (g, pt) => ({ x: g.x(pt.t), y: g.y(pt.p) });

  function posGeom(g, d) {
    const e = P(g, d.pts[0]), x1 = g.x(d.pts[1].t), yt = g.y(d.pts[1].p), ys = g.y(d.pts[2].p);
    return { x0: e.x, x1, ye: e.y, yt, ys };
  }

  // Liste des poignées : [{k,x,y}]
  function handles(g, d) {
    const pts = d.pts.map(p => P(g, p));
    switch (d.type) {
      case 'hline': return [{ k: 0, x: Math.min(g.w - 30, Math.max(30, pts[0].x)), y: pts[0].y }];
      case 'vline': return [{ k: 0, x: pts[0].x, y: g.h / 2 }];
      case 'long': case 'short': { const q = posGeom(g, d); return [{ k: 0, x: q.x0, y: q.ye }, { k: 1, x: q.x0, y: q.yt }, { k: 2, x: q.x0, y: q.ys }, { k: 3, x: q.x1, y: q.ye }]; }
      case 'brush': return [];
      case 'rect': case 'measure': {
        const [a, b] = pts; return [{ k: 0, x: a.x, y: a.y }, { k: 1, x: b.x, y: b.y }, { k: 'c01', x: a.x, y: b.y }, { k: 'c10', x: b.x, y: a.y }];
      }
      default: return pts.map((p, k) => ({ k, x: p.x, y: p.y }));
    }
  }

  // ---------- rendu ----------
  function paint(g, d, sel) {
    const c = g.ctx, st = d.style; const pts = d.pts.map(p => P(g, p));
    c.save();
    switch (d.type) {
      case 'trend': case 'ray': case 'extline': case 'arrow': {
        const [a, b] = pts; if (!b) break;
        const L = d.type === 'extline' || st.extL, R = d.type === 'ray' || d.type === 'extline' || st.extR;
        const [x1, y1, x2, y2] = extendLine(a.x, a.y, b.x, b.y, g.w, g.h, L, R);
        setStroke(c, st); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
        if (d.type === 'arrow') {
          const ang = Math.atan2(b.y - a.y, b.x - a.x), s = 10 + st.width * 2; c.setLineDash([]); c.fillStyle = st.color; c.beginPath();
          c.moveTo(b.x, b.y); c.lineTo(b.x - s * Math.cos(ang - 0.4), b.y - s * Math.sin(ang - 0.4)); c.lineTo(b.x - s * Math.cos(ang + 0.4), b.y - s * Math.sin(ang + 0.4)); c.closePath(); c.fill();
        }
        if (sel && d.type === 'trend') {
          const dp = d.pts[1].p - d.pts[0].p, pct = dp / d.pts[0].p * 100;
          label(c, `${dp >= 0 ? '+' : ''}${g.fmt(dp)} (${pct.toFixed(2).replace('.', ',')} %) · ${g.bars(d.pts[0].t, d.pts[1].t)} bougies`, b.x + 8, b.y, g.pane2, g.ink);
        }
        break;
      }
      case 'hline': case 'hray': {
        const p = pts[0]; setStroke(c, st); c.beginPath(); c.moveTo(d.type === 'hray' ? p.x : 0, p.y); c.lineTo(g.w, p.y); c.stroke();
        label(c, g.fmt(d.pts[0].p), g.w - 2, p.y, st.color, '#fff', 'right');
        if (st.text) { c.font = '12px Inter,sans-serif'; c.fillStyle = st.color; c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText(st.text, (d.type === 'hray' ? p.x : 0) + 6, p.y - 3); }
        break;
      }
      case 'vline': {
        const p = pts[0]; setStroke(c, st); c.beginPath(); c.moveTo(p.x, 0); c.lineTo(p.x, g.h); c.stroke();
        label(c, FC.fmtTime(d.pts[0].t, g.tz), p.x, g.h - 12, st.color, '#fff', 'center');
        break;
      }
      case 'channel': {
        const [a, b, e] = pts; if (!b) break;
        const off = e ? e.y - (a.y + (b.y - a.y) * ((e.x - a.x) / ((b.x - a.x) || 1))) : 0;
        if (st.fill && e) { c.fillStyle = FC.hexA(st.color, 0.08); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(b.x, b.y + off); c.lineTo(a.x, a.y + off); c.closePath(); c.fill(); }
        setStroke(c, st); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        if (e) { c.beginPath(); c.moveTo(a.x, a.y + off); c.lineTo(b.x, b.y + off); c.stroke(); c.setLineDash([4, 4]); c.globalAlpha = 0.6; c.beginPath(); c.moveTo(a.x, a.y + off / 2); c.lineTo(b.x, b.y + off / 2); c.stroke(); }
        break;
      }
      case 'rect': {
        const [a, b] = pts; if (!b) break;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        const xr = st.extR ? g.w : x + w;
        if (st.fill) { c.fillStyle = FC.hexA(st.color, 0.15); c.fillRect(x, y, xr - x, h); }
        setStroke(c, st); c.strokeRect(x + .5, y + .5, xr - x, h);
        if (st.text) { c.font = '12px Inter,sans-serif'; c.fillStyle = st.color; c.textAlign = 'left'; c.textBaseline = 'top'; c.fillText(st.text, x + 5, y + 4); }
        break;
      }
      case 'ellipse': {
        const [a, b] = pts; if (!b) break;
        c.beginPath(); c.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 1, Math.abs(b.y - a.y) / 2 || 1, 0, 0, Math.PI * 2);
        if (st.fill) { c.fillStyle = FC.hexA(st.color, 0.12); c.fill(); }
        setStroke(c, st); c.stroke();
        break;
      }
      case 'fib': case 'fibext': {
        const ext = d.type === 'fibext'; const [a, b, e] = pts; if (!b) break;
        let base, span, xL, xR;
        if (ext) { if (!e) { setStroke(c, st); c.setLineDash([4, 4]); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); break; } base = d.pts[2].p; span = d.pts[1].p - d.pts[0].p; xL = Math.min(b.x, e.x); xR = Math.max(e.x, b.x) + 60; }
        else { base = d.pts[1].p; span = d.pts[0].p - d.pts[1].p; xL = Math.min(a.x, b.x); xR = Math.max(a.x, b.x); }
        if (st.extR) xR = g.w;
        const lv = (st.levels || []).filter(l => l.on).sort((x, y) => x.v - y.v);
        let prevY = null, prevC = null;
        c.font = '11px Inter,sans-serif'; c.textBaseline = 'bottom';
        lv.forEach(l => {
          const price = ext ? base + span * l.v : base + span * l.v; const y = g.y(price);
          if (st.fill && prevY != null) { c.fillStyle = FC.hexA(prevC, 0.08); c.fillRect(xL, Math.min(prevY, y), xR - xL, Math.abs(y - prevY)); }
          c.strokeStyle = l.c; c.lineWidth = st.width; c.setLineDash([]); c.beginPath(); c.moveTo(xL, y); c.lineTo(xR, y); c.stroke();
          c.fillStyle = l.c; c.textAlign = 'right'; c.fillText(`${String(l.v).replace('.', ',')} (${g.fmt(price)})`, xL - 4, y + 6);
          prevY = y; prevC = l.c;
        });
        c.strokeStyle = FC.hexA(st.color, 0.7); c.setLineDash([4, 4]); c.lineWidth = 1; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); if (e) c.lineTo(e.x, e.y); c.stroke();
        break;
      }
      case 'brush': {
        if (pts.length < 2) break; setStroke(c, st); c.lineJoin = 'round'; c.lineCap = 'round'; c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y); c.stroke();
        break;
      }
      case 'text': {
        const p = pts[0]; c.font = `${st.size}px Inter,sans-serif`; c.fillStyle = st.color; c.textAlign = 'left'; c.textBaseline = 'top';
        const lines = String(st.text || 'Texte').split('\n'); lines.forEach((ln, i) => c.fillText(ln, p.x, p.y + i * st.size * 1.25));
        if (sel) { const w = Math.max(...lines.map(l => c.measureText(l).width)); c.strokeStyle = g.acc; c.setLineDash([3, 3]); c.lineWidth = 1; c.strokeRect(p.x - 3, p.y - 3, w + 6, lines.length * st.size * 1.25 + 4); }
        break;
      }
      case 'long': case 'short': {
        const q = posGeom(g, d); const xa = Math.min(q.x0, q.x1), xb = Math.max(q.x0, q.x1), w = xb - xa;
        c.fillStyle = FC.hexA(g.up, 0.22); c.fillRect(xa, Math.min(q.ye, q.yt), w, Math.abs(q.yt - q.ye));
        c.fillStyle = FC.hexA(g.dn, 0.22); c.fillRect(xa, Math.min(q.ye, q.ys), w, Math.abs(q.ys - q.ye));
        c.strokeStyle = g.ink3; c.lineWidth = 1; c.setLineDash([]); c.beginPath(); c.moveTo(xa, q.ye); c.lineTo(xb, q.ye); c.stroke();
        if (sel) {
          const e = d.pts[0].p, tp = d.pts[1].p, sl = d.pts[2].p; const rr = Math.abs(tp - e) / (Math.abs(e - sl) || 1e-9);
          const pc = v => (v / e * 100).toFixed(2).replace('.', ',');
          label(c, `Objectif : ${g.fmt(tp)} (${tp - e >= 0 ? '+' : ''}${g.fmt(tp - e)}, ${pc(tp - e)} %)`, xa + w / 2, q.yt + (q.yt < q.ye ? -12 : 12), g.up, '#fff', 'center');
          label(c, `Stop : ${g.fmt(sl)} (${g.fmt(sl - e)}, ${pc(sl - e)} %)`, xa + w / 2, q.ys + (q.ys > q.ye ? 12 : -12), g.dn, '#fff', 'center');
          label(c, `${d.type === 'long' ? 'Achat' : 'Vente'} à ${g.fmt(e)} · ratio ${rr.toFixed(2).replace('.', ',')}`, xa + w / 2, q.ye, g.pane2, g.ink, 'center');
        }
        break;
      }
      case 'measure': {
        const [a, b] = pts; if (!b) break;
        const up = d.pts[1].p >= d.pts[0].p, col = up ? g.acc : g.dn;
        c.fillStyle = FC.hexA(col, 0.15); c.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        c.strokeStyle = col; c.lineWidth = 1; c.setLineDash([]); c.beginPath(); c.moveTo((a.x + b.x) / 2, a.y); c.lineTo((a.x + b.x) / 2, b.y); c.moveTo(a.x, (a.y + b.y) / 2); c.lineTo(b.x, (a.y + b.y) / 2); c.stroke();
        const dp = d.pts[1].p - d.pts[0].p, pct = dp / d.pts[0].p * 100, nb = g.bars(d.pts[0].t, d.pts[1].t);
        label(c, `${dp >= 0 ? '+' : ''}${g.fmt(dp)} (${pct.toFixed(2).replace('.', ',')} %) · ${nb} bougies · ${FC.fmtDur(d.pts[1].t - d.pts[0].t)}`, (a.x + b.x) / 2, up ? Math.min(a.y, b.y) - 14 : Math.max(a.y, b.y) + 14, col, '#fff', 'center');
        break;
      }
      case 'avwap': {
        const p = pts[0]; const arr = g.avwap(d.pts[0].t);
        if (arr) { setStroke(c, st); c.beginPath(); let started = false; for (let i = Math.max(arr.i0, Math.floor(g.from) - 1); i <= Math.min(arr.v.length - 1, Math.ceil(g.to) + 1); i++) { const v = arr.v[i]; if (!(v === v)) continue; const x = g.xi(i), y = g.y(v); started ? c.lineTo(x, y) : c.moveTo(x, y); started = true; } c.stroke(); }
        c.fillStyle = st.color; c.beginPath(); c.arc(p.x, p.y, 4, 0, Math.PI * 2); c.fill();
        break;
      }
    }
    c.restore();
    if (sel) handles(g, d).forEach(h => handle(c, h.x, h.y, g));
  }

  // ---------- détection ----------
  function hit(g, d, px, py) {
    const tol = g.touch ? 12 : 6;
    for (const h of handles(g, d)) if (Math.hypot(px - h.x, py - h.y) <= tol + 3) return { part: 'h', k: h.k };
    const pts = d.pts.map(p => P(g, p)), st = d.style;
    switch (d.type) {
      case 'trend': case 'ray': case 'extline': case 'arrow': {
        const [a, b] = pts; const L = d.type === 'extline' || st.extL, R = d.type === 'ray' || d.type === 'extline' || st.extR;
        const [x1, y1, x2, y2] = extendLine(a.x, a.y, b.x, b.y, g.w, g.h, L, R); return distSeg(px, py, x1, y1, x2, y2) <= tol ? { part: 'body' } : null;
      }
      case 'hline': return Math.abs(py - pts[0].y) <= tol ? { part: 'body' } : null;
      case 'hray': return Math.abs(py - pts[0].y) <= tol && px >= pts[0].x - tol ? { part: 'body' } : null;
      case 'vline': return Math.abs(px - pts[0].x) <= tol ? { part: 'body' } : null;
      case 'channel': {
        const [a, b, e] = pts; if (!e) return null; const off = e.y - (a.y + (b.y - a.y) * ((e.x - a.x) / ((b.x - a.x) || 1)));
        const inside = (() => { const t = (px - a.x) / ((b.x - a.x) || 1); if (t < 0 || t > 1) return false; const y0 = a.y + (b.y - a.y) * t; return (py - y0) * (py - y0 - off) <= 0; })();
        return inside || distSeg(px, py, a.x, a.y, b.x, b.y) <= tol || distSeg(px, py, a.x, a.y + off, b.x, b.y + off) <= tol ? { part: 'body' } : null;
      }
      case 'rect': case 'measure': {
        const [a, b] = pts; const x0 = Math.min(a.x, b.x), x1 = d.type === 'rect' && st.extR ? g.w : Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
        const inR = px >= x0 - tol && px <= x1 + tol && py >= y0 - tol && py <= y1 + tol;
        if (!inR) return null; if (st.fill || d.type === 'measure') return { part: 'body' };
        return (Math.abs(px - x0) <= tol || Math.abs(px - x1) <= tol || Math.abs(py - y0) <= tol || Math.abs(py - y1) <= tol) ? { part: 'body' } : null;
      }
      case 'ellipse': {
        const [a, b] = pts; const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, rx = Math.abs(b.x - a.x) / 2 || 1, ry = Math.abs(b.y - a.y) / 2 || 1;
        const v = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2; return (st.fill ? v <= 1.05 : Math.abs(Math.sqrt(v) - 1) * Math.min(rx, ry) <= tol) ? { part: 'body' } : null;
      }
      case 'fib': case 'fibext': {
        const [a, b, e] = pts; const ext = d.type === 'fibext'; if (ext && !e) return null;
        const xL = ext ? Math.min(b.x, e.x) : Math.min(a.x, b.x), xR = st.extR ? g.w : (ext ? Math.max(e.x, b.x) + 60 : Math.max(a.x, b.x));
        if (px < xL - tol || px > xR + tol) return null;
        const base = ext ? d.pts[2].p : d.pts[1].p, span = ext ? d.pts[1].p - d.pts[0].p : d.pts[0].p - d.pts[1].p;
        const ys = (st.levels || []).filter(l => l.on).map(l => g.y(base + span * l.v));
        const lo = Math.min(...ys), hi = Math.max(...ys); return py >= lo - tol && py <= hi + tol ? { part: 'body' } : null;
      }
      case 'brush': { for (let i = 1; i < pts.length; i++) if (distSeg(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= tol) return { part: 'body' }; return null; }
      case 'text': { const p = pts[0]; g.ctx.font = `${st.size}px Inter,sans-serif`; const lines = String(st.text || 'Texte').split('\n'); const w = Math.max(...lines.map(l => g.ctx.measureText(l).width)); return px >= p.x - 4 && px <= p.x + w + 4 && py >= p.y - 4 && py <= p.y + lines.length * st.size * 1.25 + 4 ? { part: 'body' } : null; }
      case 'long': case 'short': { const q = posGeom(g, d); const xa = Math.min(q.x0, q.x1), xb = Math.max(q.x0, q.x1), ya = Math.min(q.yt, q.ys), yb = Math.max(q.yt, q.ys); return px >= xa && px <= xb && py >= ya && py <= yb ? { part: 'body' } : null; }
      case 'avwap': { const p = pts[0]; if (Math.hypot(px - p.x, py - p.y) <= tol + 2) return { part: 'body' }; const arr = g.avwap(d.pts[0].t); if (!arr) return null; const i = Math.round(g.x2i(px)); const v = arr.v[i]; return v === v && Math.abs(g.y(v) - py) <= tol ? { part: 'body' } : null; }
    }
    return null;
  }

  // Déplace une poignée. pt = {t,p} déjà converti (aimant compris)
  function moveHandle(d, k, pt) {
    if (d.type === 'long' || d.type === 'short') {
      if (k === 0) { const dp = pt.p - d.pts[0].p; d.pts[0] = { t: pt.t, p: pt.p }; d.pts[1].p += dp; d.pts[2].p += dp; }
      else if (k === 1) d.pts[1].p = pt.p;
      else if (k === 2) d.pts[2].p = pt.p;
      else if (k === 3) { d.pts[1].t = pt.t; d.pts[2].t = pt.t; }
      return;
    }
    if (k === 'c01') { d.pts[0].t = pt.t; d.pts[1].p = pt.p; return; }
    if (k === 'c10') { d.pts[1].t = pt.t; d.pts[0].p = pt.p; return; }
    if (d.type === 'hline') { d.pts[0].p = pt.p; return; }
    if (d.type === 'vline') { d.pts[0].t = pt.t; return; }
    d.pts[k] = { t: pt.t, p: pt.p };
  }

  FC.TOOLS = TOOLS; FC.toolById = toolById; FC.drawNames = NAMES;
  FC.draw = { defaults, paint, hit, handles, moveHandle, FIB_LEVELS, FIBEXT_LEVELS };
})(window.FC);
