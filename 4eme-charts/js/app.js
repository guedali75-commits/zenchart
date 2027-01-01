/* 4eme Charts — application */
(function (FC) {
  'use strict';
  const { $, $$, esc, icon, store, fmtNum } = FC;
  const TYPES = [['candles', 'Bougies'], ['hollow', 'Bougies creuses'], ['bars', 'Barres'], ['heikin', 'Heikin Ashi'], ['line', 'Ligne'], ['area', 'Zone'], ['baseline', 'Ligne de base']];
  const PALETTE = ['#2962ff', '#00bcd4', '#089981', '#4caf50', '#cddc39', '#ffeb3b', '#ff9800', '#f23645', '#e91e63', '#9c27b0', '#673ab7', '#787b86', '#ffffff', '#b2b5be', '#131722', '#795548', '#80deea', '#ffcdd2'];
  const TZS = [['Africa/Lubumbashi', 'Lubumbashi (UTC+2)'], ['Africa/Kinshasa', 'Kinshasa (UTC+1)'], ['UTC', 'UTC'], ['Europe/London', 'Londres'], ['Europe/Paris', 'Paris'], ['America/New_York', 'New York'], ['Asia/Tokyo', 'Tokyo']];
  const LAYOUTS = [['1', 'Un graphique', 1], ['2h', 'Deux côte à côte', 2], ['2v', 'Deux l\'un sous l\'autre', 2], ['4', 'Quatre graphiques', 4]];
  const PRO = ['smc', 'sr', 'signals', 'vwap', 'tpo', 'supertrend', 'vrvp', 'svp', 'pdhl', 'sessions'];

  class App {
    constructor() {
      this.settings = Object.assign({ theme: 'dark', tz: 'Africa/Lubumbashi', grid: true, up: '#089981', dn: '#f23645', magnetCross: false, keep: false, wm: true }, store.get('settings', {}));
      this.alerts = store.get('alerts', []);
      this.drawCache = {}; this.undo = {}; this.redo = {};
      this.tool = FC.toolById('cross'); this.magnet = store.get('magnet', false); this.lockAll = false; this.hideAll = false;
      this.layout = store.get('layout', null) || { mode: '1', views: [{ sym: 'XAUUSD', tf: '15', type: 'candles', inds: [{ id: 'volume' }, { id: 'signals' }] }] };
      if (!store.get('sigAdded', false)) { const v0 = this.layout.views[0]; v0.inds = v0.inds || []; if (!v0.inds.some(i => i.id === 'signals')) v0.inds.push({ id: 'signals' }); store.set('sigAdded', true); }
      this.views = []; this.side = store.get('side', innerWidth > 900 ? 'watch' : null); this.legColl = store.get('legColl', true);
      this.quotes = new Map(); this.qsubs = null;
    }
    init() {
      document.documentElement.dataset.ui = this.settings.theme;
      const pill = $('#modePill');
      const sb = document.createElement('button'); sb.className = 'tb'; sb.id = 'btnSide'; sb.title = 'Liste de surveillance et objets'; sb.innerHTML = icon('list');
      pill.parentNode.insertBefore(sb, pill);
      this.renderTools(); this.renderTFs(); this.bindTop(); this.bindSide(); this.bindKeys();
      this.renderViews();
      FC.data.net.listeners.add(() => { this.updatePill(); if (this.side === 'watch') this.renderSide(); });
      this.updatePill(); this.renderSideState();
      setInterval(() => this.views.forEach(v => v.tickCountdown()), 1000);
      setInterval(() => this.refreshSignals(), 10000);
      $('#boot').remove(); $('#app').hidden = false;
      setTimeout(() => this.views.forEach(v => { try { v.chart.resize(v.box.clientWidth, v.box.clientHeight); } catch (e) { } }), 50);
      this.initPWA();
    }
    // ---------- application installable, notifications ----------
    initPWA() {
      this.installEvt = null; this.ntfyTopic = store.get('ntfy', '');
      addEventListener('beforeinstallprompt', e => { e.preventDefault(); this.installEvt = e; if (this.side === 'info') this.renderSide(); });
      addEventListener('appinstalled', () => { this.installEvt = null; FC.toast('4eme Charts est installée sur ton écran d\'accueil'); if (this.side === 'info') this.renderSide(); });
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(e => FC.logErr('installation hors ligne : ' + e.message));
    }
    get standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
    async ntfyTest(name) {
      name = String(name || '').trim();
      if (!/^[A-Za-z0-9_-]{6,64}$/.test(name)) return FC.toast('Nom de canal : 6 à 64 lettres, chiffres ou tirets, sans espace', 'warn');
      this.ntfyTopic = name; store.set('ntfy', name);
      try {
        const r = await fetch('https://ntfy.sh/' + this.ntfyTopic, { method: 'POST', body: 'Test de 4eme Charts : si tu lis ceci, les alertes arrivent bien sur ton téléphone.', headers: { Title: '4eme Charts : test', Tags: 'white_check_mark' } });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        FC.toast('Test envoyé : il doit arriver dans l\'application ntfy');
      } catch (e) { FC.logErr('ntfy : ' + e.message); FC.toast('Le test n\'est pas parti : ' + e.message, 'warn'); }
    }
    colors() {
      const s = this.settings, L = s.theme === 'light';
      return L ? { bg: '#ffffff', grid: '#f0f3fa', text: '#131722', text2: '#9598a1', line: '#e0e3eb', hover: '#f0f3fa', cross: '#9598a1', label: '#e0e3eb', xlabel: '#131722', acc: '#2962ff', warn: '#f57c00', up: s.up, dn: s.dn }
        : { bg: '#131722', grid: 'rgba(42,46,57,.55)', text: '#d1d4dc', text2: '#787b86', line: '#2a2e39', hover: '#2a2e39', cross: '#9598a1', label: '#363a45', xlabel: '#363a45', acc: '#2962ff', warn: '#ff9800', up: s.up, dn: s.dn };
    }

    // ---------- disposition ----------
    renderViews() {
      this.views.forEach(v => v.destroy()); this.views = [];
      const host = $('#views'), L = LAYOUTS.find(l => l[0] === this.layout.mode) || LAYOUTS[0];
      host.className = 'l' + L[0];
      for (let k = 0; k < L[2]; k++) {
        const st = JSON.parse(JSON.stringify(this.layout.views[k] || this.layout.views[0]));
        if (!FC.data.bySym(st.sym)) st.sym = 'XAUUSD';
        if (!this.layout.views[k]) st.inds = (st.inds || []).map(i => Object.assign({}, i, { uid: undefined }));
        this.views.push(new FC.View(this, host, st));
      }
      this.setActive(this.views[0]);
    }
    saveLayout() { if (!this.views.length) return; this.layout.views = this.views.map(v => v.serialize()).concat(this.layout.views.slice(this.views.length)); store.set('layout', this.layout); }
    setActive(v) {
      if (!v) return; const changed = this.active !== v; this.active = v;
      this.views.forEach(x => x.el.classList.toggle('active', x === v));
      this.syncTop(); if (changed) this.refreshSide();
    }
    onViewLoaded(v) { if (v === this.active) this.syncTop(); this.updatePill(); this.refreshSide(); }
    syncTop() {
      const v = this.active; if (!v) return;
      $('#symLabel').textContent = v.st.sym.replace(/^F_/, '');
      $('#tfLabel').textContent = v.tf.label;
      $$('#tfs button').forEach(b => b.classList.toggle('on', b.dataset.tf === v.st.tf));
    }
    updatePill() {
      const p = $('#modePill'), live = this.views.some(v => v.live), hist = this.views.some(v => v.source === 'Historique');
      p.className = 'pill' + (live ? ' live' : hist ? ' hist' : '');
      p.textContent = live ? 'En direct' : hist ? 'Historique' : FC.data.net.deriv === false ? 'Hors ligne' : 'Connexion…';
      p.title = live ? 'Prix en direct' : 'Les prix en direct ne passent pas. Touche pour en savoir plus.';
    }

    // ---------- barre du haut ----------
    renderTFs() {
      $('#tfs').innerHTML = FC.TFS.map(t => `<button data-tf="${t.id}" title="${t.name}">${t.label}</button>`).join('');
      $('#tfs').onclick = e => { const b = e.target.closest('button'); if (b) this.active.setTF(b.dataset.tf), this.syncTop(); };
    }
    bindTop() {
      $('#btnSymbol').onclick = () => this.openSymbols('');
      $('#btnTfMenu').onclick = e => FC.menu(e.currentTarget, FC.TFS.map(t => ({ label: t.name, id: t.id, on: t.id === this.active.st.tf })), it => { this.active.setTF(it.id); this.syncTop(); });
      $('#btnType').onclick = e => FC.menu(e.currentTarget, TYPES.map(([k, l]) => ({ label: l, k, on: k === this.active.st.type })), it => this.active.setType(it.k));
      $('#btnInd').onclick = () => this.openIndicators();
      $('#btnSignals').onclick = () => { this.side = 'signals'; this.renderSideState(); };
      $('#btnUndo').onclick = () => this.undoAct();
      $('#btnRedo').onclick = () => this.redoAct();
      $('#btnAlert').onclick = () => { const v = this.active, b = v.bars; this.openAlert(v, b.length ? b[b.length - 1].close : 0); };
      $('#btnReplay').onclick = () => { const v = this.active; if (v.full) v.stopReplay(); else { v.startReplayPick(); FC.toast('Touche la bougie de départ sur le graphique'); } };
      $('#btnLayout').onclick = e => FC.menu(e.currentTarget, LAYOUTS.map(l => ({ label: l[1], k: l[0], on: l[0] === this.layout.mode })), it => { this.saveLayout(); this.layout.mode = it.k; store.set('layout', this.layout); this.renderViews(); });
      $('#btnSettings').onclick = () => this.openSettings();
      $('#btnShot').onclick = () => this.shot();
      $('#btnTools').onclick = () => document.body.classList.toggle('tools-open');
      $('#btnFull').onclick = () => { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => FC.toast('Le plein écran n\'est pas permis ici')); } catch (e) { FC.toast('Le plein écran n\'est pas permis ici'); } };
      $('#btnSide').onclick = () => { this.side = this.side ? null : 'watch'; this.renderSideState(); };
      $('#modePill').onclick = () => { this.side = 'info'; this.renderSideState(); };
      $('#csvInput').onchange = e => {
        const f = e.target.files[0]; e.target.value = ''; if (!f) return;
        f.text().then(txt => {
          const sym = FC.data.parseCSV(txt, f.name);
          const v = this.active; const det = FC.TFS.find(t => t.sec >= sym.tfSec * 0.9) || FC.TFS[6];
          v.st.tf = det.id; v.st.sym = sym.id; this.saveLayout(); v.load(); this.syncTop();
          FC.toast(`${f.name} est chargé : ${sym.name.replace('Fichier importé ', '')}`);
        }).catch(err => FC.toast('Lecture impossible : ' + err.message, 'warn', 6000));
      };
    }
    importCSV() { $('#csvInput').click(); }

    // ---------- outils de dessin ----------
    renderTools() {
      $('#tools').innerHTML = FC.TOOLS.map(t => t.sep ? '<span class="tsep"></span>' : `<button data-t="${t.id}" title="${esc(t.name)}${t.key ? ' (Alt+' + t.key.toUpperCase() + ')' : ''}">${icon(t.icon)}</button>`).join('');
      $('#tools').onclick = e => { const b = e.target.closest('button'); if (!b) return; this.setTool(b.dataset.t); const t = FC.toolById(b.dataset.t); if (innerWidth < 760 && t && !t.toggle) document.body.classList.remove('tools-open'); };
      this.syncTools();
    }
    syncTools() {
      $$('#tools button').forEach(b => {
        const id = b.dataset.t;
        b.classList.toggle('on', id === this.tool.id || (id === 'magnet' && this.magnet) || (id === 'lockall' && this.lockAll) || (id === 'hideall' && this.hideAll));
      });
    }
    setTool(id) {
      const t = FC.toolById(id); if (!t) return;
      if (t.toggle) {
        if (id === 'magnet') { this.magnet = !this.magnet; store.set('magnet', this.magnet); FC.toast(this.magnet ? 'Aimant activé : les points collent aux bougies' : 'Aimant désactivé'); }
        if (id === 'lockall') { this.lockAll = !this.lockAll; FC.toast(this.lockAll ? 'Dessins verrouillés' : 'Dessins déverrouillés'); }
        if (id === 'hideall') { this.hideAll = !this.hideAll; this.views.forEach(v => { v.select(null); v.req(); }); }
        this.syncTools(); return;
      }
      if (t.action) {
        const sym = this.active.st.sym, arr = this.drawingsOf(sym);
        if (!arr.length) { FC.toast('Aucun dessin sur ce marché'); return; }
        const m = FC.modal(`<div class="dh">Supprimer les dessins<button data-close>${icon('close')}</button></div><div class="form">Les ${arr.length} dessins de ${esc(sym)} vont être supprimés. Tu pourras revenir en arrière avec Annuler.</div>
          <div class="df"><button class="btn" data-close>Garder</button><button class="btn pri" id="okDel">Supprimer</button></div>`, { small: true });
        $('#okDel', m.el).onclick = () => { const before = JSON.stringify(arr); arr.length = 0; this.commitDrawings(sym, before); this.views.forEach(v => v.select(null)); m.close(); };
        return;
      }
      this.views.forEach(v => v.cancelCreate());
      this.tool = t; this.syncTools();
      this.views.forEach(v => v.box.style.cursor = t.n ? 'crosshair' : (t.id === 'dot' ? 'none' : ''));
      this.views.forEach(v => v.chart.applyOptions({ crosshair: { vertLine: { visible: t.id !== 'arrowcur' }, horzLine: { visible: t.id !== 'arrowcur' } } }));
    }
    toolDone() { if (!this.settings.keep) this.setTool('cross'); }

    // ---------- dessins : stockage et annulation ----------
    drawingsOf(sym) { if (!this.drawCache[sym]) this.drawCache[sym] = store.get('dr.' + sym, []); return this.drawCache[sym]; }
    saveDrawings(sym) { store.set('dr.' + sym, this.drawingsOf(sym)); this.views.forEach(v => { if (v.st.sym === sym) { v.req(); v.renderFloat(); } }); this.refreshSide(); }
    commitDrawings(sym, before) {
      const u = this.undo[sym] = this.undo[sym] || []; u.push(before); if (u.length > 100) u.shift(); this.redo[sym] = [];
      this.saveDrawings(sym);
    }
    restore(sym, json) { const arr = this.drawingsOf(sym); arr.length = 0; JSON.parse(json).forEach(d => arr.push(d)); this.views.forEach(v => { if (v.st.sym === sym) v.select(null); }); this.saveDrawings(sym); }
    undoAct() { const sym = this.active.st.sym, u = this.undo[sym]; if (!u || !u.length) { FC.toast('Rien à annuler'); return; } (this.redo[sym] = this.redo[sym] || []).push(JSON.stringify(this.drawingsOf(sym))); this.restore(sym, u.pop()); }
    redoAct() { const sym = this.active.st.sym, r = this.redo[sym]; if (!r || !r.length) { FC.toast('Rien à rétablir'); return; } (this.undo[sym] = this.undo[sym] || []).push(JSON.stringify(this.drawingsOf(sym))); this.restore(sym, r.pop()); }

    floatAction(v, d, act, btn) {
      const sym = v.st.sym, before = JSON.stringify(this.drawingsOf(sym)), done = () => this.commitDrawings(sym, before);
      if (act === 'color') return this.colorMenu(btn, d.style.color, c => { d.style.color = c; done(); });
      if (act === 'width') return FC.menu(btn, [1, 2, 3, 4].map(w => ({ label: w + ' px', w, on: d.style.width === w })), it => { d.style.width = it.w; done(); });
      if (act === 'dash') return FC.menu(btn, [['Trait plein', 0], ['Tirets', 1], ['Pointillés', 2]].map(([l, k]) => ({ label: l, k, on: (d.style.dash || 0) === k })), it => { d.style.dash = it.k; done(); });
      if (act === 'fill') { d.style.fill = !d.style.fill; return done(); }
      if (act === 'text') return FC.ask('Texte', 'Ton texte', d.style.text, t => { d.style.text = t; done(); });
      if (act === 'alert') return this.openAlert(v, d.pts[0].p);
      if (act === 'settings') return this.editDrawing(v, d);
      if (act === 'lock') { d.locked = !d.locked; return done(); }
      if (act === 'clone') {
        const c = JSON.parse(JSON.stringify(d)); c.id = FC.uid();
        c.pts = c.pts.map(p => ({ t: v.i2t(Math.round(v.t2i(p.t)) + 5), p: p.p })); this.drawingsOf(sym).push(c); done(); v.select(c); return;
      }
      if (act === 'del') v.removeDrawing(d);
    }
    colorMenu(anchor, cur, cb) {
      const mn = $('#menu');
      mn.innerHTML = `<div style="display:grid;grid-template-columns:repeat(6,32px);gap:4px;padding:8px">${PALETTE.map(c => `<button data-c="${c}" title="${c}" style="width:32px;height:32px;border-radius:4px;padding:0;background:${c};border:2px solid ${c === cur ? 'var(--acc)' : 'var(--line)'}"></button>`).join('')}</div>
        <div style="display:flex;align-items:center;gap:8px;padding:4px 10px 8px"><span>Autre</span><input type="color" id="cmIn" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#2962ff'}" style="width:44px;height:30px;padding:2px"></div>`;
      mn.hidden = false;
      const r = anchor.getBoundingClientRect(); mn.style.left = FC.clamp(r.left, 6, innerWidth - 240) + 'px'; mn.style.top = (r.bottom + 260 > innerHeight ? Math.max(6, r.top - 250) : r.bottom + 4) + 'px';
      const close = () => { mn.hidden = true; document.removeEventListener('pointerdown', out, true); };
      const out = e => { if (!mn.contains(e.target)) close(); };
      setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
      $$('[data-c]', mn).forEach(b => b.onclick = () => { close(); cb(b.dataset.c); });
      $('#cmIn', mn).onchange = e => { close(); cb(e.target.value); };
    }
    editDrawing(v, d) {
      const st = d.style, sym = v.st.sym, dec = v.dec != null ? v.dec : 2;
      const isPos = d.type === 'long' || d.type === 'short', isFib = d.type === 'fib' || d.type === 'fibext';
      const lv = isFib ? st.levels.map((l, k) => `<div class="frow"><label><input type="checkbox" data-lv="${k}" ${l.on ? 'checked' : ''}> ${String(l.v).replace('.', ',')}</label><input type="color" data-lc="${k}" value="${l.c}"></div>`).join('') : '';
      const m = FC.modal(`<div class="dh">${esc(FC.drawNames[d.type] || 'Dessin')}<button data-close>${icon('close')}</button></div><div class="db"><div class="form">
        ${isPos ? `<div class="frow"><label for="pE">Entrée</label><input id="pE" type="number" step="any" value="${d.pts[0].p.toFixed(dec)}"></div>
          <div class="frow"><label for="pT">Objectif</label><input id="pT" type="number" step="any" value="${d.pts[1].p.toFixed(dec)}"></div>
          <div class="frow"><label for="pS">Stop</label><input id="pS" type="number" step="any" value="${d.pts[2].p.toFixed(dec)}"></div>` : `
        <div class="frow"><label for="dC">Couleur</label><input id="dC" type="color" value="${/^#[0-9a-f]{6}$/i.test(st.color) ? st.color : '#2962ff'}"></div>
        <div class="frow"><label for="dW">Épaisseur</label><select id="dW">${[1, 2, 3, 4].map(w => `<option ${w === st.width ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
        <div class="frow"><label for="dD">Style du trait</label><select id="dD">${['Trait plein', 'Tirets', 'Pointillés'].map((l, k) => `<option value="${k}" ${k === (st.dash || 0) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`}
        ${['rect', 'ellipse', 'fib', 'fibext', 'channel'].includes(d.type) ? `<div class="frow"><label for="dF">Remplissage</label><input id="dF" type="checkbox" ${st.fill ? 'checked' : ''}></div>` : ''}
        ${['trend', 'rect', 'fib', 'fibext'].includes(d.type) ? `<div class="frow"><label for="dX">Prolonger à droite</label><input id="dX" type="checkbox" ${st.extR ? 'checked' : ''}></div>` : ''}
        ${d.type === 'trend' ? `<div class="frow"><label for="dXL">Prolonger à gauche</label><input id="dXL" type="checkbox" ${st.extL ? 'checked' : ''}></div>` : ''}
        ${['text', 'hline', 'hray', 'rect'].includes(d.type) ? `<div class="frow"><label for="dT">Texte</label><input id="dT" type="text" value="${esc(st.text || '')}"></div>` : ''}
        ${d.type === 'text' ? `<div class="frow"><label for="dS">Taille du texte</label><select id="dS">${[10, 12, 14, 16, 20, 24, 32].map(s => `<option ${s === st.size ? 'selected' : ''}>${s}</option>`).join('')}</select></div>` : ''}
        ${isFib ? '<h5>Niveaux</h5>' + lv : ''}
      </div></div><div class="df"><button class="btn" data-close>Annuler</button><button class="btn pri" id="dOk">OK</button></div>`);
      $('#dOk', m.el).onclick = () => {
        const before = JSON.stringify(this.drawingsOf(sym)), q = id => $('#' + id, m.el);
        if (isPos) { const e = +q('pE').value, t = +q('pT').value, s = +q('pS').value; if ([e, t, s].every(isFinite)) { d.pts[0].p = e; d.pts[1].p = t; d.pts[2].p = s; } }
        else { st.color = q('dC').value; st.width = +q('dW').value; st.dash = +q('dD').value; }
        if (q('dF')) st.fill = q('dF').checked; if (q('dX')) st.extR = q('dX').checked; if (q('dXL')) st.extL = q('dXL').checked;
        if (q('dT')) st.text = q('dT').value; if (q('dS')) st.size = +q('dS').value;
        if (isFib) { $$('[data-lv]', m.el).forEach(c => st.levels[+c.dataset.lv].on = c.checked); $$('[data-lc]', m.el).forEach(c => st.levels[+c.dataset.lc].c = c.value); }
        m.close(); this.commitDrawings(sym, before);
      };
    }

    // ---------- marchés ----------
    openSymbols(initial) {
      let cat = 'Tout';
      const m = FC.modal(`<div class="dh">Rechercher un marché<button data-close>${icon('close')}</button></div>
        <div class="srch"><input id="sIn" type="search" placeholder="Symbole ou nom, par exemple XAUUSD, Boom, Volatility" value="${esc(initial)}" aria-label="Rechercher un marché"></div>
        <div class="chips" id="sCats"></div><div class="db"><ul class="rows" id="sList"></ul></div>
        <div class="df"><button class="btn" id="sCsv">${icon('file')} Importer un fichier CSV</button></div>`);
      const inp = $('#sIn', m.el);
      const cats = ['Tout'].concat(FC.data.CATS.filter(c => c !== 'Mes fichiers' || FC.data.SYMBOLS.some(s => s.cat === c)));
      const draw = () => {
        $('#sCats', m.el).innerHTML = cats.map(c => `<button class="${c === cat ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
        const q = inp.value.trim().toLowerCase();
        const list = FC.data.SYMBOLS.filter(s => (cat === 'Tout' || s.cat === cat) && (!q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)));
        $('#sList', m.el).innerHTML = list.map(s => {
          const a = FC.data.availability(s);
          const badge = a === 'live' ? '<span class="badge live">En direct</span>' : a === 'hist' ? '<span class="badge hist">Historique</span>' : a === 'file' ? '<span class="badge">Fichier</span>' : a === 'off' ? '<span class="badge">Hors ligne ici</span>' : '';
          return `<li data-s="${esc(s.id)}"><div class="main"><b>${esc(s.id.replace(/^F_/, ''))}</b><span>${esc(s.name)} · ${esc(s.cat)}${s.deriv ? ' · Deriv' : s.binance ? ' · Binance' : ''}</span></div>${badge}</li>`;
        }).join('') || '<li><div class="main"><span>Aucun marché ne correspond.</span></div></li>';
      };
      draw(); setTimeout(() => { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }, 30);
      inp.oninput = draw;
      inp.onkeydown = e => { if (e.key === 'Enter') { const f = $('#sList li[data-s]', m.el); if (f) f.click(); } };
      $('#sCats', m.el).onclick = e => { const b = e.target.closest('button'); if (b) { cat = b.dataset.c; draw(); } };
      $('#sList', m.el).onclick = e => { const li = e.target.closest('li[data-s]'); if (!li) return; m.close(); this.active.setSymbol(li.dataset.s); this.syncTop(); };
      $('#sCsv', m.el).onclick = () => { m.close(); this.importCSV(); };
    }

    // ---------- indicateurs ----------
    openIndicators() {
      let cat = 'Pros';
      const cats = ['Pros', 'Tous', 'ICT / SMC', 'Signaux', 'Tendance', 'Volume', 'Profils', 'Niveaux', 'Volatilité', 'Oscillateurs'];
      const m = FC.modal(`<div class="dh">Indicateurs<button data-close>${icon('close')}</button></div>
        <div class="srch"><input id="iIn" type="search" placeholder="Rechercher, par exemple BOS, VWAP, TPO" aria-label="Rechercher un indicateur"></div>
        <div class="chips" id="iCats"></div><div class="db"><ul class="rows" id="iList"></ul></div>`);
      const inp = $('#iIn', m.el);
      const draw = () => {
        $('#iCats', m.el).innerHTML = cats.map(c => `<button class="${c === cat ? 'on' : ''}" data-c="${c}">${c === 'Pros' ? 'Indicateurs des pros' : c}</button>`).join('');
        const q = inp.value.trim().toLowerCase();
        let list = Object.values(FC.IND);
        if (q) list = list.filter(d => d.name.toLowerCase().includes(q) || d.short.toLowerCase().includes(q));
        else if (cat === 'Pros') list = PRO.map(k => FC.IND[k]);
        else if (cat !== 'Tous') list = list.filter(d => d.cat === cat);
        const on = new Set(this.active.inds.map(i => i.id));
        $('#iList', m.el).innerHTML = list.map(d => `<li data-i="${d.id}"><div class="main"><b>${esc(d.name)}</b><span>${esc(d.cat)}${d.pane ? ' · sous le graphique' : ' · sur le graphique'}</span></div>${on.has(d.id) ? '<span class="badge live">Ajouté</span>' : ''}</li>`).join('');
      };
      draw(); setTimeout(() => inp.focus(), 30);
      inp.oninput = draw;
      $('#iCats', m.el).onclick = e => { const b = e.target.closest('button'); if (b) { cat = b.dataset.c; inp.value = ''; draw(); } };
      $('#iList', m.el).onclick = e => { const li = e.target.closest('li[data-i]'); if (!li) return; this.active.addInd(li.dataset.i); FC.toast(FC.IND[li.dataset.i].short + ' ajouté'); draw(); };
    }
    editInd(v, uid) {
      const inst = v.inds.find(i => i.uid === uid); if (!inst) return; const def = FC.IND[inst.id];
      let tab = 'in';
      const m = FC.modal(`<div class="dh">${esc(def.name)}<button data-close>${icon('close')}</button></div>
        <div class="tabs2"><button data-t="in" class="on">Paramètres</button><button data-t="st">Style</button></div>
        <div class="db"><div class="form" id="eIn"></div><div class="form" id="eSt" hidden></div></div>
        <div class="df"><button class="btn" id="eDef">Valeurs par défaut</button><span class="grow"></span><button class="btn" data-close>Annuler</button><button class="btn pri" id="eOk">OK</button></div>`);
      const fill = (p, cols) => {
        $('#eIn', m.el).innerHTML = def.inputs.map(q => {
          const id = 'e_' + q.k, v0 = p[q.k];
          if (q.t === 'bool') return `<div class="frow"><label for="${id}">${esc(q.l)}</label><input id="${id}" type="checkbox" ${v0 ? 'checked' : ''}></div>`;
          if (q.t === 'select') return `<div class="frow"><label for="${id}">${esc(q.l)}</label><select id="${id}">${q.o.map(([k, l]) => `<option value="${k}" ${k === v0 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
          return `<div class="frow"><label for="${id}">${esc(q.l)}</label><input id="${id}" type="number" step="${q.step || 1}" value="${v0}"></div>`;
        }).join('') + (def.volNote ? '<p class="info" style="padding:0">Sur les marchés sans volume publié (forex de Deriv, synthétiques), le volume est estimé avec l\'amplitude de chaque bougie.</p>' : '');
        $('#eSt', m.el).innerHTML = def.plots.map(pl => `<div class="frow"><label for="c_${pl.k}">${esc(pl.l)}</label><span class="pl"><input id="c_${pl.k}" type="color" value="${/^#[0-9a-f]{6}$/i.test(cols[pl.k]) ? cols[pl.k] : '#2962ff'}">${def.custom || pl.type === 'hist' ? '' : `<select id="w_${pl.k}" aria-label="Épaisseur">${[1, 1.5, 2, 3, 4].map(w => `<option value="${w}" ${w === (p['w_' + pl.k] || pl.w) ? 'selected' : ''}>${String(w).replace('.', ',')} px</option>`).join('')}</select>`}</span></div>`).join('') || '<p class="info">Rien à régler ici.</p>';
      };
      fill(inst.p, inst.cols);
      $('.tabs2', m.el).onclick = e => { const b = e.target.closest('button'); if (!b) return; tab = b.dataset.t; $$('.tabs2 button', m.el).forEach(x => x.classList.toggle('on', x === b)); $('#eIn', m.el).hidden = tab !== 'in'; $('#eSt', m.el).hidden = tab !== 'st'; };
      $('#eDef', m.el).onclick = () => fill(FC.indDefaults(inst.id), FC.indColors(inst.id));
      $('#eOk', m.el).onclick = () => {
        const p = Object.assign({}, inst.p), cols = Object.assign({}, inst.cols);
        def.inputs.forEach(q => { const el = $('#e_' + q.k, m.el); if (!el) return; p[q.k] = q.t === 'bool' ? el.checked : q.t === 'select' ? el.value : (isFinite(+el.value) && el.value !== '' ? +el.value : q.d); if (q.min != null && p[q.k] < q.min) p[q.k] = q.min; });
        def.plots.forEach(pl => { const c = $('#c_' + pl.k, m.el), w = $('#w_' + pl.k, m.el); if (c) cols[pl.k] = c.value; if (w) p['w_' + pl.k] = +w.value; });
        m.close(); v.updateInd(uid, p, cols);
      };
    }

    // ---------- alertes ----------
    openAlert(v, price) {
      const dec = v.dec != null ? v.dec : 2;
      const m = FC.modal(`<div class="dh">Créer une alerte<button data-close>${icon('close')}</button></div><div class="form">
        <div class="frow"><span>Marché</span><b>${esc(v.st.sym.replace(/^F_/, ''))}</b></div>
        <div class="frow"><label for="aC">Condition</label><select id="aC"><option value="cross">Le prix croise</option><option value="up">Le prix passe au-dessus de</option><option value="down">Le prix passe en dessous de</option></select></div>
        <div class="frow"><label for="aP">Prix</label><input id="aP" type="number" step="any" value="${(+price).toFixed(dec)}"></div>
        <div class="frow"><label for="aM">Message</label><input id="aM" type="text" placeholder="Optionnel"></div>
        <p class="info" style="padding:0">L'alerte sonne dans 4eme Charts tant que la page est ouverte, en direct ou pendant une relecture.</p>
        </div><div class="df"><button class="btn" data-close>Annuler</button><button class="btn pri" id="aOk">Créer</button></div>`, { small: true });
      $('#aOk', m.el).onclick = () => {
        const p = +$('#aP', m.el).value; if (!isFinite(p)) return;
        this.alerts.push({ id: FC.uid(), sym: v.st.sym, cond: $('#aC', m.el).value, price: p, msg: $('#aM', m.el).value.slice(0, 120), on: true, at: Date.now() });
        this.saveAlerts(); m.close(); FC.toast(`Alerte créée à ${fmtNum(p, dec)}`); FC.beep();
      };
    }
    saveAlerts() { store.set('alerts', this.alerts); this.views.forEach(v => v.req()); this.refreshSide(); }
    checkAlerts(sym, prev, cur) {
      if (!(prev === prev) || !(cur === cur)) return;
      let hit = false;
      this.alerts.forEach(a => {
        if (!a.on || a.sym !== sym) return;
        const up = prev < a.price && cur >= a.price, dn = prev > a.price && cur <= a.price;
        if ((a.cond === 'cross' && (up || dn)) || (a.cond === 'up' && up) || (a.cond === 'down' && dn)) {
          a.on = false; a.hitAt = Date.now(); hit = true;
          FC.toast(`Alerte ${sym.replace(/^F_/, '')} : le prix a ${up ? 'dépassé' : 'cassé'} ${fmtNum(a.price, 2)}${a.msg ? ' · ' + a.msg : ''}`, 'alert', 9000);
        }
      });
      if (hit) { FC.beep(); this.saveAlerts(); }
    }

    // ---------- panneau de droite ----------
    bindSide() {
      $('#side .side-tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'btnSideClose') this.side = null; else this.side = b.dataset.tab; this._sigScan = false; this.renderSideState(); };
      $('#sideRail').onclick = e => { const b = e.target.closest('button'); if (!b) return; this.side = b.dataset.tab; this.renderSideState(); };
    }
    renderSideState() {
      store.set('side', this.side);
      $('#side').classList.toggle('closed', !this.side);
      $$('#side .side-tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === this.side));
      $('#btnSide').classList.toggle('on', !!this.side);
      this.renderSide();
    }
    refreshSide() { clearTimeout(this.sideT); this.sideT = setTimeout(() => this.renderSide(), 60); }
    renderSide() {
      const body = $('#sideBody'); if (!this.side || !this.active) return;
      if (this.side === 'watch') return this.renderWatch(body);
      if (this.side === 'objects') return this.renderObjects(body);
      if (this.side === 'signals') return this.renderSignals(body);
      if (this.side === 'alerts') return this.renderAlerts(body);
      if (this.side === 'info') return this.renderInfo(body);
    }
    renderWatch(body) {
      if (!this.qsubs) { this.qsubs = FC.data.SYMBOLS.map(s => FC.data.quote(s.id, q => { this.quotes.set(s.id, q); this.paintQuote(s.id); if (q.last != null && q._prev != null) this.checkAlerts(s.id, q._prev, q.last); q._prev = q.last; })); }
      const cur = this.active.st.sym;
      let h = '<div class="sh">Liste de surveillance</div><table class="wl"><thead><tr><th>Marché</th><th>Dernier</th><th>Var. %</th></tr></thead><tbody>';
      FC.data.CATS.forEach(c => {
        const list = FC.data.SYMBOLS.filter(s => s.cat === c); if (!list.length) return;
        h += `<tr class="cat"><td colspan="3">${esc(c)}</td></tr>`;
        list.forEach(s => h += `<tr data-s="${esc(s.id)}" class="${s.id === cur ? 'cur' : ''}"><td class="s">${esc(s.id.replace(/^F_/, ''))}<small>${esc(s.name)}</small></td><td data-q="l">—</td><td data-q="c">—</td></tr>`);
      });
      body.innerHTML = h + '</tbody></table>';
      body.querySelector('tbody').onclick = e => { const tr = e.target.closest('tr[data-s]'); if (!tr) return; this.active.setSymbol(tr.dataset.s); this.syncTop(); if (innerWidth < 760) { this.side = null; this.renderSideState(); } };
      FC.data.SYMBOLS.forEach(s => this.paintQuote(s.id));
    }
    paintQuote(id) {
      if (this.side !== 'watch') return;
      const tr = $(`#sideBody tr[data-s="${CSS.escape(id)}"]`); if (!tr) return;
      const q = this.quotes.get(id); if (!q) return;
      const l = $('[data-q=l]', tr), c = $('[data-q=c]', tr);
      if (q.off) { l.textContent = 'hors ligne'; l.style.color = 'var(--ink3)'; c.textContent = ''; return; }
      if (q.last == null) return;
      l.textContent = fmtNum(q.last, q.dec != null ? q.dec : 2) + (q.hist ? '' : ''); l.style.color = '';
      if (q.prev) { const p = (q.last - q.prev) / q.prev * 100; c.textContent = (p >= 0 ? '+' : '') + p.toFixed(2).replace('.', ',') + ' %'; c.className = p >= 0 ? 'upc' : 'dnc'; }
      if (q.hist) l.title = 'Dernière valeur de l\'historique (3 déc. 2026)';
    }
    renderObjects(body) {
      const v = this.active, ds = this.drawingsOf(v.st.sym);
      let h = `<div class="sh">Indicateurs<button id="oAdd">${icon('plus')} Ajouter</button></div><ul class="ol">`;
      h += v.inds.map(i => `<li data-u="${i.uid}" class="${i.vis ? '' : 'dim'}"><span class="n">${esc(FC.IND[i.id].name)}</span><button data-a="eye" title="${i.vis ? 'Masquer' : 'Afficher'}">${icon(i.vis ? 'eye' : 'eyeoff')}</button><button data-a="gear" title="Paramètres">${icon('gear')}</button><button data-a="del" title="Retirer">${icon('trash')}</button></li>`).join('') || '<li class="empty-li">Aucun indicateur.</li>';
      h += `</ul><div class="sh">Dessins sur ${esc(v.st.sym.replace(/^F_/, ''))}<button id="oHide">${this.hideAll ? 'Tout afficher' : 'Tout masquer'}</button></div><ul class="ol">`;
      h += ds.map((d, k) => `<li data-d="${k}" class="${d.hidden ? 'dim' : ''}"><span class="n">${esc(FC.drawNames[d.type] || d.type)}${d.style.text ? ' · ' + esc(d.style.text.slice(0, 18)) : ''}</span><button data-a="eye" title="${d.hidden ? 'Afficher' : 'Masquer'}">${icon(d.hidden ? 'eyeoff' : 'eye')}</button><button data-a="lock" title="${d.locked ? 'Déverrouiller' : 'Verrouiller'}" style="${d.locked ? 'color:var(--acc)' : ''}">${icon('lock')}</button><button data-a="del" title="Supprimer">${icon('trash')}</button></li>`).join('') || '<li class="empty-li">Aucun dessin. Choisis un outil dans la barre de gauche.</li>';
      body.innerHTML = h + '</ul>';
      $('#oAdd', body).onclick = () => this.openIndicators();
      $('#oHide', body).onclick = () => this.setTool('hideall');
      body.onclick = e => {
        const b = e.target.closest('button[data-a]'), li = e.target.closest('li'); if (!li) return;
        if (li.dataset.u) { const u = li.dataset.u; if (!b) return; if (b.dataset.a === 'eye') v.toggleInd(u); if (b.dataset.a === 'gear') this.editInd(v, u); if (b.dataset.a === 'del') v.removeInd(u); return; }
        if (li.dataset.d != null) {
          const d = ds[+li.dataset.d]; if (!d) return; const before = JSON.stringify(ds);
          if (!b) { v.select(d); return; }
          if (b.dataset.a === 'eye') { d.hidden = !d.hidden; this.commitDrawings(v.st.sym, before); }
          if (b.dataset.a === 'lock') { d.locked = !d.locked; this.commitDrawings(v.st.sym, before); }
          if (b.dataset.a === 'del') v.removeDrawing(d);
        }
      };
    }
    // ---------- signaux ----------
    refreshSignals() {
      const net = FC.data.net; if (!net.deriv && !net.binance) return;
      const syms = new Set(this.views.filter(v => v.live && v.inds.some(i => i.id === 'signals')).map(v => v.st.sym));
      if (this.side === 'signals' && this.active.live) syms.add(this.active.st.sym);
      const ko = this._sigKo = this._sigKo || new Map();
      syms.forEach(sym => { if (Date.now() - (ko.get(sym) || 0) < 60000) return; const was = FC.signals.cache.get(sym); FC.signals.get(sym).then(r => { if (r === was) return; this.views.forEach(v => { if (v.st.sym === sym) v.schedCalc(true); }); if (this.side === 'signals') this.renderSide(); }).catch(() => ko.set(sym, Date.now())); });
    }
    renderSignals(body) {
      const v = this.active, sym = v.st.sym;
      if (this._sigScan) return this.renderScan(body);
      const cached = FC.signals.cache.get(sym);
      if (!cached) body.innerHTML = `<div class="sh">Signaux · ${esc(sym.replace(/^F_/, ''))}</div><div class="info">Analyse D1, H1 et M15 en cours…</div>`;
      FC.signals.get(sym).then(r => { if (this.side === 'signals' && !this._sigScan && this.active.st.sym === sym) this.paintSignals(body, r); })
        .catch(() => { if (this.side !== 'signals' || this._sigScan) return; body.innerHTML = `<div class="sh">Signaux · ${esc(sym.replace(/^F_/, ''))}</div><div class="info"><p>Je ne peux pas analyser ce marché ici : il me faut ses bougies D1, H1 et M15, et elles arrivent en direct depuis ${FC.data.bySym(sym) && FC.data.bySym(sym).binance ? 'Binance' : 'Deriv'}. Vérifie ton internet puis recharge la page.</p></div>`; const b = $('#sgGold', body); if (b) b.onclick = () => { this.active.setSymbol('XAUUSD'); this.syncTop(); }; });
    }
    paintSignals(body, r) {
      const v = this.active, sym = v.st.sym, dec = r.dec, f = x => fmtNum(x, dec), n = r.now, st = r.stats;
      const dTxt = n.d === 1 ? 'haussière' : n.d === -1 ? 'baissière' : 'pas claire';
      const sens = n.d === 1 ? 'achat' : 'vente';
      const S = n.struct, open = n.open, bs = n.d === 1 ? 'PDL' : 'PDH';
      const card = s => { const rr = Math.abs(s.tp - s.e) / Math.abs(s.e - s.sl);
        return `<b class="${s.d === 1 ? 'upc' : 'dnc'}">Signal ${s.d === 1 ? 'd\'achat' : 'de vente'} en cours · ${esc(s.src)}</b><table class="wl sigt"><tr><td>Entrée</td><td>${f(s.e)}</td></tr><tr><td>Stop</td><td class="dnc">${f(s.sl)}</td></tr><tr><td>Objectif</td><td class="upc">${f(s.tp)}</td></tr><tr><td>Ratio</td><td>${rr.toFixed(2).replace('.', ',')} pour 1</td></tr><tr><td>Depuis</td><td>${esc(FC.fmtTime(s.t, this.settings.tz))}</td></tr></table>
          <h4>Pourquoi</h4>${s.why.map(w => `<p>${esc(w)}</p>`).join('')}`; };
      const head = open.length ? open.map(card).join('') : `<b>Pas de signal en ce moment</b>${n.d ? '' : '<p>La tendance D1 n\'est pas claire, donc la méthode reste à l\'écart.</p>'}`;
      let detail = '';
      if (n.d) {
        // structure 1H
        const sOpen = open.some(s => s.src !== 'Fibo'), up = n.d === 1;
        // distance du niveau attendu : un niveau loin du prix veut dire que la structure 1H n'a pas encore changé après un gros mouvement
        const far = (p, k) => { if (n.price == null || !n.price) return ''; const pc = Math.abs(p - n.price) / n.price * 100; const t = ` (à ${pc.toFixed(1).replace('.', ',')} % du prix)`; const days = n.atrD ? Math.abs(p - n.price) / n.atrD : 0; if (days < 1.5) return t; const pt = up ? 'sommet' : 'creux'; return `${t}. C'est loin, environ ${days.toFixed(1).replace('.', ',')} fois le mouvement moyen d'une journée : c'est ${k === 'BOS' ? `le dernier ${pt} 1H validé` : `le ${up ? 'sommet' : 'creux'} 1H protégé`}, et le mouvement actuel ne l'a pas encore remplacé. Un signal 1H ne viendra donc pas tout de suite`; };
        let a = '';
        if (sOpen) a = '<p>Un signal 1H est déjà en cours : j\'attends qu\'il se termine.</p>';
        else if (!S.T) a = '<p>Pas encore de structure 1H claire.</p>';
        else if (S.next) a = `<p>${S.pd ? `1. ${S.pd.k} pris à ${f(S.pd.p)} (${esc(FC.fmtTime(S.pd.t, this.settings.tz))}) : c'est fait.` : `1. Le prix doit d'abord prendre le ${bs} à ${f(S.level)}.`}</p><p>2. ${S.next.k} : une bougie 1H doit clôturer ${up ? 'au-dessus de' : 'sous'} ${f(S.next.p)}${far(S.next.p, S.next.k)}.</p>`;
        else a = `<p>${S.pd ? `${S.pd.k} déjà pris à ${f(S.pd.p)}. ` : ''}La structure 1H va dans le sens du Daily. J'attends un repli qui prend la liquidité${S.idm != null ? ` à ${f(S.idm)}` : ''} pour connaître le prochain BOS.</p>`;
        // Fibo
        const L = n.levels; let b = '';
        if (!n.set) b = `<p>Pas encore d'impulsion H1 dans le sens du Daily.</p>`;
        else if (n.stage === 'used') b = `<p>L'impulsion H1 actuelle a déjà servi. J'attends la prochaine.</p>`;
        else {
          b = `<p>Impulsion H1 de ${f(n.set.A)} à ${f(n.set.B)}. ` + (n.stage === 'swept' ? `La liquidité M15 est prise à ${f(n.sweep.lvl)}. J'attends une clôture M15 ${up ? 'au-dessus du dernier sommet' : 'sous le dernier creux'}, tant que le prix reste ${up ? 'sous' : 'au-dessus de'} ${f(L.l382)}.` : n.stage === 'inzone' ? 'Le prix est dans la zone d\'entrée. J\'attends une prise de liquidité M15 puis un changement de caractère.' : `J'attends un repli entre ${f(L.z50)} et ${f(L.sl)}.`) + `</p><p>${n.fpd ? `${n.fpd.k} pris à ${f(n.fpd.p)} dans les dernières 24 h de marché : condition remplie.` : `Il faut aussi la prise du ${bs}${S.level != null ? ` à ${f(S.level)}` : ''}. Sans elle, je ne donne pas le signal.`}</p>
            <table class="wl sigt"><tr><td>Zone 50 %</td><td>${f(L.z50)}</td></tr><tr><td>61,8 %</td><td>${f(L.z618)}</td></tr><tr><td>Stop prévu (88,6 %)</td><td class="dnc">${f(L.sl)}</td></tr><tr><td>Objectif prévu (127,2 %)</td><td class="upc">${f(L.tp)}</td></tr></table>`;
        }
        detail = `<h4>Ce que j'attends en 1H (${sens})</h4>${a}<h4>Ce que j'attends en Fibo (${sens})</h4>${b}`;
      }
      const ctx = `<h4>Contexte</h4><p>Tendance D1 ${dTxt}${n.price != null ? ` · prix ${f(n.price)}` : ''}</p>
        ${n.vwap != null ? `<p>Prix ${n.price >= n.vwap ? 'au-dessus' : 'en dessous'} du VWAP du jour (${f(n.vwap)})${r.volReal ? '' : ', volume estimé'}</p>` : ''}
        ${n.tpo ? `<p>Zone de valeur TPO de la veille : ${f(n.tpo.val)} à ${f(n.tpo.vah)}, POC ${f(n.tpo.poc)}</p>` : ''}
        <p>Supertrend H1 ${n.st === 1 ? 'haussier' : n.st === -1 ? 'baissier' : '—'}</p>`;
      const win = st.n ? Math.round(st.win / st.n * 100) : 0, months = Math.max(1, Math.round((st.to - st.from) / 2629800));
      const hist = r.sigs.slice().reverse().slice(0, 40).map((s, k) => `<tr data-k="${r.sigs.length - 1 - k}"><td>${esc(FC.fmtTime(s.t, this.settings.tz, false))}</td><td class="s ${s.d === 1 ? 'upc' : 'dnc'}">${s.d === 1 ? 'Achat' : 'Vente'}<small>${esc(s.src)}</small></td><td>${f(s.e)}</td><td class="${s.r == null ? '' : s.r > 0 ? 'upc' : 'dnc'}">${s.r == null ? 'en cours' : (s.r >= 0 ? '+' : '') + s.r.toFixed(2).replace('.', ',') + ' R'}</td></tr>`).join('');
      const sg = (x, k = 2) => (x >= 0 ? '+' : '') + x.toFixed(k).replace('.', ','), line = (nm, o) => o.n ? `<p>${nm} : ${o.n} signaux, ${Math.round(o.win / o.n * 100)} % gagnants, ${sg(o.avgR)} R en moyenne.</p>` : `<p>${nm} : aucun signal terminé.</p>`;
      const has = v.inds.some(i => i.id === 'signals');
      body.innerHTML = `<div class="sh">Signaux · ${esc(sym.replace(/^F_/, ''))}<button id="sgScan">Tous les marchés</button></div>
        <div class="info">${head}${detail}${ctx}
          <p><button class="btn ${has ? '' : 'pri'}" id="sgShow">${has ? 'Retirer du graphique' : 'Afficher sur le graphique'}</button></p>
          <h4>Résultats passés de la méthode sur ${esc(sym.replace(/^F_/, ''))}</h4>
          <p>${st.n} signaux terminés en ${months} mois : ${win} % gagnants, ${st.avgR >= 0 ? '+' : ''}${st.avgR.toFixed(2).replace('.', ',')} R en moyenne, ${st.sumR >= 0 ? '+' : ''}${st.sumR.toFixed(1).replace('.', ',')} R au total, pire baisse ${st.dd.toFixed(1).replace('.', ',')} R. Un R est la somme risquée sur un signal.</p>
          ${line('Structure 1H', st.S)}${line('Fibo', st.F)}${line('Écartés, faute de prise du PDH/PDL', st.weak)}
          ${st.n < 30 ? '<p>Moins de 30 signaux : ces chiffres disent peu de chose pour l\'instant.</p>' : ''}
        </div>
        <table class="wl" id="sgHist"><thead><tr><th>Date</th><th>Sens</th><th>Entrée</th><th>Résultat</th></tr></thead><tbody>${hist || '<tr><td colspan="4">Aucun signal sur cette période.</td></tr>'}</tbody></table>
        <div class="info"><h4>À savoir</h4><p>Un signal ne sort que dans le sens du Daily, et seulement après la prise du plus bas de la veille (PDL) pour acheter, ou du plus haut (PDH) pour vendre.</p>
        <p>Structure 1H : PDL ou PDH pris dans les 48 h de marché (week-end non compté), puis BOS ou CHoCH 1H. Stop au-delà du retournement, objectif 2 R, sortie au bout de 10 jours.</p>
        <p>Fibo : PDL ou PDH pris dans les 24 h de marché, impulsion H1, repli 50 à 88,6 %, changement de caractère M15. Stop 88,6 %, objectif 127,2 %, sortie au bout de 5 jours.</p>
        <p>Contrôle sur l'or de 2021 à déc. 2026, après frais : 116 signaux, 53 % gagnants, +0,51 R en moyenne, 6 pertes de suite au pire. Les 136 signaux écartés font +0,02 R. Des entrées au hasard dans le sens du Daily font +0,22 R.</p>
        <p>Attention : j'ai choisi ce filtre en regardant ces mêmes données, donc attends-toi à moins bien en vrai. L'écart avec le hasard est net en 2021-2023, plus faible en 2024-2026.</p>
        <p>J'ai aussi testé 12 filtres de plus (Weekly ou H4 dans le sens, VWAP du jour, Supertrend H1, heures de Londres et New York, taille du stop, achats seuls…). Aucun n'améliore à la fois 2021-2023 et 2024-2026, donc je n'en ajoute aucun.</p>
        <p>Aucun signal n'est garanti. La méthode n'a été testée que sur l'or. Teste-la sur un compte démo avant d'y mettre de l'argent.</p>
        <p>${r.source === 'Historique' ? 'Données : historique de l\'or jusqu\'au 3 déc. 2026.' : `Données : ${esc(r.source)}, relues à chaque clôture de bougie M15, et au moins toutes les 5 minutes.`}</p></div>`;
      $('#sgShow', body).onclick = () => { const i = v.inds.find(x => x.id === 'signals'); if (i) v.removeInd(i.uid); else v.addInd('signals'); this.renderSide(); };
      $('#sgScan', body).onclick = () => { this._sigScan = true; this.renderSide(); };
      $('#sgHist tbody', body).onclick = e => {
        const tr = e.target.closest('tr[data-k]'); if (!tr) return; const s = r.sigs[+tr.dataset.k];
        if (!v.inds.some(i => i.id === 'signals')) v.addInd('signals');
        const i0 = v.t2i(s.t), i1 = s.exitT ? v.t2i(s.exitT) : i0 + 20; v.chart.timeScale().setVisibleLogicalRange({ from: i0 - 60, to: Math.max(i1, i0 + 20) + 30 });
        if (innerWidth < 760) { this.side = null; this.renderSideState(); }
      };
    }
    renderScan(body) {
      const list = FC.data.SYMBOLS.filter(s => !s.file);
      body.innerHTML = `<div class="sh">Signaux · tous les marchés<button id="sgBack">Retour</button></div><table class="wl" id="scanT"><thead><tr><th>Marché</th><th>Aujourd'hui</th></tr></thead><tbody>${list.map(s => `<tr data-s="${esc(s.id)}"><td class="s">${esc(s.id)}<small>${esc(s.name)}</small></td><td data-q>…</td></tr>`).join('')}</tbody></table><div class="info"><p>Même méthode sur chaque marché. Elle n'a été testée que sur l'or : sur les autres marchés, regarde ses résultats passés avant de la suivre.</p></div>`;
      $('#sgBack', body).onclick = () => { this._sigScan = false; this.renderSide(); };
      $('#scanT tbody', body).onclick = e => { const tr = e.target.closest('tr[data-s]'); if (!tr) return; this._sigScan = false; this.active.setSymbol(tr.dataset.s); this.syncTop(); this.renderSide(); };
      const label = r => {
        const n = r.now, dec = r.dec;
        if (n.open.length) { const s = n.open[n.open.length - 1]; return [`${s.d === 1 ? 'Achat' : 'Vente'} ${s.src} en cours à ${fmtNum(s.e, dec)}`, s.d === 1 ? 'upc' : 'dnc']; }
        if (!n.d) return ['Daily pas clair', ''];
        if (n.struct.pd && n.struct.next) return [`${n.struct.pd.k} pris, attente ${n.struct.next.k} 1H (${n.d === 1 ? 'achat' : 'vente'})`, ''];
        if (!n.fpd && !n.struct.pd) return [`Attente du ${n.d === 1 ? 'PDL (achat)' : 'PDH (vente)'}`, ''];
        if (n.stage === 'swept') return [`${n.d === 1 ? 'Achat' : 'Vente'} en préparation`, ''];
        if (n.stage === 'inzone') return [`Zone d'${n.d === 1 ? 'achat' : 'vente'} atteinte`, ''];
        if (n.stage === 'waiting') return [`Attente d'un repli (${n.d === 1 ? 'achat' : 'vente'})`, ''];
        return ['Pas de signal', ''];
      };
      let k = 0; const queue = list.slice();
      const next = () => {
        const s = queue.shift(); if (!s || !this._sigScan || this.side !== 'signals') return;
        FC.signals.get(s.id).then(r => { const c = $(`#scanT tr[data-s="${CSS.escape(s.id)}"] [data-q]`); if (c) { const [t, cl] = label(r); c.textContent = t; c.className = cl; } })
          .catch(() => { const c = $(`#scanT tr[data-s="${CSS.escape(s.id)}"] [data-q]`); if (c) { c.textContent = 'hors ligne ici'; c.style.color = 'var(--ink3)'; } })
          .finally(next);
      };
      for (; k < 3; k++) next();
    }
    renderAlerts(body) {
      const list = this.alerts.slice().reverse();
      body.innerHTML = `<div class="sh">Alertes<button id="alAdd">${icon('plus')} Créer</button></div><ul class="ol">` + (list.map(a => `<li data-a="${a.id}" class="${a.on ? '' : 'dim'}"><span class="n"><b>${esc(a.sym.replace(/^F_/, ''))}</b> ${a.cond === 'up' ? 'au-dessus de' : a.cond === 'down' ? 'en dessous de' : 'croise'} ${fmtNum(a.price, 2)}${a.on ? '' : ' · déclenchée'}${a.msg ? '<br><small>' + esc(a.msg) + '</small>' : ''}</span>${a.on ? '' : `<button data-x="re" title="Réactiver">${icon('replay')}</button>`}<button data-x="del" title="Supprimer">${icon('trash')}</button></li>`).join('') || '<li class="empty-li">Aucune alerte. Tu peux en créer une depuis le bouton Alerte, un clic droit sur le graphique ou une ligne horizontale.</li>') + '</ul>';
      $('#alAdd', body).onclick = () => $('#btnAlert').click();
      body.onclick = e => {
        const b = e.target.closest('button[data-x]'), li = e.target.closest('li[data-a]'); if (!b || !li) return;
        const a = this.alerts.find(x => x.id === li.dataset.a); if (!a) return;
        if (b.dataset.x === 'del') this.alerts = this.alerts.filter(x => x !== a); else a.on = true;
        this.saveAlerts();
      };
    }
    renderInfo(body) {
      const net = FC.data.net;
      const live = net.deriv || net.binance;
      const errs = FC.errs.slice(-12).reverse(), tz = this.settings.tz, perm = typeof Notification === 'undefined' ? 'none' : Notification.permission;
      const inst = this.standalone ? '<p>4eme Charts est installée : tu l\'ouvres depuis son icône.</p>' : this.installEvt ? '<p><button class="btn pri" id="inInstall">Installer 4eme Charts</button></p><p>L\'icône arrive sur ton écran d\'accueil, et l\'application s\'ouvre en plein écran.</p>' : '<p>Dans Chrome, touche le menu ⋮ en haut à droite, puis « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».</p>';
      const topic = this.ntfyTopic;
      body.innerHTML = `<div class="info">
        <h4>Installer sur ton téléphone</h4>${inst}
        <h4>Alertes sur le téléphone</h4>
        <p>1. Installe l'application <b>ntfy</b> depuis le Play Store, touche <b>+</b> et abonne-toi à un canal au nom difficile à deviner.</p>
        <p>2. Écris le même nom ici. Il reste sur cet appareil.</p>
        <p class="ntf"><input id="inTopic" type="text" placeholder="nom du canal" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(topic || '')}"><button class="btn" id="inNtfy">Envoyer un test</button></p>
        <p>3. Ajoute ce nom dans le secret <b>NTFY_TOPIC</b> de ton dépôt GitHub (voir LISEZMOI). Les signaux et leurs résultats arrivent alors même application fermée.</p>
        <p>${perm === 'granted' ? 'Les notifications de cette page sont permises : quand 4eme Charts est ouverte en arrière-plan, un nouveau signal s\'affiche aussi en notification.' : perm === 'denied' ? 'Les notifications de cette page sont bloquées dans les réglages du navigateur.' : perm === 'none' ? '' : '<button class="btn" id="inNotif">Permettre les notifications de cette page</button>'}</p>
        <h4>D'où viennent les prix</h4>
        <p><b>Or, argent, forex, indices US et synthétiques :</b> Deriv, en direct. <b>Crypto :</b> Binance, en direct.</p>
        <p><b>Ici :</b> ${live ? 'les prix en direct arrivent bien.' : 'la connexion au direct ne passe pas. Vérifie ton internet puis recharge la page.'}</p>
        <p><b>Volume :</b> Deriv ne publie pas de volume. Sur ces marchés, le VWAP, les profils de volume, l'OBV et l'A/D utilisent une estimation tirée de l'amplitude des bougies. Le TPO n'a pas besoin du volume.</p>
        <p><b>Tes propres données :</b> tu peux importer un export CSV de MetaTrader 5 (date, heure, ouverture, plus haut, plus bas, clôture, volume). Le fichier reste dans cette page jusqu'à ce que tu la fermes.</p>
        <h4>Raccourcis</h4>
        <p><kbd>Alt+T</kbd> ligne de tendance, <kbd>Alt+H</kbd> ligne horizontale, <kbd>Alt+F</kbd> Fibonacci, <kbd>Alt+R</kbd> rectangle, <kbd>Suppr</kbd> efface le dessin choisi, <kbd>Ctrl+Z</kbd> annule, <kbd>Échap</kbd> revient au curseur, <kbd>/</kbd> ouvre les indicateurs. Tape le nom d'un marché pour le chercher.</p>
        <h4>Sur téléphone</h4>
        <p>Touche un outil, puis touche le graphique pour poser chaque point, ou fais glisser ton doigt. Touche un dessin pour le choisir, puis déplace-le ou ses poignées.</p>
        <h4>Ce qui reste sur cet appareil</h4>
        <p>Tes dessins, alertes, indicateurs et réglages sont gardés dans ce navigateur, sur cet appareil.</p>
        <h4>Journal des erreurs</h4>
        ${errs.length ? `<ul class="errl">${errs.map(e => `<li><small>${esc(FC.fmtTime(e.t / 1000, tz))}${e.n > 1 ? ' · ' + e.n + ' fois' : ''}</small>${esc(e.msg)}</li>`).join('')}</ul><p><button class="btn" id="inCopy">Copier le journal</button></p>` : '<p>Aucune erreur depuis l\'ouverture de la page.</p>'}
        <p style="margin-top:14px">Graphiques : <a href="https://www.tradingview.com/lightweight-charts/" style="color:var(--acc)">TradingView Lightweight Charts</a>, sous licence Apache 2.0.</p>
      </div>`;
      const on = (id, f) => { const b = $('#' + id, body); if (b) b.onclick = f; };
      on('inInstall', async () => { const e = this.installEvt; if (!e) return; e.prompt(); try { await e.userChoice; } catch (er) { } this.installEvt = null; this.renderSide(); });
      on('inNtfy', () => this.ntfyTest($('#inTopic', body).value));
      on('inNotif', async () => { try { await Notification.requestPermission(); } catch (e) { } this.renderSide(); });
      on('inCopy', () => { const t = FC.errs.map(e => `${new Date(e.t).toISOString()} ${e.n > 1 ? '(' + e.n + ' fois) ' : ''}${e.msg}`).join('\n'); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => FC.toast('Journal copié')).catch(() => FC.toast('Copie impossible ici', 'warn')); });
    }

    // ---------- réglages ----------
    openSettings() {
      const s = this.settings;
      const m = FC.modal(`<div class="dh">Paramètres du graphique<button data-close>${icon('close')}</button></div><div class="db"><div class="form">
        <div class="frow"><label for="sT">Thème</label><select id="sT"><option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Sombre</option><option value="light" ${s.theme === 'light' ? 'selected' : ''}>Clair</option></select></div>
        <div class="frow"><label for="sZ">Fuseau horaire</label><select id="sZ">${TZS.map(([k, l]) => `<option value="${k}" ${k === s.tz ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="frow"><label for="sU">Bougie haussière</label><input id="sU" type="color" value="${s.up}"></div>
        <div class="frow"><label for="sD">Bougie baissière</label><input id="sD" type="color" value="${s.dn}"></div>
        <div class="frow"><label for="sG">Grille</label><input id="sG" type="checkbox" ${s.grid ? 'checked' : ''}></div>
        <div class="frow"><label for="sW">Nom du marché en fond</label><input id="sW" type="checkbox" ${s.wm ? 'checked' : ''}></div>
        <div class="frow"><label for="sM">Croix aimantée sur les clôtures</label><input id="sM" type="checkbox" ${s.magnetCross ? 'checked' : ''}></div>
        <div class="frow"><label for="sK">Rester sur l'outil après un dessin</label><input id="sK" type="checkbox" ${s.keep ? 'checked' : ''}></div>
      </div></div><div class="df"><button class="btn" id="sReset">Couleurs par défaut</button><span class="grow"></span><button class="btn" data-close>Annuler</button><button class="btn pri" id="sOk">OK</button></div>`);
      $('#sReset', m.el).onclick = () => { $('#sU', m.el).value = '#089981'; $('#sD', m.el).value = '#f23645'; };
      $('#sOk', m.el).onclick = () => {
        const q = id => $('#' + id, m.el);
        Object.assign(s, { theme: q('sT').value, tz: q('sZ').value, up: q('sU').value, dn: q('sD').value, grid: q('sG').checked, wm: q('sW').checked, magnetCross: q('sM').checked, keep: q('sK').checked });
        store.set('settings', s); document.documentElement.dataset.ui = s.theme;
        this.views.forEach(v => v.applyTheme()); m.close();
      };
    }
    shot() {
      const v = this.active; let url;
      try { url = v.chart.takeScreenshot().toDataURL('image/png'); } catch (e) { FC.toast('Capture impossible ici', 'warn'); return; }
      const name = `4eme-charts-${v.st.sym}-${v.tf.label}.png`;
      FC.modal(`<div class="dh">Capture du graphique<button data-close>${icon('close')}</button></div><div class="db shot" style="padding:12px 16px"><img src="${url}" alt="Capture du graphique ${esc(v.st.sym)}"><p>Sur téléphone, garde le doigt appuyé sur l'image pour l'enregistrer.</p></div>
        <div class="df"><a class="btn pri" href="${url}" download="${esc(name)}" style="display:inline-flex;align-items:center;text-decoration:none">Télécharger</a></div>`);
    }

    // ---------- clavier ----------
    bindKeys() {
      document.addEventListener('keydown', e => {
        if (!$('#modal').hidden) return;
        const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        const v = this.active, k = e.key;
        if (k === 'Escape') { this.views.forEach(x => { x.cancelCreate(); x.select(null); if (x.replayPick) x.stopReplay(true); }); this.setTool('cross'); return; }
        if ((k === 'Delete' || k === 'Backspace') && v.sel) { e.preventDefault(); v.removeDrawing(v.sel); return; }
        if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redoAct() : this.undoAct(); return; }
        if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { e.preventDefault(); this.redoAct(); return; }
        if (e.altKey) { const t = FC.TOOLS.find(x => x.key === e.code.replace('Key', '').toLowerCase()); if (t) { e.preventDefault(); this.setTool(t.id); } return; }
        if (k === '/') { e.preventDefault(); this.openIndicators(); return; }
        if (!e.ctrlKey && !e.metaKey && /^[a-zA-Z]$/.test(k)) { e.preventDefault(); this.openSymbols(k.toUpperCase()); }
      });
    }
  }

  window.addEventListener('DOMContentLoaded', start);
  if (document.readyState !== 'loading') start();
  function start() {
    if (FC.app) return;
    if (!window.LightweightCharts) { const b = $('#boot'); if (b) b.textContent = 'Le moteur graphique n\'a pas pu se charger. Vérifie ta connexion puis recharge la page.'; return; }
    FC.app = new App();
    FC.data.probe();
    FC.app.init();
  }
})(window.FC);
