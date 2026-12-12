/* ==========================================================================
 * cyclone-sim.js  –  Componente A-Frame "cyclone-sim"
 * Geometría 3D del ciclón + partículas cuyo movimiento sale de las ecuaciones
 * de cyclone-model.js. Funciona igual en modo AR (dentro de <a-marker>) y en
 * modo Web (escena normal con cámara orbital).
 *
 * Cinemática (unidades reales × factor de "cámara lenta"):
 *   · Velocidad tangencial  vθ(r) = vi·(Rc/r)^n  (vórtice libre, n del documento);
 *     núcleo (r < De/2) en rotación de sólido rígido (Rankine).
 *   · Paso de la hélice = a (altura de entrada) ⇒ el número de vueltas en el vórtice
 *     exterior es exactamente N = (h + Zc/2)/a.
 *   · Migración radial de Stokes:  vr = Δρ·dp²·vθ²/(18 μ r)  → fija en qué fracción
 *     del recorrido la partícula llega a la pared.
 *   · Destino (captura / escape) sorteado con la eficiencia fraccional del modelo
 *     elegido, η(dp) ⇒ la eficiencia medida converge a la teórica (ley de grandes números).
 *   · Resuspensión (vi/vs > 1.35): parte de lo captado se reentrena y sale por el tubo.
 * ========================================================================== */
(function () {
  'use strict';
  var M = window.CycloneModel;
  var THREE = AFRAME.THREE;
  var PI = Math.PI, TAU = 2 * PI;
  var MAXP = 1800;
  var SPAWN_RATE = 55;                       // partículas por segundo de reloj de pared
  var COLORS = { capture: 0x34d17a, escape: 0xff5a5f, resus: 0xffb020 };

  var ST = { OFF: 0, DUCT: 1, SPIRAL: 2, CONE: 3, RISE: 4, DROP: 5, RERISE: 6 };

  function smooth(x) { x = x < 0 ? 0 : (x > 1 ? 1 : x); return x * x * (3 - 2 * x); }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }

  var DEFAULTS = {
    family: 'lapple', Dc: 0.5, Q: 0.5, TC: 20, rhoP: 2000, dp: 5,
    dist: 'mono', sigmaG: 2.0, effModel: 'lapple', dpModel: 'shepherd',
    C: 2, etaFan: 0.6, saltLiteral: false
  };

  function makeLabel(text, color) {
    var cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
    var c = cv.getContext('2d');
    c.font = 'bold 46px system-ui, Arial, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 10; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.strokeText(text, 256, 64);
    c.fillStyle = color; c.fillText(text, 256, 64);
    var tex = new THREE.CanvasTexture(cv);
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    var sp = new THREE.Sprite(mat); sp.renderOrder = 20;
    return sp;
  }

  AFRAME.registerComponent('cyclone-sim', {
    schema: { mode: { default: 'web' } },

    init: function () {
      var self = this;
      this.isAR = this.data.mode === 'ar';
      this.params = Object.assign({}, DEFAULTS);
      this.pending = null;
      this.paused = false;
      this.slow = 0.05;            // factor de cámara lenta (tiempo simulado / tiempo real de pantalla)
      this.userScale = 1;
      this.listeners = { result: [], stats: [] };
      this.res = null;
      this.geoKey = '';
      this.dirty = true;
      this.gen = 1;
      this.stats = { n: 0, cap: 0, esc: 0, resus: 0, captureTotal: 0, bed: 0 };
      this.spawnAcc = 0;
      this.nextFree = 0;
      this.statsTimer = 0;
      this.simTime = 0;

      this.root = new THREE.Group();
      this.cy = new THREE.Group();
      this.dyn = new THREE.Group();
      this.root.add(this.cy); this.cy.add(this.dyn);
      this.el.object3D.add(this.root);

      // ---- partículas ----
      var geo = new THREE.SphereGeometry(1, 8, 6);
      var mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      this.mesh = new THREE.InstancedMesh(geo, mat, MAXP);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 5;
      this.cy.add(this.mesh);
      this.dummy = new THREE.Object3D();
      this.tmpColor = new THREE.Color();
      this.col = {
        capture: new THREE.Color(COLORS.capture), escape: new THREE.Color(COLORS.escape), resus: new THREE.Color(COLORS.resus)
      };
      for (var i = 0; i < MAXP; i++) this.mesh.setColorAt(i, this.col.escape);

      // arrays de estado (estructura de arreglos)
      this.pSt = new Uint8Array(MAXP);       // estado
      this.pFate = new Uint8Array(MAXP);     // 0 escapa, 1 captada, 2 captada y resuspendida
      this.pGen = new Uint32Array(MAXP);
      this.pD = new Float32Array(MAXP);      // diámetro (m)
      this.pQ0 = new Float32Array(MAXP);     // posición radial relativa en el ancho de entrada (0 pared … 1 interior)
      this.pQy = new Float32Array(MAXP);     // posición relativa en la altura de entrada
      this.pSw = new Float32Array(MAXP);     // fracción de recorrido en que toca la pared
      this.pTh = new Float32Array(MAXP);
      this.pS = new Float32Array(MAXP);      // progreso a lo largo del descenso (0‥1 espiral, 1‥2 cono)
      this.pU = new Float32Array(MAXP);      // progreso en el ascenso por el núcleo
      this.pY = new Float32Array(MAXP);      // altura guardada (caída / reentrada)
      this.pZ = new Float32Array(MAXP);      // posición en el ducto de entrada
      this.pR = new Float32Array(MAXP);      // radio de partida de la reentrada
      this.pRad = new Float32Array(MAXP);    // radio visual (m)
      this.px = new Float32Array(MAXP); this.py = new Float32Array(MAXP); this.pz = new Float32Array(MAXP);

      this.api = {
        setParams: function (p) { self.pending = Object.assign(self.pending || {}, p); },
        getParams: function () { return Object.assign({}, self.params, self.pending || {}); },
        getResult: function () { return self.res; },
        setPaused: function (b) { self.paused = !!b; self.dirty = true; },
        isPaused: function () { return self.paused; },
        step: function () { if (self.paused) { self.advance(1 / 30); self.dirty = true; } },
        reset: function () { self.resetStats(true); },
        setSlow: function (v) { self.slow = v; },
        getSlow: function () { return self.slow; },
        setScale: function (v) { self.userScale = v; self.applyScale(); },
        on: function (ev, cb) { self.listeners[ev].push(cb); },
        getStats: function () { return self.statsSnapshot(); },
        // utilidades de prueba
        _debug: function () { return self.debugInfo(); }
      };
      window.CycloneSim = this.api;

      this.applyParams(this.params);
    },

    /* ------------------------------------------------------------------ */
    /*  Parámetros                                                         */
    /* ------------------------------------------------------------------ */
    applyParams: function (p) {
      this.params = Object.assign({}, this.params, p);
      this.res = M.compute(this.params);
      var key = this.params.family + '|' + this.params.Dc.toFixed(4);
      if (key !== this.geoKey) { this.geoKey = key; this.rebuild(); }
      this.applyScale();
      this.gen++;
      this.resetStats(false);
      this.dirty = true;
      for (var i = 0; i < this.listeners.result.length; i++) this.listeners.result[i](this.res);
    },

    applyScale: function () {
      if (!this.res) return;
      var g = this.res.g;
      var total = this.binD + g.H + this.stub;
      var fit = (this.isAR ? 1.05 : 1.8) / total;
      this.fit = fit;
      this.root.scale.setScalar(fit * this.userScale);
      this.cy.position.y = this.binD;
    },

    resetStats: function (hard) {
      this.stats.n = 0; this.stats.cap = 0; this.stats.esc = 0; this.stats.resus = 0;
      if (hard) {
        this.gen++;
        this.stats.captureTotal = 0; this.stats.bed = 0;
        for (var i = 0; i < MAXP; i++) this.pSt[i] = ST.OFF;
        this.updateBed();
        this.dirty = true;
      }
    },

    statsSnapshot: function () {
      var s = this.stats, n = s.cap + s.esc;
      var p = n ? s.cap / n : NaN;
      var ci = n ? 1.96 * Math.sqrt(Math.max(p * (1 - p), 0) / n) : NaN;
      var live = 0; for (var i = 0; i < MAXP; i++) if (this.pSt[i]) live++;
      return { n: n, cap: s.cap, esc: s.esc, etaMeas: p, ci: ci, live: live, bedTotal: s.captureTotal, paused: this.paused };
    },

    /* ------------------------------------------------------------------ */
    /*  Geometría estática (se reconstruye al cambiar familia o Dc)        */
    /* ------------------------------------------------------------------ */
    rebuild: function () {
      var d = this.dyn;
      while (d.children.length) {
        var o = d.children.pop();
        o.traverse(function (n) {
          if (n.geometry) n.geometry.dispose();
          if (n.material) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); }
        });
      }
      var g = this.res.g;
      var Rc = g.Rc, Re = g.Re, Rb = g.Rb, Zc = g.Zc, h = g.h, H = g.H, S = g.S, a = g.a, b = g.b, Dc = g.Dc;
      this.Ld = 0.9 * Dc;                      // largo visible del ducto de entrada
      this.stub = 0.6 * Dc;                    // tubo de salida sobre la tapa
      this.binD = 0.55 * Dc;                   // profundidad de la tolva colectora
      this.Rbin = Math.max(2.4 * Rb, 0.24 * Dc);
      this.yExit = H + this.stub;

      var shell = new THREE.MeshBasicMaterial({ color: 0x7fc8ff, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false });
      var shell2 = new THREE.MeshBasicMaterial({ color: 0xa6dcff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
      var lineMat = new THREE.LineBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.55 });

      function lines(pairs) {
        var arr = new Float32Array(pairs.length * 3);
        for (var i = 0; i < pairs.length; i++) { arr[3 * i] = pairs[i][0]; arr[3 * i + 1] = pairs[i][1]; arr[3 * i + 2] = pairs[i][2]; }
        var gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        return new THREE.LineSegments(gg, lineMat);
      }
      function ringPairs(R, y, seg) {
        var p = [];
        for (var i = 0; i < seg; i++) {
          var t0 = i / seg * TAU, t1 = (i + 1) / seg * TAU;
          p.push([R * Math.cos(t0), y, R * Math.sin(t0)], [R * Math.cos(t1), y, R * Math.sin(t1)]);
        }
        return p;
      }
      function meridians(R0, y0, R1, y1, n) {
        var p = [];
        for (var i = 0; i < n; i++) { var t = i / n * TAU; p.push([R0 * Math.cos(t), y0, R0 * Math.sin(t)], [R1 * Math.cos(t), y1, R1 * Math.sin(t)]); }
        return p;
      }

      // cuerpo cilíndrico y cónico
      var cyl = new THREE.Mesh(new THREE.CylinderGeometry(Rc, Rc, h, 56, 1, true), shell); cyl.position.y = Zc + h / 2; d.add(cyl);
      var cone = new THREE.Mesh(new THREE.CylinderGeometry(Rc, Rb, Zc, 56, 1, true), shell); cone.position.y = Zc / 2; d.add(cone);
      var pairs = [].concat(ringPairs(Rc, H, 64), ringPairs(Rc, Zc, 64), ringPairs(Rb, 0, 40), meridians(Rc, H, Rc, Zc, 12), meridians(Rc, Zc, Rb, 0, 12));
      d.add(lines(pairs));

      // tapa superior con orificio de salida
      var cap = new THREE.Mesh(new THREE.RingGeometry(Re, Rc, 56), shell2); cap.rotation.x = -PI / 2; cap.position.y = H; d.add(cap);

      // tubo de salida (buscador de vórtice)
      var vf = new THREE.Mesh(new THREE.CylinderGeometry(Re, Re, S + this.stub, 40, 1, true), shell2);
      vf.position.y = H - S + (S + this.stub) / 2; d.add(vf);
      d.add(lines([].concat(ringPairs(Re, H - S, 40), ringPairs(Re, this.yExit, 40), meridians(Re, H - S, Re, this.yExit, 8))));

      // ducto de entrada tangencial (a × b)
      var duct = new THREE.Mesh(new THREE.BoxGeometry(b, a, this.Ld), shell2);
      duct.position.set(Rc - b / 2, H - a / 2, -this.Ld / 2); d.add(duct);
      var ductEdges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b, a, this.Ld)), lineMat);
      ductEdges.position.copy(duct.position); d.add(ductEdges);

      // tolva colectora
      var bin = new THREE.Mesh(new THREE.CylinderGeometry(this.Rbin, this.Rbin, this.binD, 40, 1, true), shell);
      bin.position.y = -this.binD / 2; d.add(bin);
      d.add(lines([].concat(ringPairs(this.Rbin, 0, 40), ringPairs(this.Rbin, -this.binD, 40), meridians(this.Rbin, 0, this.Rbin, -this.binD, 8))));
      var neck = new THREE.Mesh(new THREE.CylinderGeometry(Rb, this.Rbin, 0.001, 24, 1, true), shell); neck.position.y = 0; d.add(neck);
      var floor = new THREE.Mesh(new THREE.CircleGeometry(this.Rbin, 40), shell2); floor.rotation.x = -PI / 2; floor.position.y = -this.binD; d.add(floor);

      // lecho de sólidos captados
      this.bed = new THREE.Mesh(new THREE.CylinderGeometry(this.Rbin * 0.97, this.Rbin * 0.97, 1, 32), new THREE.MeshBasicMaterial({ color: 0xc9a46a }));
      this.bed.visible = false; d.add(this.bed);
      this.updateBed();

      // flechas de flujo y etiquetas
      var arrowMat = new THREE.MeshBasicMaterial({ color: 0x9ad1ff });
      var inArrow = new THREE.Mesh(new THREE.ConeGeometry(0.13 * Dc * 0.6, 0.3 * Dc * 0.6, 16), arrowMat);
      inArrow.rotation.x = PI / 2; inArrow.position.set(Rc - b / 2, H - a / 2, -this.Ld - 0.12 * Dc); d.add(inArrow);
      var outArrow = new THREE.Mesh(new THREE.ConeGeometry(0.13 * Dc * 0.6, 0.3 * Dc * 0.6, 16), arrowMat);
      outArrow.position.set(0, this.yExit + 0.18 * Dc, 0); d.add(outArrow);

      function place(sp, x, y, z, w) { sp.position.set(x, y, z); sp.scale.set(w, w / 4, 1); d.add(sp); }
      place(makeLabel('ENTRADA gas + polvo', '#9ad1ff'), Rc - b / 2 - 0.15 * Dc, H + 0.32 * Dc, -this.Ld * 0.75, 1.15 * Dc);
      place(makeLabel('SALIDA gas limpio', '#ff8a8e'), 0, this.yExit + 0.5 * Dc, 0, 1.15 * Dc);
      place(makeLabel('SÓLIDOS CAPTADOS', '#7ff0b0'), 0, -this.binD - 0.2 * Dc, 0, 1.15 * Dc);
    },

    updateBed: function () {
      if (!this.bed) return;
      var frac = 1 - Math.exp(-this.stats.captureTotal / 500);
      var hBed = this.binD * 0.88 * frac;
      this.bedH = hBed;
      this.bed.visible = hBed > 1e-4;
      this.bed.scale.y = Math.max(hBed, 1e-5);
      this.bed.position.y = -this.binD + hBed / 2;
    },

    /* ------------------------------------------------------------------ */
    /*  Física de partículas                                               */
    /* ------------------------------------------------------------------ */
    rWall: function (y) {
      var g = this.res.g;
      if (y >= g.Zc) return g.Rc;
      return g.Rb + (g.Rc - g.Rb) * Math.max(y, 0) / g.Zc;
    },
    /* velocidad angular θ̇(r) [rad/s reales] */
    omega: function (r) {
      var res = this.res, g = res.g;
      if (r < g.Re) return res.vi * Math.pow(g.Rc / g.Re, res.n) / g.Re;       // núcleo: sólido rígido
      return res.vi * Math.pow(g.Rc / r, res.n) / r;                              // vórtice libre
    },

    spawn: function () {
      var res = this.res, g = res.g, p = this.params;
      var i = -1;
      for (var k = 0; k < MAXP; k++) {
        var j = (this.nextFree + k) % MAXP;
        if (this.pSt[j] === ST.OFF) { i = j; this.nextFree = (j + 1) % MAXP; break; }
      }
      if (i < 0) return;
      var d = res.dpM;
      if (res.poly) d = res.dpM * Math.exp(Math.log(res.sigmaG) * M.normalSample(Math.random(), Math.random()));
      d = clamp(d, 0.05e-6, 500e-6);
      var q0 = Math.random(), qy = Math.random();
      var pc = res.etaFn(d);
      var captured = Math.random() < pc;
      var fate = captured ? (Math.random() < res.pRe ? 2 : 1) : 0;
      // migración de Stokes durante N vueltas: Λ = π·N·Δρ·d²·vi/(9μ)
      var Lambda = PI * g.N * (p.rhoP - res.gas.rho) * d * d * res.vi / (9 * res.gas.mu);
      var sw = clamp((q0 * g.b) / Math.max(Lambda, 1e-12), 0.12, 0.9);
      this.pSt[i] = ST.DUCT; this.pFate[i] = fate; this.pGen[i] = this.gen; this.pD[i] = d;
      this.pQ0[i] = q0; this.pQy[i] = qy; this.pSw[i] = sw;
      this.pTh[i] = 0; this.pS[i] = 0; this.pU[i] = 0; this.pZ[i] = -this.Ld;
      var rad = g.Rc * 0.034 * Math.pow(d / 5e-6, 0.22);
      this.pRad[i] = clamp(rad, g.Rc * 0.018, g.Rc * 0.07);
      this.mesh.setColorAt(i, fate === 0 ? this.col.escape : (fate === 1 ? this.col.capture : this.col.resus));
      this.mesh.instanceColor.needsUpdate = true;
    },

    finish: function (i, captured) {
      var st = this.stats;
      if (this.pGen[i] === this.gen) { if (captured) st.cap++; else st.esc++; }
      if (captured) { st.captureTotal++; this.updateBed(); }
      this.pSt[i] = ST.OFF;
    },

    advance: function (dtWall) {
      var res = this.res, g = res.g;
      var dtr = dtWall * this.slow;                   // segundos reales simulados
      this.simTime += dtr;
      this.spawnAcc += dtWall * SPAWN_RATE;
      while (this.spawnAcc >= 1) { this.spawn(); this.spawnAcc -= 1; }

      var Rc = g.Rc, H = g.H, a = g.a, b = g.b, Zc = g.Zc, N = g.N;
      var yI = H - a / 2, yT = yI - N * a;
      yT = Math.max(yT, 0.12 * Zc);
      var dY = yT - yI;                                 // negativo
      var rc = 0.7 * g.Re;
      var yExit = this.yExit;
      var vd = 0.3 * res.vi;                            // velocidad de caída por la tubería de descarga
      var TWO_PI_N = TAU * N;

      for (var i = 0; i < MAXP; i++) {
        var st = this.pSt[i];
        if (!st) continue;
        var r = 0, y = 0, th = this.pTh[i], x, z, fate = this.pFate[i];

        if (st === ST.DUCT) {
          this.pZ[i] += res.vi * dtr;
          y = H - this.pQy[i] * a;
          x = Rc - this.pQ0[i] * b; z = Math.min(this.pZ[i], 0);
          if (this.pZ[i] >= 0) { this.pSt[i] = ST.SPIRAL; this.pS[i] = 0; this.pTh[i] = 0; }
          this.px[i] = x; this.py[i] = y; this.pz[i] = z;
          continue;
        }

        if (st === ST.SPIRAL) {
          var s = this.pS[i];
          var off = (H - this.pQy[i] * a) - yI;                  // desfase vertical respecto al centro del ducto
          y = yI + dY * s + off;
          var r0 = Rc - this.pQ0[i] * b;
          if (fate >= 1) {
            var f = smooth(s / this.pSw[i]);
            r = r0 + (Rc * 0.975 - r0) * f;
          } else {
            var f2 = smooth((s - 0.15) / 0.85);
            r = r0 + (rc - r0) * f2;
          }
          r = Math.min(r, 0.97 * this.rWall(y));
          var w = this.omega(r);
          th += w * dtr; s += w * dtr / TWO_PI_N;
          this.pTh[i] = th; this.pS[i] = s;
          if (s >= 1) {
            this.pS[i] = 1; this.pU[i] = 0;
            if (fate >= 1) { this.pSt[i] = ST.CONE; this.pS[i] = 1; this.pY[i] = Math.max(yT + off, 0.05 * Zc); }
            else { this.pSt[i] = ST.RISE; this.pY[i] = y; this.pR[i] = r; }
          }
        } else if (st === ST.CONE) {
          // desciende pegada a la pared del cono con el mismo paso de hélice (a por vuelta)
          var yS = this.pY[i];                                     // altura al entrar al cono
          var sc = this.pS[i];
          y = yS * (2 - sc);
          r = 0.975 * this.rWall(y);
          var w2 = this.omega(Math.max(r, g.Re * 0.5));
          th += w2 * dtr; this.pTh[i] = th;
          sc += (a / TAU) * w2 * dtr / Math.max(yS, 1e-4);
          this.pS[i] = sc;
          if (fate === 2 && sc >= 1.85) { this.pSt[i] = ST.RERISE; this.pU[i] = 0; this.pY[i] = y; this.pR[i] = r; }
          else if (sc >= 2) { this.pSt[i] = ST.DROP; this.pY[i] = 0; }
        } else if (st === ST.RISE || st === ST.RERISE) {
          var yS2 = this.pY[i], span = yExit - yS2;
          var u = this.pU[i] + res.ve * dtr / Math.max(span, 1e-4);
          this.pU[i] = u;
          y = yS2 + span * Math.min(u, 1);
          var rStart = this.pR[i];
          var blend = st === ST.RISE ? smooth(u / 0.08) : smooth(u / 0.35);
          r = rStart + (rc - rStart) * blend;
          r = Math.min(r, 0.85 * this.rWall(y));
          th += this.omega(Math.max(r, 1e-4)) * dtr; this.pTh[i] = th;
          if (u >= 1) { this.finish(i, false); this.px[i] = 0; this.py[i] = 0; this.pz[i] = 0; continue; }
        } else if (st === ST.DROP) {
          this.pY[i] -= vd * dtr;
          y = this.pY[i]; r = 0.45 * g.Rb;
          var top = -this.binD + this.bedH;
          if (y <= top) { this.finish(i, true); continue; }
          // la caída se hace en el eje de la tubería de descarga
        }
        x = r * Math.cos(th); z = r * Math.sin(th);
        this.px[i] = x; this.py[i] = y; this.pz[i] = z;
      }
    },

    renderParticles: function () {
      var dm = this.dummy, mesh = this.mesh;
      for (var i = 0; i < MAXP; i++) {
        if (!this.pSt[i]) { dm.position.set(0, 0, 0); dm.scale.setScalar(0); }
        else { dm.position.set(this.px[i], this.py[i], this.pz[i]); dm.scale.setScalar(this.pRad[i]); }
        dm.updateMatrix();
        mesh.setMatrixAt(i, dm.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },

    /* ------------------------------------------------------------------ */
    tick: function (time, dtMs) {
      if (this.pending) { var p = this.pending; this.pending = null; this.applyParams(p); }
      var dtWall = Math.min(dtMs / 1000, 0.05);
      if (!this.paused) { this.advance(dtWall); this.dirty = true; }
      if (this.dirty) { this.renderParticles(); this.dirty = false; }
      this.statsTimer += dtMs;
      if (this.statsTimer > 250) {
        this.statsTimer = 0;
        var snap = this.statsSnapshot();
        for (var i = 0; i < this.listeners.stats.length; i++) this.listeners.stats[i](snap);
      }
    },

    debugInfo: function () {
      var counts = {}, sample = [];
      for (var i = 0; i < MAXP; i++) {
        var s = this.pSt[i]; counts[s] = (counts[s] || 0) + 1;
        if (s && sample.length < 6) sample.push([i, s, +this.px[i].toFixed(4), +this.py[i].toFixed(4), +this.pz[i].toFixed(4)]);
      }
      var pos = 0; for (i = 0; i < MAXP; i++) if (this.pSt[i]) pos += this.px[i] + 3 * this.py[i] + 7 * this.pz[i];
      return { counts: counts, sample: sample, checksum: pos, simTime: this.simTime, gen: this.gen, paused: this.paused, stats: this.statsSnapshot() };
    }
  });
})();
