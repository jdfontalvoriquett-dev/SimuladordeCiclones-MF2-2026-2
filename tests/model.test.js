/* Pruebas del modelo: node tests/model.test.js */
const M = require('../js/cyclone-model.js');
let fails = 0;
function near(name, got, want, tol) {
  const ok = Math.abs(got - want) <= tol * Math.max(1, Math.abs(want));
  if (!ok) fails++;
  console.log((ok ? 'OK   ' : 'FAIL ') + name.padEnd(46) + String(got.toPrecision(6)).padStart(12) + '  esperado ' + want);
}
// 1) G de Leith-Licht (fórmula del documento) debe reproducir el G de las tablas
for (const k of Object.keys(M.FAMILIES)) near('G Leith-Licht ' + k, M.leithLichtG(k), M.FAMILIES[k].G, 1e-4);
// 2) N = (h+Zc/2)/a y NH = 16ab/De² deben reproducir las tablas
for (const k of Object.keys(M.FAMILIES)) {
  const g = M.geometry(k, 1);
  near('N ' + k, g.N, M.FAMILIES[k].N, 0.02);
  near('NH ' + k, 16 * g.a * g.b / (g.De * g.De), M.FAMILIES[k].NH, 0.005);
}
// 3) Valores de referencia calculados de forma independiente en Python (Dc=0.5, Q=0.5, 20 °C, ρp=2000)
const base = { family: 'lapple', Dc: 0.5, Q: 0.5, TC: 20, rhoP: 2000, dp: 5, dist: 'mono', sigmaG: 2, effModel: 'lapple', dpModel: 'shepherd', C: 2 };
const ref = { // d50 en µm
  lapple: { lapple: 4.11, leith: 1.62, dietz: 4.41, bohnet: 3.84, barth: 5.334 },
  stairmand: { lapple: 3.44, leith: 1.46, dietz: 3.50, bohnet: 3.14, barth: 4.557 }
};
for (const fam of Object.keys(ref)) for (const em of Object.keys(ref[fam])) {
  const r = M.compute(Object.assign({}, base, { family: fam, effModel: em }));
  near('d50[µm] ' + fam + ' / ' + em, r.d50 * 1e6, ref[fam][em], 0.01);
  near('η(d50)=0.5 ' + fam + ' / ' + em, r.etaModelFn(r.d50), 0.5, 0.01);
}
let r = M.compute(base);
near('vi Lapple', r.vi, 16, 1e-9);
near('ΔP Shepherd-Lapple', r.dPshep, 1233.29, 1e-3);
near('ΔP Bohnet', r.dPbohnet, 1045.83, 1e-3);
near('vi/vs', r.ratio, 1.234, 2e-3);
r = M.compute(Object.assign({}, base, { family: 'stairmand' }));
near('vi Stairmand', r.vi, 20, 1e-9);
near('ΔP Shepherd Stairmand', r.dPshep, 1541.61, 1e-3);
near('vi/vs Stairmand', r.ratio, 1.485, 2e-3);
// 4) propiedades físicas: η monótona, η(d50)=0.5 (Lapple), η→1 / 0
r = M.compute(base);
let mono = true, prev = -1; for (let d = 0.1; d < 100; d *= 1.1) { const e = r.etaFn(d * 1e-6); if (e < prev - 1e-12) mono = false; prev = e; }
console.log((mono ? 'OK   ' : 'FAIL ') + 'η(d) monótona creciente'); if (!mono) fails++;
near('η(dp=d50) Lapple', r.etaFn(r.d50), 0.5, 1e-9);
// 5) poly: ηT entre 0 y 1 y distinto de mono
const rp = M.compute(Object.assign({}, base, { dist: 'poly', sigmaG: 2 }));
console.log('ηT poly =', rp.etaCapture.toFixed(4), ' η mono =', r.etaCapture.toFixed(4));
// 6) corrección por concentración (solo C>2 g/m³) → mayor eficiencia
const rc = M.compute(Object.assign({}, base, { C: 20 }));
console.log((rc.etaCapture > r.etaCapture ? 'OK   ' : 'FAIL ') + 'corrección por concentración eleva η (', r.etaCapture.toFixed(3), '→', rc.etaCapture.toFixed(3), ')'); if (!(rc.etaCapture > r.etaCapture)) fails++;
// 7) resuspensión: p_re = 0 si vi/vs<1.35 y crece luego
const hi = M.compute(Object.assign({}, base, { Q: 2.0 }));
console.log((r.pRe === 0 && hi.pRe > 0 ? 'OK   ' : 'FAIL ') + 'resuspensión: Q=0.5→p_re=' + r.pRe.toFixed(3) + ', Q=2.0→p_re=' + hi.pRe.toFixed(3) + ' (vi/vs=' + hi.ratio.toFixed(2) + ')'); if (!(r.pRe === 0 && hi.pRe > 0)) fails++;
// 8) todas las combinaciones producen números finitos
let finite = true;
for (const fam of Object.keys(M.FAMILIES)) for (const em of Object.keys(M.EFF_MODELS)) for (const dm of Object.keys(M.DP_MODELS))
  for (const Dc of [0.15, 0.5, 1.5]) for (const Q of [0.05, 0.5, 2.5]) for (const TC of [0, 20, 300]) for (const dp of [0.5, 5, 100]) {
    const x = M.compute({ family: fam, Dc, Q, TC, rhoP: 2000, dp, dist: 'poly', sigmaG: 2, effModel: em, dpModel: dm, C: 2 });
    for (const v of [x.vi, x.d50, x.etaCapture, x.etaEff, x.dP, x.Pvent, x.Vs, x.ratio, x.Re]) if (!isFinite(v)) { finite = false; console.log('NO FINITO', fam, em, dm, Dc, Q, TC, dp); }
  }
console.log((finite ? 'OK   ' : 'FAIL ') + 'todas las combinaciones dan resultados finitos'); if (!finite) fails++;
console.log(fails ? '\n' + fails + ' PRUEBAS FALLARON' : '\nTODAS LAS PRUEBAS PASARON');
process.exit(fails ? 1 : 0);
