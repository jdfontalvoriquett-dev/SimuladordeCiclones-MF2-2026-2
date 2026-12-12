# Simulador bimodal de ciclones (AR + Web 3D)

Simulador web de un **ciclón separador gas-sólido** en Realidad Aumentada (**A-Frame + AR.js + marcador Hiro**) y en modo Web 3D.
Ecuaciones: documento «Ecuaciones para diseño de ciclones» (Lapple, Leith-Licht, Barth, Dietz, Bohnet, saltación, concentración).

| Archivo | Qué es |
|---|---|
| `index.html` | Inicio: elegir modo, marcador Hiro y **código QR** (se genera solo con la URL pública) |
| `ar.html` | **Modo AR**: cámara + marcador Hiro |
| `web.html` | **Modo Web 3D**: sin cámara (arrastrar = girar, rueda/pellizco = zoom) |
| `js/cyclone-model.js` | Todas las ecuaciones (sin dependencias) |
| `js/cyclone-sim.js` | Geometría 3D y física de partículas |
| `js/ui.js` | Sliders, **botón de PAUSA**, resultados, gráfico η(dp) |
| `lib/`, `data/` | A-Frame 1.3.0, AR.js 3.4.5, patrón Hiro y parámetros de cámara **locales** (no depende de CDN) |
| `img/hiro.png` | Marcador Hiro para imprimir |
| `tests/model.test.js` | Pruebas: `node tests/model.test.js` |

## Publicar en GitHub Pages
1. Crea un repositorio nuevo en GitHub (público), p. ej. `simulador-ciclones-ar`.
2. Sube **todo el contenido de esta carpeta** a la raíz del repositorio (arrastrar y soltar en *Add file → Upload files*, incluido `.nojekyll`).
3. *Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save*.
4. En 1–2 minutos queda en `https://TU-USUARIO.github.io/simulador-ciclones-ar/` (HTTPS, necesario para la cámara).
5. Abre esa URL en el computador: `index.html` muestra el **QR** ya apuntando a la URL pública → «Descargar QR (PNG)».

## Uso del Modo AR
- Imprime `img/hiro.png` (≥ 8 cm, papel mate, borde negro completo, sin dobleces).
- Abre la URL en el celular, **permite la cámara** y apunta al marcador con buena luz.
- **❚❚ PAUSA** (o barra espaciadora) congela el flujo de partículas; **⏭ Paso** avanza un cuadro; las variables y resultados siguen disponibles en pausa.

## Qué se simula
- Variables: caudal Q, dp, Dc, ρp, T, concentración C, σg; familia geométrica (Lapple, Swift, Peterson-Whitby, Zenz, Stairmand, Swift alta ef., Echeverri); modelo de eficiencia y de ΔP.
- Verde = partícula captada, rojo = escapa, naranja = captada y resuspendida (v_i/v_s > 1.35).
- La **eficiencia medida** en la simulación (con su margen estadístico) converge a la teórica η(dp).
- Transiciones evidentes: dp cruzando d50 (predomina captura ↔ escape) y v_i/v_s cruzando 1.25 y 1.35 (óptimo ↔ resuspensión).

Las interpretaciones de erratas del documento están en la ventana ⓘ de la aplicación.
