/* ui.js – interfaz compartida por el Modo AR y el Modo Web.
 * Crea: barra superior, botón de PAUSA, sliders, resultados, gráfico η(dp) y ventana de ecuaciones. */
(function () {
  'use strict';
  var M = window.CycloneModel;

  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function f(v, d) { return isFinite(v) ? v.toFixed(d) : '—'; }
  function fsig(v) { if (!isFinite(v)) return '—'; var a = Math.abs(v); return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3); }

  /* ---------------- definición de sliders ---------------- */
  var SLIDERS = [
    { id: 'Q',    label: 'Caudal Q',                   unit: 'm³/s',  min: 0.05, max: 2.5,  step: 0.01, dec: 2, main: true },
    { id: 'dp',   label: 'Diámetro de partícula dp',   unit: 'µm',    min: 0.5,  max: 100,  log: true,  dec: 1, main: true },
    { id: 'Dc',   label: 'Diámetro del ciclón Dc',     unit: 'm',     min: 0.15, max: 1.5,  step: 0.01, dec: 2, main: true },
    { id: 'rhoP', label: 'Densidad de partícula ρp',   unit: 'kg/m³', min: 500,  max: 5000, step: 50,   dec: 0 },
    { id: 'TC',   label: 'Temperatura del gas T',      unit: '°C',    min: 0,    max: 300,  step: 5,    dec: 0 },
    { id: 'C',    label: 'Concentración de polvo C',   unit: 'g/m³',  min: 0.5,  max: 50,   log: true,  dec: 1 },
    { id: 'sigmaG', label: 'Dispersión σg (polidispersa)', unit: '', min: 1.2, max: 3, step: 0.05, dec: 2, poly: true }
  ];
  var LOGRES = 1000;

  function toSlider(s, v) { return s.log ? Math.round(Math.log(v / s.min) / Math.log(s.max / s.min) * LOGRES) : v; }
  function fromSlider(s, x) { x = +x; return s.log ? s.min * Math.pow(s.max / s.min, x / LOGRES) : x; }

  var UI = { mount: mount };
  window.CycloneUI = UI;

  function mount(opts) {
    opts = opts || {};
    var isAR = opts.mode === 'ar';
    var sim = window.CycloneSim;
    var P = sim.getParams();
    var hud = $('#hud');

    /* -------- barra superior -------- */
    var top = el('div', 'topbar');
    top.appendChild(el('div', 'brand', 'Ciclón <small>' + (isAR ? 'MODO AR' : 'MODO WEB 3D') + '</small>'));
    var acts = el('div', 'top-actions');
    acts.innerHTML = '<a class="chip" href="' + (isAR ? 'web.html' : 'ar.html') + '">' + (isAR ? '🖥 Modo Web' : '📷 Modo AR') + '</a>' +
      '<a class="chip" href="index.html">Inicio</a><button class="iconbtn" id="btnInfo" title="Ecuaciones y notas" aria-label="Ecuaciones y notas">ⓘ</button>';
    top.appendChild(acts);
    hud.appendChild(top);
    hud.appendChild(el('div', '', '')).id = 'status';
    hud.appendChild(el('div', '', '❚❚ PAUSADO · análisis estático')).id = 'pauseBanner';

    /* -------- panel -------- */
    var sheet = el('div', 'sheet' + ((isAR || window.innerWidth < 900) ? ' collapsed' : ''));
    sheet.id = 'sheet';
    sheet.innerHTML =
      '<div class="sheet-head">' +
        '<button id="btnPause" aria-pressed="false">❚❚ PAUSA</button>' +
        '<button class="btn" id="btnStep" disabled title="Avanza un cuadro mientras está en pausa">⏭ Paso</button>' +
        '<button class="btn" id="btnReset" title="Vacía la tolva y reinicia los contadores">↺ Reiniciar</button>' +
        '<button class="btn" id="btnToggle" aria-label="Mostrar/ocultar panel">▲ Panel</button>' +
        '<div class="kpis grow" id="kpis"></div>' +
      '</div>' +
      '<div class="tabs"><button class="tab active" data-tab="vars">Variables</button><button class="tab" data-tab="res">Resultados</button><button class="tab" data-tab="leg">Leyenda</button></div>' +
      '<div class="tab-body">' +
        '<div class="pane active" id="pane-vars"></div><div class="pane" id="pane-res"></div><div class="pane" id="pane-leg"></div>' +
      '</div>';
    hud.appendChild(sheet);

    /* ---- Pestaña Variables ---- */
    var pv = $('#pane-vars');
    pv.appendChild(el('h4', '', 'Variables de operación'));
    var sliderEls = {};
    function addSlider(def, parent) {
      var wrap = el('div', 'field');
      wrap.innerHTML = '<label for="s_' + def.id + '"><span>' + def.label + '</span><span class="val" id="v_' + def.id + '"></span></label>' +
        '<input type="range" id="s_' + def.id + '" min="' + (def.log ? 0 : def.min) + '" max="' + (def.log ? LOGRES : def.max) + '" step="' + (def.log ? 1 : def.step) + '">';
      parent.appendChild(wrap);
      var inp = wrap.querySelector('input'), val = wrap.querySelector('.val');
      sliderEls[def.id] = { wrap: wrap, inp: inp, val: val, def: def };
      inp.addEventListener('input', function () {
        var v = fromSlider(def, inp.value);
        var o = {}; o[def.id] = v; sim.setParams(o);
        val.textContent = f(v, def.dec) + ' ' + def.unit;
      });
    }
    SLIDERS.forEach(function (d) { addSlider(d, pv); });

    var selWrap = el('div', 'row2');
    function addSelect(id, label, opts2) {
      var w = el('div', 'sel');
      w.innerHTML = '<label for="sel_' + id + '">' + label + '</label><select id="sel_' + id + '">' +
        opts2.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select>';
      selWrap.appendChild(w);
      w.querySelector('select').addEventListener('change', function (e) { var o = {}; o[id] = e.target.value; sim.setParams(o); });
    }
    pv.appendChild(el('h4', '', 'Modelos'));
    addSelect('family', 'Geometría', Object.keys(M.FAMILIES).map(function (k) { return [k, M.FAMILIES[k].label + ' · ' + (M.FAMILIES[k].type === 'Convencional' ? 'conv.' : 'alta ef.')]; }));
    addSelect('effModel', 'Modelo de eficiencia', Object.keys(M.EFF_MODELS).map(function (k) { return [k, M.EFF_MODELS[k]]; }));
    addSelect('dpModel', 'Modelo de caída de presión', Object.keys(M.DP_MODELS).map(function (k) { return [k, M.DP_MODELS[k]]; }));
    addSelect('dist', 'Distribución de partículas', [['mono', 'Monodispersa (dp fijo)'], ['poly', 'Polidispersa log-normal']]);
    pv.appendChild(selWrap);
    var chk = el('label', 'check', '<input type="checkbox" id="chkLit"><span>Usar la fórmula de V<sub>s</sub> tal cual está escrita en el documento, con (1 − K<sub>b</sub>) sin raíz cúbica (ver ⓘ)</span>');
    pv.appendChild(chk);
    $('#chkLit').addEventListener('change', function (e) { sim.setParams({ saltLiteral: e.target.checked }); });

    pv.appendChild(el('h4', '', 'Visualización'));
    var slowDef = { id: 'slow', label: 'Cámara lenta', unit: '', min: 0.01, max: 0.3, log: true, dec: 0 };
    var slowW = el('div', 'field');
    slowW.innerHTML = '<label for="s_slow"><span>Cámara lenta (tiempo simulado ÷ tiempo real)</span><span class="val" id="v_slow"></span></label><input type="range" id="s_slow" min="0" max="' + LOGRES + '" step="1">';
    pv.appendChild(slowW);
    var slowInp = $('#s_slow'), slowVal = $('#v_slow');
    function setSlowLabel(v) { slowVal.textContent = '1/' + Math.round(1 / v); }
    slowInp.addEventListener('input', function () { var v = fromSlider(slowDef, slowInp.value); sim.setSlow(v); setSlowLabel(v); });
    slowInp.value = toSlider(slowDef, sim.getSlow()); setSlowLabel(sim.getSlow());
    if (isAR) {
      var scDef = { id: 'scale', min: 0.5, max: 1.6 };
      var scW = el('div', 'field');
      scW.innerHTML = '<label for="s_scale"><span>Tamaño del modelo sobre el marcador</span><span class="val" id="v_scale">×1.00</span></label><input type="range" id="s_scale" min="0.5" max="1.6" step="0.05" value="1">';
      pv.appendChild(scW);
      $('#s_scale').addEventListener('input', function (e) { sim.setScale(+e.target.value); $('#v_scale').textContent = '×' + (+e.target.value).toFixed(2); });
    }

    /* ---- Pestaña Resultados ---- */
    var pr = $('#pane-res');
    pr.innerHTML =
      '<div class="badges"><div class="badge" id="bgRegime"></div><div class="badge" id="bgCut"></div></div>' +
      '<canvas id="chart" width="640" height="340"></canvas>' +
      '<div class="measure" id="measure"></div>' +
      '<h4>Desempeño</h4><div class="grid" id="gPerf"></div>' +
      '<h4>Flujo</h4><div class="grid" id="gFlow"></div>' +
      '<h4>Geometría</h4><div class="grid" id="gGeo"></div>';

    /* ---- Pestaña Leyenda ---- */
    $('#pane-leg').innerHTML =
      '<div class="legend"><span><i class="dot" style="background:#34d17a"></i>Será captada (cae a la tolva)</span>' +
      '<span><i class="dot" style="background:#ff5a5f"></i>Escapa por la salida</span>' +
      '<span><i class="dot" style="background:#ffb020"></i>Captada y resuspendida (vi/vs &gt; 1.35)</span></div>' +
      '<p class="note">El destino de cada partícula se sortea con la eficiencia fraccional η(dp) del modelo elegido; por eso la eficiencia <b>medida</b> en la simulación converge a la <b>teórica</b>. ' +
      'El movimiento sigue las ecuaciones: vθ(r) = vi·(Rc/r)ⁿ, una vuelta desciende un paso igual a la altura de entrada <i>a</i> (N = (h + Zc/2)/a vueltas), y la migración radial de Stokes depende de dp².</p>' +
      '<p class="note"><b>PAUSA</b> congela el flujo (también con la barra espaciadora). En pausa puedes cambiar variables y ver los resultados; el movimiento se reanuda al presionar REANUDAR. <b>Paso</b> avanza un cuadro.</p>' +
      (isAR
        ? '<p class="note"><b>Modo AR:</b> apunta la cámara al marcador Hiro impreso, con buena luz y sin reflejos. Si pierdes el marcador el modelo desaparece y vuelve al reencontrarlo.</p>'
        : '<p class="note"><b>Modo Web:</b> arrastra para girar el ciclón; rueda del ratón o pellizco para acercar.</p>');

    /* ---- Ventana de ecuaciones ---- */
    var modal = el('div'); modal.id = 'modal';
    modal.innerHTML = '<div class="card">' + infoHTML() + '<p style="text-align:right"><button class="btn" id="btnCloseInfo">Cerrar</button></p></div>';
    document.body.appendChild(modal);
    $('#btnInfo').addEventListener('click', function () { modal.classList.add('open'); });
    $('#btnCloseInfo').addEventListener('click', function () { modal.classList.remove('open'); });
    modal.addEventListener('click', function (e) { if (e.target === modal) modal.classList.remove('open'); });

    /* -------- eventos de panel -------- */
    var tabs = sheet.querySelectorAll('.tab');
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        tabs.forEach(function (x) { x.classList.toggle('active', x === t); });
        sheet.querySelectorAll('.pane').forEach(function (p) { p.classList.toggle('active', p.id === 'pane-' + t.dataset.tab); });
        if (t.dataset.tab === 'res') drawChart();
      });
    });
    $('#btnToggle').addEventListener('click', function () {
      sheet.classList.toggle('collapsed');
      $('#btnToggle').textContent = sheet.classList.contains('collapsed') ? '▲ Panel' : '▼ Panel';
    });
    $('#btnToggle').textContent = sheet.classList.contains('collapsed') ? '▲ Panel' : '▼ Panel';

    var btnPause = $('#btnPause'), btnStep = $('#btnStep');
    function setPaused(b) {
      sim.setPaused(b);
      document.body.classList.toggle('is-paused', b);
      btnPause.textContent = b ? '▶ REANUDAR' : '❚❚ PAUSA';
      btnPause.setAttribute('aria-pressed', b ? 'true' : 'false');
      btnStep.disabled = !b;
    }
    btnPause.addEventListener('click', function () { setPaused(!sim.isPaused()); });
    btnStep.addEventListener('click', function () { sim.step(); });
    $('#btnReset').addEventListener('click', function () { sim.reset(); });
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA|BUTTON/.test((e.target.tagName || ''))) { e.preventDefault(); setPaused(!sim.isPaused()); }
    });

    /* -------- actualización de lecturas -------- */
    var lastRes = null;
    function syncControls(p) {
      SLIDERS.forEach(function (d) {
        var s = sliderEls[d.id];
        if (document.activeElement !== s.inp) s.inp.value = toSlider(d, p[d.id]);
        s.val.textContent = f(p[d.id], d.dec) + ' ' + d.unit;
        if (d.poly) s.wrap.style.display = p.dist === 'poly' ? '' : 'none';
      });
      ['family', 'effModel', 'dpModel', 'dist'].forEach(function (k) { $('#sel_' + k).value = p[k]; });
      $('#chkLit').checked = !!p.saltLiteral;
    }
    syncControls(P);

    function onResult(r) {
      lastRes = r;
      var p = r.params, g = r.g;
      syncControls(p);
      $('#kpis').innerHTML = '<span>d<sub>50</sub> <b>' + fsig(r.d50 * 1e6) + ' µm</b></span><span>η <b>' + f(r.etaEff * 100, 1) + ' %</b></span>' +
        '<span>ΔP <b>' + f(r.dP, 0) + ' Pa</b></span><span>v<sub>i</sub> <b>' + f(r.vi, 1) + ' m/s</b></span>';
      // régimen de velocidad
      var bg = $('#bgRegime');
      var txt = 'v<sub>i</sub>/v<sub>s</sub> = ' + f(r.ratio, 2);
      if (r.regime === 'resuspension') { bg.className = 'badge warn'; bg.innerHTML = '⚠ RESUSPENSIÓN · ' + txt + ' &gt; 1.35 → se reentrena ' + f(r.pRe * 100, 0) + ' % de lo captado'; }
      else if (r.regime === 'optimo') { bg.className = 'badge opt'; bg.innerHTML = '★ Zona óptima · ' + txt + ' ≈ 1.25 (máxima eficiencia)'; }
      else { bg.className = 'badge ok'; bg.innerHTML = '✔ Captura estable · ' + txt + ' &lt; 1.35 (sin resuspensión)'; }
      // corte
      var cut = $('#bgCut'), q = r.dpM / r.d50;
      var which = r.poly ? 'dp mediano' : 'dp';
      if (Math.abs(q - 1) < 0.03) { cut.className = 'badge opt'; cut.innerHTML = which + ' ≈ d<sub>50</sub> → η ≈ 50 %'; }
      else if (q > 1) { cut.className = 'badge ok'; cut.innerHTML = which + ' (' + fsig(r.dpM * 1e6) + ' µm) &gt; d<sub>50</sub> (' + fsig(r.d50 * 1e6) + ' µm) → predomina la captura'; }
      else { cut.className = 'badge bad'; cut.innerHTML = which + ' (' + fsig(r.dpM * 1e6) + ' µm) &lt; d<sub>50</sub> (' + fsig(r.d50 * 1e6) + ' µm) → predomina el escape'; }
      // tablas
      function rows(list) { return list.map(function (x) { return '<div>' + x[0] + '</div><div>' + x[1] + '</div>'; }).join(''); }
      $('#gPerf').innerHTML = rows([
        ['d<sub>50</sub> (' + M.EFF_MODELS[p.effModel] + ')', fsig(r.d50 * 1e6) + ' µm'],
        [r.poly ? 'η total (log-normal, σg=' + f(p.sigmaG, 2) + ')' : 'η fraccional η(dp)', f(r.etaCapture * 100, 1) + ' %'],
        ['η efectiva (con resuspensión)', f(r.etaEff * 100, 1) + ' %'],
        ['ΔP (' + M.DP_MODELS[p.dpModel] + ')', f(r.dP, 0) + ' Pa'],
        ['ΔP (Shepherd-Lapple / Bohnet)', f(r.dPshep, 0) + ' / ' + f(r.dPbohnet, 0) + ' Pa'],
        ['Potencia de ventilador (η=' + f(p.etaFan, 2) + ')', f(r.Pvent, 0) + ' W'],
        ['Velocidad equivalente W', f(r.W, 3) + ' m/s'],
        ['Velocidad de saltación V<sub>s</sub>', f(r.Vs, 2) + ' m/s'],
        ['v<sub>i</sub> / v<sub>s</sub>', f(r.ratio, 3)]
      ]);
      $('#gFlow').innerHTML = rows([
        ['Velocidad de entrada v<sub>i</sub> = Q/(a·b)', f(r.vi, 2) + ' m/s'],
        ['Velocidad de salida v<sub>e</sub> = Q/A<sub>sal</sub>', f(r.ve, 2) + ' m/s'],
        ['Diámetro hidráulico D<sub>H</sub>', f(g.DH * 1000, 1) + ' mm'],
        ['Reynolds Re = ρ·v<sub>i</sub>·D<sub>H</sub>/μ', f(r.Re, 0)],
        ['Vueltas efectivas N = (h+Z<sub>c</sub>/2)/a', f(r.N, 2) + ' (tabla: ' + r.Ntable + ')'],
        ['N<sub>H</sub> = 16·a·b/D<sub>e</sub>²', f(r.NH, 2) + ' (tabla: ' + r.NHtable + ')'],
        ['Exponente del vórtice n', f(r.n, 3)],
        ['Factor G (Leith-Licht)', f(r.G, 2) + ' (tabla: ' + r.Gtable + ')'],
        ['ρ<sub>g</sub> / μ del gas', f(r.gas.rho, 3) + ' kg/m³ / ' + (r.gas.mu * 1e6).toFixed(2) + ' µPa·s']
      ]);
      $('#gGeo').innerHTML = rows([
        ['D<sub>c</sub> (cuerpo)', f(g.Dc * 1000, 0) + ' mm'], ['a × b (entrada)', f(g.a * 1000, 0) + ' × ' + f(g.b * 1000, 0) + ' mm'],
        ['D<sub>e</sub> (salida) / S', f(g.De * 1000, 0) + ' / ' + f(g.S * 1000, 0) + ' mm'], ['h (cilindro) / Z<sub>c</sub> (cono)', f(g.h * 1000, 0) + ' / ' + f(g.Zc * 1000, 0) + ' mm'],
        ['H total / B (descarga)', f(g.H * 1000, 0) + ' / ' + f(g.B * 1000, 0) + ' mm'], ['Volumen total V<sub>T</sub>', f(g.VT * 1000, 1) + ' L'],
        ['Longitud natural L', f(g.L * 1000, 0) + ' mm']
      ]);
      if ($('#pane-res').classList.contains('active')) drawChart();
    }
    sim.on('result', onResult);
    var lastSnap = null;
    sim.on('stats', function (s) {
      lastSnap = s;
      var m = $('#measure'); if (!m || !lastRes) return;
      var th = lastRes.etaEff * 100;
      if (s.n < 20) m.innerHTML = '<b>η medida en la simulación:</b> acumulando partículas… (n = ' + s.n + ')<br><span class="note">η teórica efectiva = ' + f(th, 1) + ' %</span>';
      else m.innerHTML = '<b>η medida en la simulación:</b> ' + f(s.etaMeas * 100, 1) + ' % ± ' + f(s.ci * 100, 1) + ' <span class="note">(n = ' + s.n + ', captadas ' + s.cap + ' · escapadas ' + s.esc + ')</span><br>' +
        '<span class="note">η teórica efectiva = ' + f(th, 1) + ' % · ' + (Math.abs(s.etaMeas * 100 - th) <= s.ci * 100 + 1.5 ? 'coinciden dentro del margen estadístico ✔' : 'estabilizando (las que escapan salen antes que las captadas)…') + '</span>';
    });
    if (sim.getResult()) onResult(sim.getResult());

    /* -------- gráfico η(dp) -------- */
    function drawChart() {
      var cv = $('#chart'); if (!cv || !lastRes) return;
      var r = lastRes, ctx = cv.getContext('2d');
      var W = cv.width, H = cv.height, L = 52, R = 14, T = 16, B = 40;
      ctx.clearRect(0, 0, W, H);
      var xmin = Math.log10(0.1), xmax = Math.log10(200);
      function X(dum) { return L + (Math.log10(dum) - xmin) / (xmax - xmin) * (W - L - R); }
      function Y(e) { return T + (1 - e) * (H - T - B); }
      ctx.font = '22px system-ui, sans-serif'; ctx.fillStyle = '#9db3d1'; ctx.strokeStyle = 'rgba(160,200,255,.18)'; ctx.lineWidth = 1;
      [0, 0.25, 0.5, 0.75, 1].forEach(function (e) { ctx.beginPath(); ctx.moveTo(L, Y(e)); ctx.lineTo(W - R, Y(e)); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText((e * 100) + '', L - 6, Y(e) + 7); });
      [0.1, 1, 10, 100].forEach(function (d) { ctx.beginPath(); ctx.moveTo(X(d), T); ctx.lineTo(X(d), H - B); ctx.stroke(); ctx.textAlign = 'center'; ctx.fillText(d + '', X(d), H - B + 24); });
      ctx.fillText('dp [µm]', (L + W - R) / 2, H - 6);
      ctx.save(); ctx.translate(14, (T + H - B) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('η [%]', 0, 0); ctx.restore();
      // curva del modelo
      function curve(fn, color, dash) {
        ctx.beginPath(); ctx.setLineDash(dash || []); ctx.strokeStyle = color; ctx.lineWidth = 3;
        for (var i = 0; i <= 200; i++) { var d = Math.pow(10, xmin + (xmax - xmin) * i / 200); var x = X(d), y = Y(fn(d * 1e-6)); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.stroke(); ctx.setLineDash([]);
      }
      curve(r.etaFn, '#4cc9f0');
      if (r.pRe > 0) curve(function (d) { return r.etaFn(d) * (1 - r.pRe); }, '#ffb020', [8, 6]);
      // d50
      var xd = X(r.d50 * 1e6);
      ctx.strokeStyle = '#ffd54a'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xd, T); ctx.lineTo(xd, H - B); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#ffd54a'; ctx.textAlign = xd > W * 0.7 ? 'right' : 'left'; ctx.fillText('d50 = ' + fsig(r.d50 * 1e6) + ' µm', xd + (xd > W * 0.7 ? -6 : 6), T + 20);
      // dp actual
      var dpu = r.dpM * 1e6;
      if (r.poly) {
        var s = Math.log(r.sigmaG), x0 = X(dpu / r.sigmaG), x1 = X(dpu * r.sigmaG);
        ctx.fillStyle = 'rgba(52,209,122,.18)'; ctx.fillRect(Math.max(L, x0), T, Math.min(W - R, x1) - Math.max(L, x0), H - T - B);
      }
      var ey = r.etaFn(r.dpM);
      ctx.fillStyle = '#34d17a'; ctx.beginPath(); ctx.arc(X(dpu), Y(ey), 9, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#e8f1ff'; ctx.textAlign = X(dpu) > W * 0.7 ? 'right' : 'left';
      ctx.fillText('dp → η = ' + f(ey * 100, 0) + ' %', X(dpu) + (X(dpu) > W * 0.7 ? -14 : 14), Y(ey) + (ey > 0.85 ? 28 : -10));
    }

    /* -------- exponer para pruebas -------- */
    UI._setPaused = setPaused;
  }

  function infoHTML() {
    return '<h3>Ecuaciones usadas y notas</h3>' +
      '<p class="note">Todo se calcula en <code>js/cyclone-model.js</code> con las ecuaciones del documento «Ecuaciones para diseño de ciclones».</p>' +
      '<ul>' +
      '<li><b>Geometría:</b> a = K<sub>a</sub>D<sub>c</sub>, b = K<sub>b</sub>D<sub>c</sub>, … (Tablas 2 y 3, Koch &amp; Licht). v<sub>i</sub> = Q/(a·b), v<sub>e</sub> = Q/A<sub>sal</sub>, D<sub>H</sub> = 2ab/(a+b), Re = ρ<sub>g</sub>v<sub>i</sub>D<sub>H</sub>/μ.</li>' +
      '<li><b>Lapple:</b> d<sub>50</sub> = √(9μb / (2πN v<sub>i</sub>(ρ<sub>p</sub>−ρ<sub>g</sub>))), η = 1/(1+(d<sub>50</sub>/d<sub>p</sub>)²), N = (h+Z<sub>c</sub>/2)/a.</li>' +
      '<li><b>Caída de presión:</b> Shepherd-Lapple ΔP = ½ρ<sub>g</sub>v<sub>i</sub>²N<sub>H</sub>, N<sub>H</sub> = K·ab/D<sub>e</sub>² (K = 16 reproduce el N<sub>H</sub> de las tablas); P = Q·ΔP/η<sub>vent</sub>; y el método de Bohnet.</li>' +
      '<li><b>Leith-Licht:</b> G = 8K<sub>c</sub>/(K<sub>a</sub>K<sub>b</sub>)² (reproduce el G de las tablas), T<sub>i</sub> = ρ<sub>p</sub>d²/(18μ), η = 1 − exp[−2(G T<sub>i</sub> Q (n+1)/D<sub>c</sub>³)<sup>1/(2(n+1))</sup>].</li>' +
      '<li><b>Barth, Dietz, Bohnet:</b> según el documento (V<sub>max</sub>, L<sup>m</sup>, K<sub>0</sub>, K<sub>1</sub>, K<sub>2</sub>, Γ = 3, …).</li>' +
      '<li><b>Saltación:</b> W = (4gμ(ρ<sub>p</sub>−ρ<sub>g</sub>)/(3ρ<sub>g</sub>²))<sup>1/3</sup>; V<sub>s</sub> = 4.913·W·K<sub>b</sub><sup>0.4</sup>D<sub>c</sub><sup>0.067</sup>/(1−K<sub>b</sub>)<sup>1/3</sup>·v<sub>i</sub><sup>2/3</sup>. Máxima eficiencia en v<sub>i</sub> ≈ 1.25 V<sub>s</sub>; sin resuspensión si v<sub>i</sub>/V<sub>s</sub> &lt; 1.35.</li>' +
      '<li><b>Concentración:</b> (100−η₁)/(100−η₂) = (C₂/C₁)<sup>0.182</sup> con C₁ = 2 g/m³ (solo si C &gt; 2).</li>' +
      '<li><b>Eficiencia total:</b> η<sub>T</sub> = Σ η<sub>i</sub>·m<sub>i</sub> con distribución log-normal en masa (cada partícula representa la misma masa).</li>' +
      '</ul>' +
      '<h3>Interpretaciones donde el documento tiene erratas</h3><ul>' +
      '<li><b>Longitud natural:</b> L = 2.3·D<sub>e</sub>·(D<sub>c</sub>²/(ab))<sup>1/3</sup> (con raíz cúbica; así G reproduce exactamente la tabla).</li>' +
      '<li><b>Velocidad equivalente W:</b> raíz cúbica (el documento deja el índice como «x»).</li>' +
      '<li><b>V<sub>s</sub>:</b> el coeficiente 4.913 es la conversión a SI de Kalen-Zenz, que lleva (1−K<sub>b</sub>)<sup>1/3</sup>. La casilla «tal cual el documento» usa (1−K<sub>b</sub>).</li>' +
      '<li><b>Barth:</b> en 2·H·W·α, H es la altura de entrada (H·W = área de entrada); con la altura cilíndrica d<sub>50</sub> sale 3× mayor que los demás modelos.</li>' +
      '<li><b>Bohnet ΔP:</b> A<sub>f</sub>/(πR<sub>i</sub>√(R<sub>c</sub>R<sub>i</sub>)) usa K<sub>i</sub><sup>3/2</sup> (el documento dice 3/3) y ξ<sub>ci</sub> = 2 + 3(u<sub>θi</sub>/u<sub>i</sub>)<sup>4/3</sup> + (u<sub>θi</sub>/u<sub>i</sub>)².</li>' +
      '<li><b>Dietz:</b> se usa (D<sub>e</sub>/D)<sup>2n</sup> y l = longitud natural.</li>' +
      '</ul>' +
      '<h3>Qué es físico y qué es didáctico</h3><ul>' +
      '<li>La animación va en <b>cámara lenta</b> (los tiempos reales son de décimas de segundo); todas las velocidades guardan sus proporciones reales.</li>' +
      '<li>El destino captura/escape se sortea con η(d<sub>p</sub>) del modelo; la trayectoria usa v<sub>θ</sub>(r), paso de hélice <i>a</i> y migración de Stokes.</li>' +
      '<li>La fracción resuspendida p = 1 − 1.35/(v<sub>i</sub>/V<sub>s</sub>) para v<sub>i</sub>/V<sub>s</sub> &gt; 1.35 es un modelo didáctico: el documento solo da el umbral.</li>' +
      '</ul>';
  }
})();
