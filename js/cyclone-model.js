/* ==========================================================================
 * cyclone-model.js
 * Modelo matemático del ciclón (sin dependencias, sin DOM).
 * Todas las ecuaciones provienen del documento "Ecuaciones para diseño de ciclones":
 *   - Geometría estándar (Tablas 2 y 3, Koch & Licht 1977)  → FAMILIES
 *   - Ecuaciones generales de flujo (vi, ve, DH, Re, volúmenes)
 *   - Lapple (d50, eficiencia fraccional, Shepherd-Lapple ΔP, potencia de ventilador)
 *   - Leith-Licht (G, n, N, tiempo de relajación, eficiencia fraccional)
 *   - Barth, Dietz, Bohnet (d50/eficiencia y ΔP de Bohnet)
 *   - Velocidad equivalente (W) y velocidad de saltación (Vs) + criterios 1.25 / 1.35
 *   - Correcciones por concentración, eficiencia total (distribución log-normal)
 * Funciona en el navegador (window.CycloneModel) y en Node (module.exports).
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CycloneModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PI = Math.PI;
  var GRAV = 9.81;          // m/s²
  var R_GAS = 8.314;        // J/(mol K)
  var M_AIR = 0.02897;      // kg/mol
  var P_ATM = 101325;       // Pa
  var K_SHEPHERD = 16;      // constante geométrica de Shepherd-Lapple (reproduce NH de las tablas)
  var C_REF = 2;            // g/m³, concentración de referencia del documento
  var RATIO_OPT = 1.25;     // vi ≈ 1.25 vs → máxima eficiencia
  var RATIO_MAX = 1.35;     // vi/vs < 1.35 → sin resuspensión

  /* ---------------- Tablas 2 y 3 del documento (proporciones respecto a Dc) --------------- */
  var FAMILIES = {
    lapple:    { label: 'Lapple',            type: 'Convencional',  Ka: 0.5,   Kb: 0.25,  Ks: 0.625, Ke: 0.5, Kh: 2.0,   Kz: 2.0,   KB: 0.25,  G: 402.88, NH: 8.0,  N: 6.0 },
    swiftC:    { label: 'Swift (conv.)',     type: 'Convencional',  Ka: 0.5,   Kb: 0.25,  Ks: 0.6,   Ke: 0.5, Kh: 1.75,  Kz: 2.0,   KB: 0.4,   G: 381.79, NH: 8.0,  N: 5.5 },
    peterson:  { label: 'Peterson-Whitby',   type: 'Convencional',  Ka: 0.583, Kb: 0.208, Ks: 0.583, Ke: 0.5, Kh: 1.333, Kz: 1.837, KB: 0.5,   G: 342.29, NH: 7.76, N: 3.9 },
    zenz:      { label: 'Zenz',              type: 'Convencional',  Ka: 0.5,   Kb: 0.25,  Ks: 0.75,  Ke: 0.5, Kh: 2.0,   Kz: 2.0,   KB: 0.25,  G: 425.41, NH: 8.0,  N: 6.0 },
    stairmand: { label: 'Stairmand',         type: 'Alta eficiencia', Ka: 0.5, Kb: 0.2,   Ks: 0.5,   Ke: 0.5, Kh: 1.5,   Kz: 2.5,   KB: 0.375, G: 551.22, NH: 6.4,  N: 5.5 },
    swiftHE:   { label: 'Swift (alta ef.)',  type: 'Alta eficiencia', Ka: 0.44, Kb: 0.21,  Ks: 0.5,   Ke: 0.4, Kh: 1.4,   Kz: 2.5,   KB: 0.4,   G: 698.65, NH: 9.24, N: 6.0 },
    echeverri: { label: 'Echeverri',         type: 'Alta eficiencia', Ka: 0.5, Kb: 0.2,   Ks: 0.625, Ke: 0.5, Kh: 1.5,   Kz: 2.5,   KB: 0.375, G: 585.71, NH: 6.4,  N: 5.5 }
  };

  var EFF_MODELS = {
    lapple: 'Lapple',
    leith:  'Leith-Licht',
    barth:  'Barth',
    dietz:  'Dietz',
    bohnet: 'Bohnet'
  };
  var DP_MODELS = { shepherd: 'Shepherd-Lapple', bohnet: 'Bohnet' };

  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }

  /* ---------------- Propiedades del gas (aire) ---------------- */
  function gasProps(T) {
    var mu = 1.458e-6 * Math.pow(T, 1.5) / (T + 110.4);   // Sutherland, Pa·s
    var rho = P_ATM * M_AIR / (R_GAS * T);                  // gas ideal, kg/m³
    return { mu: mu, rho: rho };
  }

  /* ---------------- Geometría: a = Ka·Dc, ... (Ecuaciones generales) ---------------- */
  function geometry(famKey, Dc) {
    var f = FAMILIES[famKey];
    var g = {
      Dc: Dc, a: f.Ka * Dc, b: f.Kb * Dc, S: f.Ks * Dc, De: f.Ke * Dc,
      h: f.Kh * Dc, B: f.KB * Dc, H: (f.Kh + f.Kz) * Dc
    };
    g.Zc = g.H - g.h;                                          // Zc = H − h = (KH − Kh)·Dc
    g.Rc = Dc / 2; g.Re = g.De / 2; g.Rb = g.B / 2;
    g.Vcil = PI * Dc * Dc / 4 * g.h;                           // volumen cilíndrico
    g.Vcono = PI * g.Zc / 12 * (Dc * Dc + Dc * g.B + g.B * g.B); // volumen cónico
    g.VT = g.Vcil + g.Vcono;
    g.Ain = g.a * g.b;                                         // A_entrada
    g.Aout = PI * g.De * g.De / 4;                             // A_salida
    g.DH = 2 * g.a * g.b / (g.a + g.b);                        // diámetro hidráulico
    g.N = (g.h + g.Zc / 2) / g.a;                              // N = (1/a)(h + Zc/2)
    // longitud natural del ciclón  L = 2.3·De·(Dc²/(a·b))^(1/3)
    g.L = 2.3 * g.De * Math.pow(Dc * Dc / (g.a * g.b), 1 / 3);
    return g;
  }

  /* ---------------- Leith-Licht: factor de configuración G ----------------
   * G = 8·Kc / (Ka·Kb)² , Kc = (V_SC + V_R/2) / Dc³   (adimensional → se evalúa con Dc = 1) */
  var _gCache = {};
  function leithLichtG(famKey) {
    if (_gCache[famKey] !== undefined) return _gCache[famKey];
    var g = geometry(famKey, 1.0);
    var Dc = 1, a = g.a, b = g.b, S = g.S, De = g.De, h = g.h, B = g.B, Zc = g.Zc, L = g.L;
    var KL = Dc - (Dc - B) * (S + L - h) / Zc;                               // factor de dimensiones lineales
    var VSC = PI / 4 * (S - a / 2) * (Dc * Dc - De * De);                    // volumen sobre la salida
    var VR = PI * Dc * Dc / 4 * (h - S)
           + PI * Dc * Dc / 12 * (L + S - h) * (1 + KL / Dc + Math.pow(KL / Dc, 2))
           - PI * De * De * L / 4;                                           // volumen sobre la longitud natural
    var Kc = (VSC + VR / 2) / Math.pow(Dc, 3);
    var G = 8 * Kc / Math.pow(a / Dc * (b / Dc), 2);
    _gCache[famKey] = G;
    return G;
  }

  /* exponente del vórtice (tal como aparece en el documento) */
  function vortexExponent(Dc, S, T) {
    return 1 - (1 - 0.67 * Math.pow(Dc, 0.14) * Math.pow(S / Dc, 0.3)) * Math.pow(T / 283, 0.3);
  }

  /* bisección: d tal que eta(d) = 0.5 (eta creciente en d) */
  function d50ByBisection(etaFn) {
    var lo = 1e-9, hi = 1e-2, mid = 1e-6;
    for (var i = 0; i < 80; i++) {
      mid = Math.sqrt(lo * hi);
      if (etaFn(mid) < 0.5) lo = mid; else hi = mid;
    }
    return mid;
  }

  /* ---------------- Modelos de eficiencia ----------------
   * Cada uno devuelve { d50, eta(d) } con d en metros y eta en [0,1]. */
  function modelLapple(g, o) {
    var d50 = Math.sqrt(9 * o.mu * g.b / (2 * PI * g.N * o.vi * (o.rhoP - o.rhoG)));
    return { d50: d50, eta: function (d) { var r = d50 / d; return 1 / (1 + r * r); } };
  }

  function modelLeith(g, o) {
    var G = leithLichtG(o.family), n = o.n, Q = o.Q, Dc = g.Dc;
    var eta = function (d) {
      var Ti = o.rhoP * d * d / (18 * o.mu);                    // tiempo de relajación
      var arg = G * Ti * Q * (n + 1) / Math.pow(Dc, 3);
      return clamp(1 - Math.exp(-2 * Math.pow(arg, 1 / (2 * (n + 1)))), 0, 1);
    };
    return { d50: d50ByBisection(eta), eta: eta, G: G };
  }

  function barthParams(g, o) {
    var V0 = 4 * o.Q / (PI * g.De * g.De);                      // velocidad de salida
    var W = g.b, D = g.Dc;
    var alpha = 1 - 1.2 * W / D;                                 // factor de contracción
    var L = g.L, Lm;                                             // longitud efectiva
    if (g.De <= g.B) Lm = L - g.S;
    else Lm = ((L - g.h) * (D - g.De)) / (D - g.B) + (g.h - g.S);
    var lambda = 0.02;
    // En Barth, H·W es el área de entrada → H = altura de entrada (a)
    var Vmax = V0 * ((g.De / 2) * (D - W) * PI) / (2 * g.a * W * alpha + Lm * (D - W) * PI * lambda);
    return { V0: V0, alpha: alpha, Lm: Lm, Vmax: Vmax };
  }
  function modelBarth(g, o) {
    var p = barthParams(g, o);
    var d50 = Math.sqrt(9 * o.mu * o.Q / (PI * p.Lm * o.rhoP * p.Vmax * p.Vmax));
    var eta = function (d) {
      var ratio = PI * p.Lm * o.rhoP * p.Vmax * p.Vmax * d * d / (9 * o.mu * o.Q);   // VJ / VJ^PC
      return 1 / (1 + Math.pow(ratio, -3.2));
    };
    return { d50: d50, eta: eta, Vmax: p.Vmax, Lm: p.Lm };
  }

  function modelDietz(g, o) {
    var n = o.n, D = g.Dc, De = g.De, l = g.L, S = g.S, a = g.a, b = g.b;
    var r = Math.pow(De / D, 2 * n);
    var eta = function (d) {
      var X = 9 * o.mu * a * b / (PI * o.rhoP * l * d * d * o.vi);
      var K0 = 0.5 * (1 + r * (1 + X)), K1 = 0.5 * (1 - r * (1 + X)), K2 = r;
      var e = 1 - (K0 - Math.sqrt(K1 * K1 + K2)) * Math.exp(-PI * (2 * S - a) * o.rhoP * d * d * o.vi / (18 * o.mu * a * b));
      return clamp(e, 0, 1);
    };
    return { d50: d50ByBisection(eta), eta: eta };
  }

  /* Bohnet: relaciones K (Ki = De/Dc, KL = h/Dc, KZ = Zc/Dc, KS = S/Dc, KB = b/Dc, KH = a/Dc) */
  function bohnetCalc(g, o) {
    var Dc = g.Dc, Ki = g.De / Dc, KL = g.h / Dc, KZ = g.Zc / Dc, KS = g.S / Dc, KBi = g.b / Dc, KH = g.a / Dc;
    var AeAi = 4 / PI * KBi * KH / (Ki * Ki);
    var RiRe = Ki / (1 - KBi);
    var AfAi = -1 + 4 * KS / Ki + (1 / (Ki * Ki)) * (1 + 4 * KL + 2 * KZ * (1 + KS));
    var Uce = o.Q / (KBi * KH * Dc * Dc);                         // velocidad de entrada
    var Uci = 4 * o.Q / (Ki * Ki * PI * Dc * Dc);                 // velocidad de salida
    var Ce = 1 - (0.680 - 0.151 * Ki * Ki / (KBi * KH)) * Math.pow(KBi, 1 / 3);
    var Ucc = Uce / (0.889 - 0.408 * KBi);                        // velocidad en las paredes
    var Rec = o.rhoG * Ucc * Dc / o.mu;
    var cf = 2.5e-3 + 144 / Rec;
    var Ucri = o.Q / (PI * Dc * Dc * Ki * (KL + KZ - KS));
    var ratio = 1 / (Ce * AeAi * RiRe + cf * AfAi * Math.sqrt(RiRe));   // Uθi / Uci
    var Uthi = ratio * Uci;
    var dc = 2.846 * Math.sqrt(Ucri * o.mu * Ki * Dc / ((o.rhoP - o.rhoG) * Uthi * Uthi));
    // caída de presión de Bohnet
    var Afp = (1 / Math.pow(Ki, 1.5)) * (1 - Ki * Ki + 4 * (Ki * KS + KL) + 2 * KZ * (1 + KS)); // Af/(π Ri √(Rc Ri))
    var inner = 1 - cf * Afp * ratio;
    var xice = inner > 0 ? Ki * (Math.pow(inner, -2) - 1) * ratio * ratio : NaN;   // Ri/Rc = Ki
    var xici = 2 + 3 * Math.pow(ratio, 4 / 3) + ratio * ratio;
    var xi = xice + xici;
    var dP = xi * 0.5 * o.rhoG * Uci * Uci;
    return { dc: dc, ratio: ratio, Uthi: Uthi, Uci: Uci, Ucri: Ucri, xi: xi, xice: xice, xici: xici, dP: dP, cf: cf, Ce: Ce };
  }
  function modelBohnet(g, o) {
    var b = bohnetCalc(g, o), GAMMA = 3, dc = b.dc;
    var eta = function (d) {
      var x = d / dc;
      if (x <= 1 / GAMMA) return 0;
      if (x >= GAMMA) return 1;
      return 0.5 + 0.5 * Math.cos(PI * (1 - Math.log(GAMMA * x) / Math.log(GAMMA * GAMMA)));
    };
    return { d50: dc, eta: eta, bohnet: b };
  }

  /* ---------------- Utilidades de distribución ---------------- */
  function normalCdfInvSample(u1, u2) {                           // Box-Muller
    return Math.sqrt(-2 * Math.log(Math.max(u1, 1e-12))) * Math.cos(2 * PI * u2);
  }
  /* eficiencia total ηT = Σ ηi·mi con distribución log-normal en masa (mediana = dp, σg) */
  function totalEfficiencyLogNormal(etaFn, dpMedian, sigmaG, steps) {
    steps = steps || 241;
    var s = Math.log(sigmaG), sum = 0, wsum = 0;
    for (var i = 0; i < steps; i++) {
      var z = -4 + 8 * i / (steps - 1);
      var w = Math.exp(-0.5 * z * z);
      sum += w * etaFn(dpMedian * Math.exp(s * z));
      wsum += w;
    }
    return sum / wsum;
  }

  /* corrección por concentración: (100−η1)/(100−η2) = (C2/C1)^0.182, solo si C2 > C1 */
  function concentrationCorrection(eta, C) {
    if (C <= C_REF) return eta;
    return 1 - (1 - eta) * Math.pow(C_REF / C, 0.182);
  }

  /* ---------------- Cálculo principal ----------------
   * p = { family, Dc[m], Q[m³/s], TC[°C], rhoP[kg/m³], dp[µm], dist:'mono'|'poly', sigmaG,
   *       effModel, dpModel, C[g/m³], etaFan, saltLiteral }                                   */
  function compute(p) {
    var T = p.TC + 273.15;
    var gas = gasProps(T);
    var g = geometry(p.family, p.Dc);
    var fam = FAMILIES[p.family];
    var vi = p.Q / g.Ain;                                           // Q = A_entrada · vi
    var ve = p.Q / g.Aout;                                          // ve = Q / A_salida
    var Re = gas.rho * vi * g.DH / gas.mu;
    var n = vortexExponent(g.Dc, g.S, T);
    var o = { family: p.family, Q: p.Q, vi: vi, mu: gas.mu, rhoG: gas.rho, rhoP: p.rhoP, n: n, T: T };

    var models = {
      lapple: function () { return modelLapple(g, o); },
      leith:  function () { return modelLeith(g, o); },
      barth:  function () { return modelBarth(g, o); },
      dietz:  function () { return modelDietz(g, o); },
      bohnet: function () { return modelBohnet(g, o); }
    };
    var m = models[p.effModel || 'lapple']();
    var bohnet = (p.effModel === 'bohnet') ? m.bohnet : bohnetCalc(g, o);

    // eficiencia de captura (modelo + corrección por concentración)
    var C = p.C == null ? C_REF : p.C;
    var etaFn = function (d) { return clamp(concentrationCorrection(m.eta(d), C), 0, 1); };

    // caída de presión
    var NH = K_SHEPHERD * g.a * g.b / (g.De * g.De);                 // N_H = K·a·b/De²
    var dPshep = 0.5 * gas.rho * vi * vi * NH;                       // ΔP = ½ ρg vi² N_H
    var dP = (p.dpModel === 'bohnet') ? bohnet.dP : dPshep;
    var etaFan = p.etaFan || 0.6;
    var Pvent = p.Q * dP / etaFan;                                   // P = Q·ΔP/η

    // velocidad equivalente y de saltación
    var W = Math.pow(4 * GRAV * gas.mu * (p.rhoP - gas.rho) / (3 * gas.rho * gas.rho), 1 / 3);
    var Kb = fam.Kb;
    var Vs = 4.913 * W * Math.pow(Kb, 0.4) * Math.pow(g.Dc, 0.067) / (p.saltLiteral ? (1 - Kb) : Math.pow(1 - Kb, 1 / 3)) * Math.pow(vi, 2 / 3);
    var ratio = vi / Vs;
    var pRe = ratio > RATIO_MAX ? 1 - RATIO_MAX / ratio : 0;         // modelo didáctico de resuspensión
    var regime = ratio > RATIO_MAX ? 'resuspension' : (Math.abs(ratio - RATIO_OPT) <= 0.05 ? 'optimo' : 'estable');

    // eficiencia
    var dpM = p.dp * 1e-6;
    var poly = p.dist === 'poly';
    var etaCapture = poly ? totalEfficiencyLogNormal(etaFn, dpM, p.sigmaG || 2) : etaFn(dpM);
    var etaEff = etaCapture * (1 - pRe);

    // tiempo de residencia / migración de Stokes (para la animación)
    var tRes = g.N * PI * g.Dc / vi;                                 // N vueltas a vi

    return {
      params: p, T: T, gas: gas, g: g, fam: fam, vi: vi, ve: ve, Re: Re, n: n, N: g.N,
      NH: NH, NHtable: fam.NH, Ntable: fam.N, G: leithLichtG(p.family), Gtable: fam.G,
      d50: m.d50, etaFn: etaFn, etaModelFn: m.eta, etaCapture: etaCapture, etaEff: etaEff,
      dP: dP, dPshep: dPshep, dPbohnet: bohnet.dP, Pvent: Pvent, bohnet: bohnet,
      W: W, Vs: Vs, ratio: ratio, pRe: pRe, regime: regime, tRes: tRes, C: C,
      extra: m, dpM: dpM, poly: poly, sigmaG: p.sigmaG || 2
    };
  }

  return {
    FAMILIES: FAMILIES, EFF_MODELS: EFF_MODELS, DP_MODELS: DP_MODELS,
    RATIO_OPT: RATIO_OPT, RATIO_MAX: RATIO_MAX, C_REF: C_REF,
    gasProps: gasProps, geometry: geometry, leithLichtG: leithLichtG, vortexExponent: vortexExponent,
    compute: compute, totalEfficiencyLogNormal: totalEfficiencyLogNormal,
    concentrationCorrection: concentrationCorrection, normalSample: normalCdfInvSample, clamp: clamp
  };
});
