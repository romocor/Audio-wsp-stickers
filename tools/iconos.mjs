// Cambia los íconos de la app a los oficiales de Material Symbols (outlined, peso 400).
// Uso (con internet):   npm i --no-save @material-symbols/svg-400   y luego   node tools/iconos.mjs
// Reescribe web/js/iconos.js y el sprite de web/index.html (entre <!--sprite--> y <!--/sprite-->).
import fs from "node:fs";
import path from "node:path";

const base = process.env.MS_DIR || path.join("node_modules", "@material-symbols", "svg-400", "outlined");
const ficheroJs = "web/js/iconos.js", ficheroHtml = "web/index.html";
const js = fs.readFileSync(ficheroJs, "utf8");
const nombres = Object.keys(JSON.parse(js.match(/window\.ICONOS = (\{.*?\});/s)[1]));
const VB = "0 -960 960 960"; // viewBox de Material Symbols
const iconos = {};
for (const n of nombres) {
  const fill = n.endsWith("_fill");
  const f = path.join(base, (fill ? n.slice(0, -5) + "-fill" : n) + ".svg");
  if (!fs.existsSync(f)) { console.warn("no existe en Material Symbols:", n); continue; }
  iconos[n] = [...fs.readFileSync(f, "utf8").matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]).join(" ");
}
const cuerpo = js.replace(/window\.ICONOS_VB = ".*?";/, `window.ICONOS_VB = "${VB}";`)
  .replace(/window\.ICONOS = \{.*?\};/s, "window.ICONOS = " + JSON.stringify(iconos) + ";");
fs.writeFileSync(ficheroJs, cuerpo);
const sprite = '<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">' +
  Object.entries(iconos).map(([n, d]) => `<symbol id="i-${n}" viewBox="${VB}"><path d="${d}"/></symbol>`).join("") + "</svg>";
const html = fs.readFileSync(ficheroHtml, "utf8");
fs.writeFileSync(ficheroHtml, html.replace(/<!--sprite-->[\s\S]*?<!--\/sprite-->/, `<!--sprite-->${sprite}<!--/sprite-->`));
console.log("Íconos de Material Symbols aplicados:", Object.keys(iconos).length);
