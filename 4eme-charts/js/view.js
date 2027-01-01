/* 4eme Charts — un graphique (une case de la disposition) */
(function (FC) {
  'use strict';
  const { $, $$, esc, icon, fmtNum, fmtVol } = FC;
  const LW = window.LightweightCharts;

  class Layer {
    constructor(view) {
      this.v = view;
      const mk = z => ({ zOrder: () => z, renderer: () => ({ draw: t => t.useMediaCoordinateSpace(s => { try { this.v.paint(s.context, s.mediaSize, z); } catch (e) { console.error(e); } }) }) });
      this.pv = [mk('bottom'), mk('top')];
    }
    attached(p) { this.req = p.requestUpdate; }
    detached() { this.req = null; }
    paneViews() { return this.pv; }
    updateAllViews() { }
  }

  function heikin(b) {
    const o = []; let po = null, pc = null;
    for (const x of b) {
      const c = (x.open + x.high + x.low + x.close) / 4, op = po == null ? (x.open + x.close) / 2 : (po + pc) / 2;
      o.push({ time: x.time, open: op, high: Math.max(x.high, op, c), low: Math.min(x.low, op, c), close: c }); po = op; pc = c;
    }
    return o;
  }

  class View {
    constructor(app, host, st) {
      this.app = app;
      this.st = Object.assign({ sym: 'XAUUSD', tf: '15', type: 'candles', inds: [], scale: 0 }, st || {});
      this.bars = []; this.inds = []; this.sel = null; this.creating = null; this.drag = null; this.grab = false;
      this.el = document.createElement('div'); this.el.className = 'view'; host.appendChild(this.el);
      this.el.innerHTML = `<div class="chart"><div class="wm"></div><div class="legend"></div><div class="plegs"></div>
        <div class="scalebtns"><button data-s="2" title="Échelle en pourcentage">%</button><button data-s="1" title="Échelle logarithmique">log</button><button data-s="auto" title="Ajuster l'échelle automatiquement">auto</button></div>
        <button class="golast" title="Aller à la dernière bougie" hidden>${icon('hide')}</button>
        <div class="fbar-host"></div><div class="empty" hidden><div></div></div></div><div class="replaybar" hidden></div>`;
      this.box = $('.chart', this.el); this.leg = $('.legend', this.box); this.plegs = $('.plegs', this.box);
      this.measure = document.createElement('canvas').getContext('2d');
      this.layer = new Layer(this);
      this.createChart();
      this.bindUI();
      this.bindPointer();
      this.st.inds.forEach(s => this.addInd(s.id, s.p, s.cols, s.vis, s.uid, true));
      this.load();
    }
    get sym() { return FC.data.bySym(this.st.sym) || FC.data.SYMBOLS[0]; }
    get tf() { return FC.tfById(this.st.tf); }
    req() { this.layer.req && this.layer.req(); }

    // ---------- graphique ----------
    chartOpts() {
      const th = this.app.colors(), s = this.app.settings, tz = s.tz;
      return {
        autoSize: true,
        layout: { background: { type: 'solid', color: th.bg }, textColor: th.text, fontFamily: 'Inter, system-ui, sans-serif', fontSize: 11, panes: { separatorColor: th.line, separatorHoverColor: th.hover, enableResize: true } },
        grid: { vertLines: { color: th.grid, visible: s.grid }, horzLines: { color: th.grid, visible: s.grid } },
        crosshair: { mode: s.magnetCross ? 1 : 0, vertLine: { color: th.cross, labelBackgroundColor: th.label }, horzLine: { color: th.cross, labelBackgroundColor: th.label } },
        rightPriceScale: { borderColor: th.line, scaleMargins: { top: 0.08, bottom: 0.08 } },
        timeScale: { borderColor: th.line, timeVisible: true, secondsVisible: false, rightOffset: 10, barSpacing: 7, minBarSpacing: 0.4,
          tickMarkFormatter: (t, type) => { const d = new Date(FC.localSec(tz, t) * 1000); return type === 0 ? String(d.getUTCFullYear()) : type === 1 ? FC.MOIS[d.getUTCMonth()] : type === 2 ? String(d.getUTCDate()) : `${FC.pad(d.getUTCHours())}:${FC.pad(d.getUTCMinutes())}`; } },
        localization: { locale: 'fr-FR', timeFormatter: t => FC.fmtTime(t, tz, this.tf.sec < 86400) },
        handleScale: { axisPressedMouseMove: { time: true, price: true } }
      };
    }
    createChart() {
      this.chart = LW.createChart(this.box, this.chartOpts());
      const ts = this.chart.timeScale();
      ts.subscribeVisibleLogicalRangeChange(r => { this.req(); this.onRange(r); });
      this.chart.subscribeCrosshairMove(p => { this.cross = p && p.point ? p : null; this.schedLegend(); });
      this.chart.subscribeClick(p => this.onChartClick(p));
    }
    applyTheme() {
      this.chart.applyOptions(this.chartOpts());
      this.makeMain(true);
      this.inds.forEach(i => this.styleInd(i));
      this.renderWM(); this.renderLegend(); this.req();
    }
    mainData(b) {
      const t = this.st.type;
      if (t === 'line' || t === 'area' || t === 'baseline') return b.map(x => ({ time: x.time, value: x.close }));
      if (t === 'heikin') return heikin(b);
      return b.map(x => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close }));
    }
    makeMain(keepData) {
      const th = this.app.colors(), t = this.st.type, dec = this.dec != null ? this.dec : 2;
      if (this.main) { try { this.chart.removeSeries(this.main); } catch (e) { } this.main = null; }
      const pf = { type: 'price', precision: dec, minMove: Math.pow(10, -dec) };
      const base = { priceFormat: pf, priceLineVisible: true, lastValueVisible: true, priceLineColor: th.text2 };
      let def, o;
      if (t === 'bars') { def = LW.BarSeries; o = { upColor: th.up, downColor: th.dn, thinBars: false }; }
      else if (t === 'line') { def = LW.LineSeries; o = { color: th.acc, lineWidth: 2 }; }
      else if (t === 'area') { def = LW.AreaSeries; o = { lineColor: th.acc, topColor: FC.hexA(th.acc, 0.35), bottomColor: FC.hexA(th.acc, 0.02), lineWidth: 2 }; }
      else if (t === 'baseline') { const b = this.bars; def = LW.BaselineSeries; o = { baseValue: { type: 'price', price: b.length ? b[Math.max(0, b.length - 150)].close : 0 }, topLineColor: th.up, bottomLineColor: th.dn, topFillColor1: FC.hexA(th.up, 0.25), topFillColor2: FC.hexA(th.up, 0.02), bottomFillColor1: FC.hexA(th.dn, 0.02), bottomFillColor2: FC.hexA(th.dn, 0.25) }; }
      else {
        def = LW.CandlestickSeries;
        o = { upColor: t === 'hollow' ? 'rgba(0,0,0,0)' : th.up, downColor: th.dn, borderUpColor: th.up, borderDownColor: th.dn, wickUpColor: th.up, wickDownColor: th.dn, borderVisible: true };
      }
      this.main = this.chart.addSeries(def, Object.assign(base, o), 0);
      this.main.attachPrimitive(this.layer);
      this.mk = LW.createSeriesMarkers(this.main, []);
      if (keepData && this.bars.length) { this.main.setData(this.mainData(this.bars)); this.updateMarkers(); }
      this.chart.priceScale('right').applyOptions({ mode: this.st.scale || 0 });
      this.syncScaleBtns();
    }

    // ---------- données ----------
    async load() {
      const tok = this.tok = (this.tok || 0) + 1;
      this.stopReplay(true);
      this.unsub && this.unsub(); this.unsub = null;
      this.sel = null; this.creating = null; this.renderFloat();
      this.showEmpty('<b>Chargement…</b>' + esc(this.sym.name));
      this.renderWM();
      let r;
      try { r = await FC.data.load(this.st.sym, this.st.tf); }
      catch (e) {
        if (tok !== this.tok) return;
        this.bars = []; this.makeMain(); this.applyBars();
        if (e.message === 'offline') this.showEmpty(`<b>${esc(this.sym.id)} n'est pas disponible ici</b>Ce marché arrive en direct depuis ${this.sym.binance ? 'Binance' : 'Deriv'}. La connexion ne passe pas : vérifie ton internet puis recharge la page.<br><button class="btn" data-go="csv">Importer un fichier</button>`);
        else this.showEmpty(`<b>Impossible de charger ${esc(this.sym.id)}</b>${esc(e.message)}`);
        this.app.onViewLoaded(this);
        return;
      }
      if (tok !== this.tok) return;
      this.bars = r.bars; this.source = r.source; this.volReal = r.volReal; this.dec = r.dec; this.loadMoreFn = r.loadMore || null; this.live = r.live; this.note = r.note;
      this.makeMain();
      this.applyBars();
      const n = this.bars.length;
      this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 160), to: n + 8 });
      this.hideEmpty();
      if (r.live) this.unsub = FC.data.subscribe(this.st.sym, this.st.tf, b => this.onLive(b));
      this.app.onViewLoaded(this);
    }
    applyBars() {
      this.main && this.main.setData(this.mainData(this.bars));
      this.inds.forEach(i => this.calcInd(i));
      this.updateMarkers();
      this.renderLegend(); this.req();
    }
    onLive(b) {
      if (this.full) { const f = this.full, l = f[f.length - 1]; if (b.time > l.time) f.push(b); else if (b.time === l.time) f[f.length - 1] = b; return; }
      const bs = this.bars; if (!bs.length) return;
      const last = bs[bs.length - 1], prevClose = last.close;
      if (b.time < last.time) return;
      if (b.time === last.time) {
        if (b._agg) { last.high = Math.max(last.high, b.high); last.low = Math.min(last.low, b.low); last.close = b.close; }
        else bs[bs.length - 1] = Object.assign({}, b, { volume: b.volume || last.volume });
      } else bs.push({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 });
      this.pushMainLast();
      this.app.checkAlerts(this.st.sym, prevClose, bs[bs.length - 1].close);
      this.schedCalc();
    }
    pushMainLast() {
      const bs = this.bars, t = this.st.type;
      if (t === 'heikin') { const h = heikin(bs.slice(-200)); this.main.update(h[h.length - 1]); }
      else this.main.update(this.mainData([bs[bs.length - 1]])[0]);
    }
    schedCalc(now) {
      clearTimeout(this.calcT);
      const go = () => { this.inds.forEach(i => this.calcInd(i)); this.updateMarkers(); this.renderLegend(); this.req(); };
      if (now) go(); else this.calcT = setTimeout(go, 600);
    }
    onRange(r) {
      if (!r) return;
      const n = this.bars.length;
      $('.golast', this.box).hidden = !(n && r.to < n - 4);
      if (r.from < 15 && this.loadMoreFn && !this.loadingMore && !this.full && n) this.more();
    }
    async more() {
      this.loadingMore = true;
      try {
        const first = this.bars[0].time; const older = (await this.loadMoreFn(first)).filter(b => b.time < first);
        if (older.length) {
          const ts = this.chart.timeScale(), r = ts.getVisibleLogicalRange();
          this.bars = older.concat(this.bars); this.applyBars();
          if (r) ts.setVisibleLogicalRange({ from: r.from + older.length, to: r.to + older.length });
        } else this.loadMoreFn = null;
      } catch (e) { this.loadMoreFn = null; }
      setTimeout(() => this.loadingMore = false, 400);
    }
    setSymbol(id) { if (id === this.st.sym) return; this.st.sym = id; this.app.saveLayout(); this.load(); }
    setTF(id) { if (id === this.st.tf) return; this.st.tf = id; this.app.saveLayout(); this.chart.applyOptions({ localization: this.chartOpts().localization }); this.load(); }
    setType(t) { this.st.type = t; this.app.saveLayout(); this.makeMain(true); this.renderLegend(); }

    // ---------- indicateurs ----------
    addInd(id, p, cols, vis, uid, silent) {
      const def = FC.IND[id]; if (!def) return;
      const inst = { uid: uid || FC.uid(), id, p: Object.assign(FC.indDefaults(id), p || {}), cols: Object.assign(FC.indColors(id), cols || {}), vis: vis !== false, series: {}, lines: [] };
      this.inds.push(inst);
      if (!def.custom) {
        const paneIdx = def.pane ? this.chart.panes().length : 0;
        def.plots.forEach(pl => {
          const common = { priceLineVisible: false, lastValueVisible: !!def.pane || id === 'vwap' || id === 'supertrend', crosshairMarkerVisible: false, priceFormat: def.pane ? { type: 'price', precision: id === 'volume' || id === 'obv' || id === 'ad' ? 0 : 2, minMove: 0.01 } : undefined };
          if (id === 'volume') { common.priceScaleId = 'vol'; common.priceFormat = { type: 'volume' }; common.lastValueVisible = false; }
          if (!common.priceFormat) delete common.priceFormat;
          let s;
          if (pl.type === 'hist') s = this.chart.addSeries(LW.HistogramSeries, Object.assign(common, { color: pl.c }), paneIdx);
          else s = this.chart.addSeries(LW.LineSeries, Object.assign(common, { color: pl.c, lineWidth: pl.w, lineVisible: pl.type !== 'dots', pointMarkersVisible: pl.type === 'dots', pointMarkersRadius: 1.5 }), paneIdx);
          inst.series[pl.k] = s; (inst.lv = inst.lv || {})[pl.k] = common.lastValueVisible;
        });
        if (id === 'volume') this.chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
        if (def.pane) { const ps = this.chart.panes(); ps[0].setStretchFactor(Math.max(2.5, ps.length * 0.9)); }
        if (def.range) { const [a, b] = def.range; Object.values(inst.series)[0].applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: a, maxValue: b } }) }); }
      }
      this.styleInd(inst);
      if (this.bars.length) { this.calcInd(inst); this.updateMarkers(); }
      if (!silent) { this.saveInds(); this.renderLegend(); this.req(); this.app.refreshSide(); }
      return inst;
    }
    styleInd(inst) {
      const def = FC.IND[inst.id], th = this.app.colors();
      def.plots.forEach(pl => { const s = inst.series[pl.k]; if (!s) return; s.applyOptions(pl.type === 'hist' ? {} : { color: inst.cols[pl.k], lineWidth: inst.p['w_' + pl.k] || pl.w }); });
      const first = Object.values(inst.series)[0];
      if (first) {
        inst.lines.forEach(l => { try { first.removePriceLine(l); } catch (e) { } }); inst.lines = [];
        const lv = (def.levels || []).concat((def.levelsFrom || []).map(k => inst.p[k])).concat(def.midLevel != null ? [def.midLevel] : []);
        lv.forEach(v => inst.lines.push(first.createPriceLine({ price: v, color: th.text2, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' })));
      }
    }
    calcInd(inst) {
      const def = FC.IND[inst.id], b = this.bars, n = b.length;
      const ctx = { kind: this.sym.kind, volReal: !!this.volReal, tfSec: this.tf.sec, sym: this.st.sym };
      let r; try { r = n ? def.calc(b, inst.p, ctx) : {}; } catch (e) { console.error(e); r = { msg: 'Erreur de calcul' }; }
      inst.res = r;
      if (def.custom) return;
      const tfs = this.tf.sec, last = n ? b[n - 1].time : 0;
      def.plots.forEach(pl => {
        const s = inst.series[pl.k]; if (!s) return;
        const arr = r[pl.k]; const show = inst.vis && arr && (!pl.when || inst.p[pl.when]);
        if (!show) { s.setData([]); return; }
        const out = [], line = pl.type === 'line'; let prev = null, gap = false;
        for (let i = 0; i < arr.length; i++) {
          const time = i < n ? b[i].time : last + (i - n + 1) * tfs, v = arr[i];
          if (v === v && isFinite(v)) {
            const pt = { time, value: v };
            if (pl.type === 'hist') pt.color = pl.byValue ? (v >= 0 ? (i && v < arr[i - 1] ? FC.hexA(pl.upc, 0.5) : pl.upc) : (i && v > arr[i - 1] ? FC.hexA(pl.dnc, 0.5) : pl.dnc)) : (i < n && b[i].close >= b[i].open ? pl.upc : pl.dnc);
            // la ligne s'interrompt sur un trou (Supertrend) ou une remise à zéro (VWAP), au lieu de relier les deux bouts
            if (line && prev && !pl.sparse && (gap || (r.breaks && r.breaks.has(i)))) prev.color = 'rgba(0,0,0,0)';
            prev = pt; gap = false; out.push(pt);
          } else { gap = true; if (!pl.sparse) out.push({ time }); }
        }
        s.setData(out);
        if (inst.lv[pl.k] && n) { const z = arr[n - 1]; s.applyOptions({ lastValueVisible: z === z && isFinite(z) }); }
      });
    }
    updateMarkers() {
      if (!this.mk) return;
      const times = new Set(this.bars.map(b => b.time)); let m = [];
      this.inds.forEach(i => { if (i.vis && i.res && i.res.markers) m = m.concat(i.res.markers); });
      m = m.filter(x => times.has(x.time)).sort((a, b) => a.time - b.time);
      if (m.length > 4000) m = m.slice(-4000);
      this.mk.setMarkers(m);
    }
    removeInd(uid) {
      const k = this.inds.findIndex(i => i.uid === uid); if (k < 0) return;
      const inst = this.inds[k];
      Object.values(inst.series).forEach(s => { try { this.chart.removeSeries(s); } catch (e) { } });
      this.inds.splice(k, 1);
      this.updateMarkers(); this.saveInds(); this.renderLegend(); this.req(); this.app.refreshSide();
    }
    toggleInd(uid) { const i = this.inds.find(x => x.uid === uid); if (!i) return; i.vis = !i.vis; this.calcInd(i); this.updateMarkers(); this.saveInds(); this.renderLegend(); this.req(); this.app.refreshSide(); }
    updateInd(uid, p, cols) { const i = this.inds.find(x => x.uid === uid); if (!i) return; i.p = p; i.cols = cols; this.styleInd(i); this.calcInd(i); this.updateMarkers(); this.saveInds(); this.renderLegend(); this.req(); }
    saveInds() { this.st.inds = this.inds.map(i => ({ uid: i.uid, id: i.id, p: i.p, cols: i.cols, vis: i.vis })); this.app.saveLayout(); }

    // ---------- conversions temps / indice ----------
    t2i(t) {
      const b = this.bars, n = b.length, sec = this.tf.sec; if (!n) return 0;
      if (t <= b[0].time) return (t - b[0].time) / sec;
      if (t >= b[n - 1].time) return n - 1 + (t - b[n - 1].time) / sec;
      let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].time <= t) lo = m; else hi = m; }
      return lo + (t - b[lo].time) / (b[hi].time - b[lo].time);
    }
    i2t(i) {
      const b = this.bars, n = b.length, sec = this.tf.sec; if (!n) return 0;
      if (i <= 0) return Math.round(b[0].time + i * sec);
      if (i >= n - 1) return Math.round(b[n - 1].time + (i - n + 1) * sec);
      const lo = Math.floor(i), f = i - lo; return Math.round(b[lo].time + f * (b[lo + 1].time - b[lo].time));
    }
    G(ctx, size) {
      const ts = this.chart.timeScale(), r = ts.getVisibleLogicalRange() || { from: 0, to: 0 }, th = this.app.colors();
      const x0 = ts.logicalToCoordinate(0), x1 = ts.logicalToCoordinate(1);
      const main = this.main, dec = this.dec != null ? this.dec : 2;
      // la bibliothèque renvoie 0 entre deux bougies : on calcule la position exacte (heure M15 sur un graphique 1H, 4H, 1J)
      const X = i => { const k = Math.floor(i), a = ts.logicalToCoordinate(k); return i === k || a == null ? a : a + (i - k) * (ts.logicalToCoordinate(k + 1) - a); };
      return {
        ctx, w: size.width, h: size.height, from: r.from, to: r.to, bs: (x1 != null && x0 != null) ? x1 - x0 : 6, bars: this.bars, tz: this.app.settings.tz,
        xi: X, x: t => X(this.t2i(t)), x2i: x => ts.coordinateToLogical(x),
        y: p => { const v = main.priceToCoordinate(p); return v == null ? -9999 : v; },
        fmt: v => fmtNum(v, dec), up: th.up, dn: th.dn, acc: th.acc, ink: th.text, ink3: th.text2, bg: th.bg, pane2: th.label,
        touch: this.lastPointer === 'touch', avwap: t => this.avwap(t),
        barsBetween: null
      };
    }
    avwap(t) {
      const i0 = Math.round(this.t2i(t)); if (i0 < 0 || i0 >= this.bars.length) return null;
      const key = i0 + ':' + this.bars.length + ':' + this.bars[this.bars.length - 1].close;
      this.avCache = this.avCache || new Map();
      if (!this.avCache.has(key)) { if (this.avCache.size > 30) this.avCache.clear(); this.avCache.set(key, { i0, v: FC.indMath.avwapFrom(this.bars, i0, { volReal: this.volReal }) }); }
      return this.avCache.get(key);
    }

    // ---------- dessin sur le graphique ----------
    drawings() { return this.app.drawingsOf(this.st.sym); }
    paint(ctx, size, z) {
      if (!this.main || !this.bars.length) return;
      const g = this.G(ctx, size);
      g.bars = (t0, t1) => Math.round(Math.abs(this.t2i(t1) - this.t2i(t0)));
      const B = this.bars; g.barsArr = B;
      if (z === 'bottom') {
        for (const inst of this.inds) {
          if (!inst.vis || !inst.res) continue;
          const def = FC.IND[inst.id];
          if (def.fills) this.paintFills(g, inst, def);
          if (def.custom && def.paint) { const gg = Object.assign({}, g, { bars: B }); ctx.save(); def.paint(gg, inst.res, inst.p, inst.cols); ctx.restore(); }
        }
        return;
      }
      // alertes
      const th = this.app.colors();
      this.app.alerts.filter(a => a.sym === this.st.sym && a.on).forEach(a => {
        const y = g.y(a.price); ctx.save(); ctx.strokeStyle = th.warn; ctx.setLineDash([3, 3]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(g.w, y); ctx.stroke(); ctx.restore();
        ctx.font = '11px Inter,sans-serif'; ctx.fillStyle = th.warn; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText('Alerte ' + g.fmt(a.price), g.w - 4, y - 2);
      });
      if (!this.app.hideAll) for (const d of this.drawings()) if (!d.hidden) FC.draw.paint(g, d, d === this.sel);
      if (this.creating) FC.draw.paint(g, this.creating.d, true);
    }
    paintFills(g, inst, def) {
      const r = inst.res, c = g.ctx, i0 = Math.max(0, Math.floor(g.from) - 1);
      for (const f of def.fills) {
        if (f.when && !inst.p[f.when]) continue;
        const A = r[f.a], Bv = r[f.b]; if (!A || !Bv) continue;
        const i1 = Math.min(A.length - 1, Math.ceil(g.to) + 1);
        const col = inst.cols[f.a] || f.c;
        for (let i = i0; i < i1; i++) {
          const a0 = A[i], a1 = A[i + 1], b0 = Bv[i], b1 = Bv[i + 1];
          if (!(a0 === a0 && a1 === a1 && b0 === b0 && b1 === b1)) continue;
          const x0 = g.xi(i), x1 = g.xi(i + 1); if (x0 == null || x1 == null) continue;
          c.fillStyle = FC.hexA(f.c2 && a0 < b0 ? (inst.cols[f.b] || f.c2) : col, f.alpha);
          c.beginPath(); c.moveTo(x0, g.y(a0)); c.lineTo(x1, g.y(a1)); c.lineTo(x1, g.y(b1)); c.lineTo(x0, g.y(b0)); c.closePath(); c.fill();
        }
      }
    }

    // ---------- souris et doigt ----------
    paneSize() { try { return this.chart.paneSize(0); } catch (e) { return { width: this.box.clientWidth - 60, height: this.box.clientHeight - 30 }; } }
    inPane(p) { const s = this.paneSize(); return p.x >= 0 && p.x < s.width && p.y >= 0 && p.y < s.height; }
    toPt(p, snap) {
      const ts = this.chart.timeScale(); let li = ts.coordinateToLogical(p.x); if (li == null) li = 0;
      const i = Math.round(li); let price = this.main.coordinateToPrice(p.y);
      if (snap && this.app.magnet && i >= 0 && i < this.bars.length) {
        const b = this.bars[i]; let best = price, bd = 1e9;
        for (const v of [b.open, b.high, b.low, b.close]) { const d = Math.abs(this.main.priceToCoordinate(v) - p.y); if (d < bd) { bd = d; best = v; } }
        if (bd < 40) price = best;
      }
      return { t: this.i2t(i), p: price };
    }
    hitTest(p) {
      if (this.app.hideAll) return null;
      const g = this.G(this.measure, this.paneSize()); g.bars = () => 0;
      const ds = this.drawings();
      for (let k = ds.length - 1; k >= 0; k--) { const d = ds[k]; if (d.hidden) continue; const h = FC.draw.hit(g, d, p.x, p.y); if (h) return Object.assign({ d }, h); }
      return null;
    }
    bindPointer() {
      const box = this.box;
      const loc = e => { const r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      box.addEventListener('pointerdown', e => { this.lastPointer = e.pointerType; this.onDown(e, loc(e)); }, true);
      box.addEventListener('pointermove', e => this.onMove(e, loc(e)), true);
      box.addEventListener('pointerup', e => this.onUp(e, loc(e)), true);
      box.addEventListener('pointercancel', e => this.onUp(e, loc(e)), true);
      const block = e => { if (this.grab) { e.stopPropagation(); if (e.cancelable && e.type.startsWith('touch')) e.preventDefault(); } };
      ['mousedown', 'touchstart', 'mousemove', 'touchmove'].forEach(t => box.addEventListener(t, block, { capture: true, passive: false }));
      box.addEventListener('dblclick', e => { if (this.sel) { e.stopPropagation(); this.app.editDrawing(this, this.sel); } }, true);
      box.addEventListener('contextmenu', e => { e.preventDefault(); this.contextMenu(loc(e), e); });
    }
    onDown(e, p) {
      if (e.button === 2) return;
      this.grab = false; this.pressing = true;
      if (e.target.closest('.legend,.plegs,.scalebtns,.golast,.floatbar,.empty div')) return;
      if (this.replayPick) {
        if (!this.inPane(p)) return;
        this.grab = true; e.stopPropagation();
        const li = Math.round(this.chart.timeScale().coordinateToLogical(p.x) || 0);
        this.beginReplay(li); return;
      }
      if (!this.inPane(p) || !this.main || !this.bars.length) return;
      const tool = this.app.tool;
      if (tool && tool.n) {
        this.grab = true; e.stopPropagation(); e.preventDefault();
        try { this.box.setPointerCapture(e.pointerId); } catch (er) { }
        const pt = this.toPt(p, true);
        if (!this.creating) {
          const d = { id: FC.uid(), type: tool.id, pts: [pt], style: FC.draw.defaults(tool.id, this.app.settings.theme) };
          if (tool.n === 1) { this.placeSingle(d); return; }
          if (tool.n === -1) { this.creating = { d, brush: true }; this.req(); return; }
          d.pts.push(Object.assign({}, pt)); this.creating = { d, placed: 1, down: p, n: tool.n };
        } else {
          const c = this.creating; c.d.pts[c.placed] = pt; c.placed++;
          if (c.placed >= c.n) this.finishCreate(); else { c.d.pts.push(Object.assign({}, pt)); c.down = p; }
        }
        this.req(); return;
      }
      const h = this.hitTest(p);
      if (h) {
        this.select(h.d);
        if (!h.d.locked && !this.app.lockAll) {
          this.grab = true; e.stopPropagation(); e.preventDefault();
          try { this.box.setPointerCapture(e.pointerId); } catch (er) { }
          this.drag = { d: h.d, part: h.part, k: h.k, start: p, orig: JSON.parse(JSON.stringify(h.d.pts)), before: JSON.stringify(this.drawings()), moved: false };
        }
      } else if (this.sel) this.select(null);
    }
    onMove(e, p) {
      if (this.creating) {
        e.stopPropagation(); const c = this.creating, pt = this.toPt(p, true);
        if (c.brush) { if (this.pressing) c.d.pts.push(pt); }
        else c.d.pts[c.d.pts.length - 1] = pt;
        this.req(); return;
      }
      if (this.drag) {
        e.stopPropagation(); const dr = this.drag; dr.moved = true;
        if (dr.part === 'h') FC.draw.moveHandle(dr.d, dr.k, this.toPt(p, true));
        else {
          const ts = this.chart.timeScale();
          const di = Math.round((ts.coordinateToLogical(p.x) || 0) - (ts.coordinateToLogical(dr.start.x) || 0));
          const dp = this.main.coordinateToPrice(p.y) - this.main.coordinateToPrice(dr.start.y);
          dr.d.pts = dr.orig.map(o => ({ t: dr.d.type === 'hline' ? o.t : this.i2t(Math.round(this.t2i(o.t)) + di), p: dr.d.type === 'vline' ? o.p : o.p + dp }));
        }
        this.req(); return;
      }
      if (e.pointerType === 'mouse' && this.inPane(p) && !this.replayPick) {
        clearTimeout(this.hovT);
        this.hovT = setTimeout(() => {
          const t = this.app.tool; if (t && t.n) { this.box.style.cursor = 'crosshair'; return; }
          const h = this.hitTest(p); this.box.style.cursor = h ? (h.part === 'h' ? 'pointer' : 'move') : (t && t.id === 'dot' ? 'none' : '');
        }, 30);
      }
    }
    onUp(e, p) {
      this.pressing = false;
      if (this.creating) {
        const c = this.creating;
        if (c.brush) { if (c.d.pts.length > 1) this.finishCreate(); else { this.creating = null; this.req(); } }
        else if (c.placed === 1 && c.n === 2 && Math.hypot(p.x - c.down.x, p.y - c.down.y) > 12) { c.d.pts[1] = this.toPt(p, true); c.placed = 2; this.finishCreate(); }
      }
      if (this.drag) { const dr = this.drag; this.drag = null; if (dr.moved) this.app.commitDrawings(this.st.sym, dr.before); this.renderFloat(); }
      setTimeout(() => { this.grab = false; }, 0);
    }
    placeSingle(d) {
      const t = d.type;
      if (t === 'long' || t === 'short') {
        const a = FC.indMath.atr(this.bars, 14); let v = a[a.length - 1]; if (!(v > 0)) v = d.pts[0].p * 0.002;
        const s = t === 'long' ? 1 : -1, e = d.pts[0].p, t1 = this.i2t(Math.round(this.t2i(d.pts[0].t)) + 30);
        d.pts = [{ t: d.pts[0].t, p: e }, { t: t1, p: e + s * 3 * v }, { t: t1, p: e - s * 1.5 * v }];
      }
      if (t === 'avwap') { const i = Math.round(this.t2i(d.pts[0].t)); const b = this.bars[Math.max(0, Math.min(this.bars.length - 1, i))]; d.pts[0] = { t: b.time, p: (b.high + b.low + b.close) / 3 }; }
      if (t === 'text') {
        this.grab = false;
        FC.ask('Ajouter un texte', 'Ton texte', '', txt => { if (!txt.trim()) return; d.style.text = txt; this.creating = { d }; this.finishCreate(); });
        return;
      }
      this.creating = { d }; this.finishCreate();
    }
    finishCreate() {
      const d = this.creating.d; this.creating = null;
      const before = JSON.stringify(this.drawings());
      this.drawings().push(d); this.app.commitDrawings(this.st.sym, before);
      this.select(d); this.app.toolDone(); this.req();
    }
    cancelCreate() { this.creating = null; this.req(); }
    select(d) { this.sel = d; this.renderFloat(); this.req(); this.app.refreshSide(); }

    renderFloat() {
      const host = $('.fbar-host', this.box); const d = this.sel;
      if (!d || !this.drawings().includes(d)) { host.innerHTML = ''; this.sel = null; return; }
      const fills = ['rect', 'ellipse', 'fib', 'fibext', 'channel'].includes(d.type);
      host.innerHTML = `<div class="floatbar">
        ${['long', 'short', 'measure'].includes(d.type) ? '' : `<button data-f="color" title="Couleur"><span class="sw" style="background:${esc(d.style.color)}"></span></button>
        <button data-f="width" title="Épaisseur">${d.style.width} px</button>
        <button data-f="dash" title="Style du trait">${['—', '- -', '···'][d.style.dash || 0]}</button>`}
        ${fills ? `<button data-f="fill" class="${d.style.fill ? 'on' : ''}" title="Remplissage">Fond</button>` : ''}
        ${['text', 'hline', 'hray', 'rect'].includes(d.type) ? `<button data-f="text" title="Texte">${icon('text')}</button>` : ''}
        ${['hline', 'hray'].includes(d.type) ? `<button data-f="alert" title="Créer une alerte à ce prix">${icon('bell')}</button>` : ''}
        <span class="fsep"></span>
        <button data-f="settings" title="Paramètres">${icon('gear')}</button>
        <button data-f="lock" class="${d.locked ? 'on' : ''}" title="${d.locked ? 'Déverrouiller' : 'Verrouiller'}">${icon('lock')}</button>
        <button data-f="clone" title="Dupliquer">${icon('copy')}</button>
        <button data-f="del" title="Supprimer">${icon('trash')}</button></div>`;
      $$('[data-f]', host).forEach(b => b.onclick = ev => this.app.floatAction(this, d, b.dataset.f, b));
    }
    removeDrawing(d) {
      const before = JSON.stringify(this.drawings()); const arr = this.drawings(); const k = arr.indexOf(d);
      if (k >= 0) arr.splice(k, 1); if (this.sel === d) this.sel = null;
      this.app.commitDrawings(this.st.sym, before); this.renderFloat(); this.req();
    }

    contextMenu(p, e) {
      if (!this.main || !this.bars.length || !this.inPane(p)) return;
      const price = this.main.coordinateToPrice(p.y), dec = this.dec != null ? this.dec : 2;
      const anchor = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) };
      FC.menu(anchor, [
        { label: `Créer une alerte à ${fmtNum(price, dec)}`, icon: 'bell', a: 'alert' },
        { label: `Ligne horizontale à ${fmtNum(price, dec)}`, icon: 'hline', a: 'hline' },
        { sep: 1 },
        { label: 'Réinitialiser l\'échelle', icon: 'full', a: 'reset' },
        { label: 'Retirer les indicateurs', icon: 'trash', a: 'noind' }
      ], it => {
        if (it.a === 'alert') this.app.openAlert(this, price);
        if (it.a === 'hline') { this.creating = { d: { id: FC.uid(), type: 'hline', pts: [{ t: this.bars[this.bars.length - 1].time, p: price }], style: FC.draw.defaults('hline') } }; this.finishCreate(); }
        if (it.a === 'reset') this.resetScale();
        if (it.a === 'noind') this.inds.slice().forEach(i => this.removeInd(i.uid));
      });
    }
    resetScale() { this.chart.priceScale('right').applyOptions({ autoScale: true }); const n = this.bars.length; this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 160), to: n + 8 }); }
    onChartClick() { }

    // ---------- légende ----------
    schedLegend() { if (this.legRaf) return; this.legRaf = requestAnimationFrame(() => { this.legRaf = 0; this.renderLegend(); }); }
    renderLegend() {
      const b = this.bars, n = b.length, dec = this.dec != null ? this.dec : 2, th = this.app.colors();
      let i = n - 1;
      if (this.cross && this.cross.logical != null) i = Math.max(0, Math.min(n - 1, Math.round(this.cross.logical)));
      const x = b[i], pv = b[i - 1];
      const sym = this.sym, tf = this.tf;
      const src = this.source === 'Historique' ? 'Historique' : this.source === 'Fichier' ? 'Fichier' : (this.source || '');
      let h = `<div class="row"><span class="t1">${esc(sym.id)}<small>${esc(sym.name)} · ${tf.label} · ${esc(src)}${this.full ? ' · relecture' : ''}</small></span></div>`;
      if (x) {
        const ch = pv ? x.close - pv.close : 0, pc = pv ? ch / pv.close * 100 : 0, col = x.close >= x.open ? th.up : th.dn;
        const v = (k, val) => `<span class="k">${k}</span><span class="v" style="color:${col}">${fmtNum(val, dec)}</span>`;
        h += `<div class="row">${v('O', x.open)}${v('H', x.high)}${v('B', x.low)}${v('C', x.close)}<span class="v" style="color:${ch >= 0 ? th.up : th.dn}">${ch >= 0 ? '+' : ''}${fmtNum(ch, dec)} (${ch >= 0 ? '+' : ''}${pc.toFixed(2).replace('.', ',')} %)</span>${this.volReal && x.volume ? `<span class="k">Vol</span><span class="v">${fmtVol(x.volume)}</span>` : ''}${this.countdown ? `<span class="k">${esc(this.countdown)}</span>` : ''}</div>`;
      }
      const row = (inst, extra) => {
        const def = FC.IND[inst.id];
        const args = def.inputs.filter(q => q.t === 'num' && !q.k.startsWith('w_')).slice(0, 3).map(q => String(inst.p[q.k]).replace('.', ',')).join(' ');
        let vals = '';
        if (inst.vis && inst.res && !def.custom) vals = def.plots.filter(pl => !pl.nolegend && (!pl.when || inst.p[pl.when])).map(pl => { const a = inst.res[pl.k]; const vv = a ? a[i] : NaN; return vv === vv && vv != null ? `<span class="v" style="color:${pl.type === 'hist' ? (vv >= 0 ? pl.upc : pl.dnc) : esc(inst.cols[pl.k])}">${inst.id === 'volume' || inst.id === 'obv' || inst.id === 'ad' ? fmtVol(vv) : fmtNum(vv, def.pane ? 2 : dec)}</span>` : ''; }).join('');
        const msg = inst.res && inst.res.msg ? `<span class="note">${esc(inst.res.msg)}</span>` : (def.volNote && !this.volReal ? `<span class="note">${VOLN}</span>` : '');
        return `<div class="row ${inst.vis ? '' : 'off'}" data-uid="${inst.uid}"><span class="nm">${esc(def.short)}${args ? ' ' + esc(args) : ''}</span>${vals}${msg}
          <span class="acts"><button data-a="eye" title="${inst.vis ? 'Masquer' : 'Afficher'}">${icon(inst.vis ? 'eye' : 'eyeoff')}</button><button data-a="gear" title="Paramètres">${icon('gear')}</button><button data-a="del" title="Retirer">${icon('close')}</button></span>${extra || ''}</div>`;
      };
      const ov = this.inds.filter(q => !FC.IND[q.id].pane);
      // sur téléphone, les lignes des indicateurs se replient pour laisser le graphique visible
      if (ov.length && innerWidth < 760) {
        const coll = this.app.legColl;
        h += `<div class="row legtog"><button data-a="legtog">${coll ? `${ov.length} indicateur${ov.length > 1 ? 's' : ''} ▾` : 'Replier ▴'}</button></div>`;
        if (!coll) ov.forEach(q => h += row(q));
      } else ov.forEach(q => h += row(q));
      this.leg.innerHTML = h;
      // légendes des panneaux du bas
      let ph = '';
      const panes = this.chart.panes(); const tops = []; let y = 0;
      panes.forEach((p, k) => { tops[k] = y; y += p.getHeight() + 1; });
      this.inds.filter(q => FC.IND[q.id].pane).forEach(q => {
        const s = Object.values(q.series)[0]; if (!s) return; let pi = 0; try { pi = s.getPane().paneIndex(); } catch (e) { }
        ph += `<div class="plegend" style="top:${tops[pi] + 4}px">${row(q)}</div>`;
      });
      this.plegs.innerHTML = ph;
    }
    renderWM() { const w = $('.wm', this.box); w.textContent = this.app.settings.wm ? `${this.sym.id}, ${this.tf.label}` : ''; }
    showEmpty(html) { const e = $('.empty', this.box); $('div', e).innerHTML = html; e.hidden = false; }
    hideEmpty() { $('.empty', this.box).hidden = true; }

    bindUI() {
      const onLeg = ev => {
        const b = ev.target.closest('[data-a]');
        if (b && b.dataset.a === 'legtog') { ev.stopPropagation(); this.app.legColl = !this.app.legColl; FC.store.set('legColl', this.app.legColl); this.app.views.forEach(v => v.renderLegend()); return; }
        const r = ev.target.closest('[data-uid]'); if (!b || !r) return;
        ev.stopPropagation(); const uid = r.dataset.uid;
        if (b.dataset.a === 'eye') this.toggleInd(uid);
        if (b.dataset.a === 'del') this.removeInd(uid);
        if (b.dataset.a === 'gear') this.app.editInd(this, uid);
      };
      this.leg.addEventListener('click', onLeg); this.plegs.addEventListener('click', onLeg);
      $('.scalebtns', this.box).addEventListener('click', ev => {
        const b = ev.target.closest('button'); if (!b) return;
        if (b.dataset.s === 'auto') { this.chart.priceScale('right').applyOptions({ autoScale: true }); return; }
        const m = +b.dataset.s; this.st.scale = this.st.scale === m ? 0 : m; this.chart.priceScale('right').applyOptions({ mode: this.st.scale }); this.syncScaleBtns(); this.app.saveLayout(); this.req();
      });
      $('.golast', this.box).onclick = () => this.chart.timeScale().scrollToRealTime();
      $('.empty', this.box).addEventListener('click', ev => {
        const b = ev.target.closest('[data-go]'); if (!b) return;
        if (b.dataset.go === 'csv') this.app.importCSV(); else this.setSymbol(b.dataset.go);
      });
    }
    syncScaleBtns() { $$('.scalebtns [data-s]', this.box).forEach(b => b.classList.toggle('on', +b.dataset.s === this.st.scale && b.dataset.s !== 'auto')); }

    // ---------- relecture ----------
    startReplayPick() {
      if (!this.bars.length) return;
      if (this.full) this.stopReplay();
      this.replayPick = true; this.showHint('Touche la bougie où la relecture commence');
    }
    showHint(t) { let h = $('.hint', this.box); if (!h) { h = document.createElement('div'); h.className = 'hint'; this.box.appendChild(h); } h.textContent = t; h.hidden = !t; }
    beginReplay(i) {
      this.replayPick = false; this.showHint('');
      const n = this.bars.length; i = Math.max(20, Math.min(n - 2, i));
      this.full = this.bars; this.rIdx = i; this.bars = this.full.slice(0, i + 1);
      this.applyBars(); this.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, i - 120), to: i + 25 });
      this.speed = this.speed || 2; this.renderReplay();
    }
    renderReplay() {
      const rb = $('.replaybar', this.el); if (!this.full) { rb.hidden = true; return; }
      rb.hidden = false;
      const b = this.bars[this.bars.length - 1];
      rb.innerHTML = `<button data-r="play" title="${this.rTimer ? 'Pause' : 'Lecture'}">${icon(this.rTimer ? 'pause' : 'play')}</button>
        <button data-r="step" title="Bougie suivante">${icon('step')}</button>
        <select data-r="speed" aria-label="Vitesse">${[1, 2, 3, 5, 10].map(s => `<option value="${s}" ${s === this.speed ? 'selected' : ''}>${s} bougie${s > 1 ? 's' : ''}/s</option>`).join('')}</select>
        <span class="rt">${b ? FC.fmtTime(b.time, this.app.settings.tz, this.tf.sec < 86400) : ''} · ${this.full.length - this.bars.length} restantes</span>
        <span class="grow"></span>
        <button data-r="again" title="Choisir un autre départ">${icon('replay')}</button>
        <button data-r="stop" class="stopr" title="Quitter la relecture">${icon('stop')}</button>`;
      $$('[data-r]', rb).forEach(x => {
        if (x.tagName === 'SELECT') x.onchange = () => { this.speed = +x.value; if (this.rTimer) { this.pause(); this.play(); } };
        else x.onclick = () => { const a = x.dataset.r; if (a === 'play') this.rTimer ? this.pause() : this.play(); if (a === 'step') { this.pause(); this.rStep(true); } if (a === 'stop') this.stopReplay(); if (a === 'again') { this.stopReplay(); this.startReplayPick(); } };
      });
    }
    rStep(now) {
      if (!this.full) return;
      if (this.rIdx >= this.full.length - 1) { this.pause(); FC.toast('Fin des données de la relecture'); return; }
      const prev = this.bars[this.bars.length - 1].close;
      this.rIdx++; this.bars.push(this.full[this.rIdx]); this.pushMainLast();
      this.app.checkAlerts(this.st.sym, prev, this.bars[this.bars.length - 1].close);
      this.schedCalc(now || this.speed <= 2); this.renderReplay();
    }
    play() { this.pause(true); this.rTimer = setInterval(() => this.rStep(false), 1000 / this.speed); this.renderReplay(); }
    pause(silent) { clearInterval(this.rTimer); this.rTimer = null; if (!silent) { this.schedCalc(true); this.renderReplay(); } }
    stopReplay(silent) {
      this.replayPick = false; this.showHint('');
      if (!this.full) return;
      this.pause(true); this.bars = this.full; this.full = null; this.renderReplay();
      if (!silent) { this.applyBars(); this.chart.timeScale().scrollToRealTime(); }
    }

    tickCountdown() {
      if (!this.live || this.full || !this.bars.length) { if (this.countdown) { this.countdown = ''; this.schedLegend(); } return; }
      const tf = this.tf; if (tf.sec > 86400) { this.countdown = ''; return; }
      const end = this.bars[this.bars.length - 1].time + tf.sec, left = end - Date.now() / 1000;
      const s = left > 0 ? (left >= 3600 ? `${Math.floor(left / 3600)} h ${FC.pad(Math.floor(left % 3600 / 60))}` : `${FC.pad(Math.floor(left / 60))}:${FC.pad(Math.floor(left % 60))}`) : '';
      const v = s ? 'clôture dans ' + s : '';
      if (v !== this.countdown) { this.countdown = v; if (!this.cross) this.schedLegend(); }
    }
    serialize() { return { sym: this.st.sym, tf: this.st.tf, type: this.st.type, scale: this.st.scale, inds: this.st.inds }; }
    destroy() { this.stopReplay(true); this.unsub && this.unsub(); try { this.chart.remove(); } catch (e) { } this.el.remove(); }
  }
  const VOLN = 'volume estimé : ce marché ne publie pas de volume';
  FC.View = View;
})(window.FC);
