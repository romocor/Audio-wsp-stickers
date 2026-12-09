// Stickers con Sonido 1.3: editor cuadrado (512×512), sonidos, paquetes para WhatsApp y envío con sonido.
(() => {
  const $ = (id) => document.getElementById(id);
  const MAX = Motor.MAX_SEG;
  const VERSION = "1.3.1";

  // ================================================================ utilidades
  const LOG = [];
  const App = (window.App = {
    log(ev, data) {
      const line = new Date().toISOString().slice(11, 19) + " " + ev + (data !== undefined ? " " + (typeof data === "string" ? data : JSON.stringify(data)) : "");
      LOG.push(line); if (LOG.length > 300) LOG.shift();
      console.log("[app]", line);
    },
  });
  window.addEventListener("error", (e) => App.log("error", String(e.message)));
  window.addEventListener("unhandledrejection", (e) => App.log("promesa", String(e.reason && e.reason.message || e.reason)));
  const fmtS = (t) => Math.max(0, t).toFixed(1).replace(".", ",") + " s";
  const fmtB = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1).replace(".", ",") + " MB" : Math.round(b / 1000) + " KB");
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null) continue;
      if (k === "class") e.className = v; else if (k.startsWith("on")) e[k] = v; else if (k === "value") e.value = v; else e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  };
  let toastT = 0;
  function toast(msg, ms = 2600) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = el("div", { class: "toast" }, msg); document.body.append(t);
    clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms);
  }
  const blobToB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

  // ================================================================ almacén (nativo o de prueba en navegador)
  const C = window.Capacitor;
  const NATIVO = !!(C && C.isNativePlatform && C.isNativePlatform());
  let P = null;
  try { if (NATIVO) P = C.registerPlugin("Archivos"); } catch (e) { App.log("plugin", String(e)); }

  const Store = (() => {
    if (P) {
      let base = "";
      const parse = (r) => { base = r.base; return JSON.parse(r.json).paquetes || []; };
      return {
        nativo: true,
        listar: async () => parse(await P.paquetes()),
        crear: async (nombre, autor) => { const r = await P.crearPaquete({ nombre, autor }); return { paquetes: parse(r), id: r.id }; },
        editar: async (id, nombre, autor) => parse(await P.editarPaquete({ id, nombre, autor })),
        borrar: async (id) => parse(await P.borrarPaquete({ id })),
        guardar: async (o) => { const r = await P.guardarSticker(o); return { paquetes: parse(r), id: r.id }; },
        borrarSticker: async (packId, stickerId) => parse(await P.borrarSticker({ packId, stickerId })),
        mover: async (desde, hacia, stickerId) => parse(await P.moverSticker({ desde, hacia, stickerId })),
        tray: async (packId, png) => parse(await P.guardarTray({ packId, png })),
        agregar: (packId) => P.agregarAWhatsApp({ packId }),
        estado: async (packId) => (await P.estadoPaquete({ packId })).agregado,
        enviar: (packId, stickerId) => P.enviarGuardado({ packId, stickerId }),
        url: (p, file) => C.convertFileSrc(base + "/" + p.id.replace(/[^A-Za-z0-9_.-]/g, "_") + "/" + file) + "?v=" + (p.version || 1),
      };
    }
    // Navegador (pruebas): todo en memoria.
    const mem = { paquetes: [], files: new Map(), urls: new Map() };
    const b64blob = (b, t) => new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: t });
    const copia = () => JSON.parse(JSON.stringify(mem.paquetes));
    const find = (id) => mem.paquetes.find((p) => p.id === id);
    return {
      nativo: false,
      listar: async () => copia(),
      crear: async (nombre, autor) => { const id = "p" + Date.now(); mem.paquetes.push({ id, nombre, autor, version: 1, stickers: [] }); return { paquetes: copia(), id }; },
      editar: async (id, nombre, autor) => { const p = find(id); Object.assign(p, { nombre, autor }); p.version++; return copia(); },
      borrar: async (id) => { mem.paquetes = mem.paquetes.filter((p) => p.id !== id); return copia(); },
      guardar: async (o) => {
        const p = find(o.packId); if (p.stickers.length >= 30) throw new Error("El paquete ya tiene 30 stickers");
        const id = "s" + Date.now();
        mem.files.set(p.id + "/" + id + ".webp", b64blob(o.webp, "image/webp"));
        if (o.ogg) mem.files.set(p.id + "/" + id + ".ogg", b64blob(o.ogg, "audio/ogg"));
        if (o.tray && !mem.files.has(p.id + "/tray.png")) mem.files.set(p.id + "/tray.png", b64blob(o.tray, "image/png"));
        p.stickers.push({ id, nombre: o.nombre, emojis: o.emojis, info: JSON.parse(o.info), sonido: !!o.ogg }); p.version++;
        return { paquetes: copia(), id };
      },
      borrarSticker: async (packId, sid) => { const p = find(packId); p.stickers = p.stickers.filter((s) => s.id !== sid); p.version++; return copia(); },
      mover: async (a, b, sid) => { const pa = find(a), pb = find(b); const s = pa.stickers.find((x) => x.id === sid); pa.stickers = pa.stickers.filter((x) => x !== s); pb.stickers.push(s); for (const e of [".webp", ".ogg"]) if (mem.files.has(a + "/" + sid + e)) mem.files.set(b + "/" + sid + e, mem.files.get(a + "/" + sid + e)); return copia(); },
      tray: async (packId, png) => { mem.files.set(packId + "/tray.png", b64blob(png, "image/png")); find(packId).version++; return copia(); },
      agregar: async () => ({ ok: false, error: "Solo en la app de Android" }),
      estado: async () => false,
      enviar: async () => { throw new Error("Enviar con sonido funciona en la app de Android"); },
      url: (p, file) => { const k = p.id + "/" + file; const b = mem.files.get(k); if (!b) return ""; if (!mem.urls.has(k)) mem.urls.set(k, URL.createObjectURL(b)); return mem.urls.get(k); },
    };
  })();

  // ================================================================ navegación (pantalla principal + Mis stickers)
  function ver(id) {
    $("vMis").hidden = id !== "vMis";
    document.body.style.overflow = id === "vMis" ? "hidden" : "";
    if (id === "vMis") pintarPaquetes();
  }
  $("btnMis").addEventListener("click", () => ver("vMis"));
  $("btnCerrarMis").addEventListener("click", () => ver("vCrear"));
  $("btnWa").addEventListener("click", async () => {
    if (P) await P.abrirWhatsAppWeb(); else toast("La conexión con WhatsApp funciona en la app de Android");
  });
  $("btnAyuda").addEventListener("click", () => abrirHoja(
    el("h3", null, "¿Cómo funciona?"),
    el("ol", null,
      el("li", null, "Elige un video, foto o GIF. Muévelo y haz zoom en el cuadro (512 × 512, tamaño de sticker)."),
      el("li", null, "Elige el sonido: biblioteca, tu música, tu voz o el audio original del video."),
      el("li", null, "Toca Crear: le pones nombre y emojis, y lo guardas en un paquete con nombre y autor."),
      el("li", null, "En Mis stickers: «Añadir a WhatsApp» (sin sonido, límite de WhatsApp) o «🚀 Enviar con sonido».")),
    el("button", { class: "btn", onclick: () => cerrarHoja() }, "Entendido")));
  // pestañas de sonido
  document.querySelectorAll("#tabsSonido button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#tabsSonido button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll("[data-pane]").forEach((pn) => { pn.hidden = pn.dataset.pane !== b.dataset.t; });
  }));

  // ================================================================ hoja inferior
  function abrirHoja(...hijos) {
    const h = $("hoja"); h.replaceChildren(...hijos.flat().filter(Boolean));
    $("velo").hidden = false; h.hidden = false; h.scrollTop = 0;
  }
  function cerrarHoja() { $("velo").hidden = true; $("hoja").hidden = true; oido.pause(); }
  $("velo").addEventListener("click", cerrarHoja);
  function pedirTextos(titulo, campos, okTxt = "Guardar") {
    return new Promise((res) => {
      const ins = campos.map((c) => el("input", { type: "text", value: c.valor || "", placeholder: c.ph || "", maxlength: "120" }));
      abrirHoja(el("h3", null, titulo),
        campos.map((c, i) => [el("label", { class: "campo" }, c.label), ins[i]]),
        el("button", { class: "btn", onclick: () => { cerrarHoja(); res(ins.map((x) => x.value.trim())); } }, okTxt),
        el("button", { class: "btn-sec ancho", onclick: () => { cerrarHoja(); res(null); } }, "Cancelar"));
      setTimeout(() => ins[0] && ins[0].focus(), 50);
    });
  }
  function confirmar(titulo, texto, okTxt = "Sí") {
    return new Promise((res) => abrirHoja(el("h3", null, titulo), el("div", { class: "muted center" }, texto),
      el("button", { class: "btn", onclick: () => { cerrarHoja(); res(true); } }, okTxt),
      el("button", { class: "btn-sec ancho", onclick: () => { cerrarHoja(); res(false); } }, "Cancelar")));
  }
  const oido = new Audio();
  function oir(url, btn) {
    if (!url) return;
    if (!oido.paused && oido.dataset.url === url) { oido.pause(); if (btn) btn.textContent = "▶"; return; }
    oido.src = url; oido.dataset.url = url; oido.currentTime = 0;
    oido.play().then(() => { if (btn) btn.textContent = "■"; }).catch(() => {});
    oido.onended = oido.onpause = () => { if (btn) btn.textContent = btn.dataset.txt || "▶"; };
  }

  // ================================================================ estado de creación
  const S = {
    visual: null, vStart: 0, vEnd: 0,
    sound: null, aStart: 0, aEnd: 0,
    original: false, musicVol: 100, origVol: 100, fadeOut: false,
    L: { fill: "recortar", zoom: 1, x: 0, y: 0, text: "", textPos: "abajo" },
    busy: false, abort: null, ultimoPack: null,
  };
  const D = () => {
    if (!S.visual) return 0;
    if (S.visual.kind === "video") return Math.max(0, S.vEnd - S.vStart);
    if (S.sound) return Math.max(0, S.aEnd - S.aStart);
    return S.visual.kind === "anim" ? Math.min(MAX, S.visual.duration) : 0;
  };
  const listo = () => !!S.visual && D() >= 0.3 && (!!S.sound || (S.visual.kind === "video" && S.visual.hasAudio && S.original));

  // ================================================================ recortador táctil (tramo de video / audio)
  function makeTrim(host, { onChange, onScrub, waveform = false }) {
    host.replaceChildren();
    const track = el("div", { class: "trim" }), cv = el("canvas"), sel = el("div", { class: "sel" }), ph = el("div", { class: "ph" });
    const hs = el("div", { class: "h" }), he = el("div", { class: "h" });
    track.append(cv, sel, ph, hs, he);
    const t0 = el("span"), t1 = el("span");
    host.append(track, el("div", { class: "trim-times" }, t0, t1));
    const T = { dur: 0, start: 0, end: 0, maxLen: MAX, minLen: 0.3, fixed: 0, peaks: null, peakMax: 1, playhead: 0 };
    const px = (t) => (T.dur ? (t / T.dur) * 100 : 0) + "%";
    function layout() {
      sel.style.left = px(T.start); sel.style.width = T.dur ? ((T.end - T.start) / T.dur) * 100 + "%" : "0";
      hs.style.left = px(T.start); he.style.left = px(T.end);
      hs.style.display = he.style.display = T.fixed ? "none" : "";
      ph.style.left = px(T.playhead);
      t0.textContent = fmtS(T.start); t1.textContent = fmtS(T.end) + " de " + fmtS(T.dur);
    }
    function draw() {
      const r = track.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      cv.width = Math.max(1, r.width * dpr); cv.height = Math.max(1, r.height * dpr);
      const c = cv.getContext("2d"); c.clearRect(0, 0, cv.width, cv.height);
      if (!waveform || !T.peaks) return;
      c.fillStyle = "#8696a0";
      const n = T.peaks.length, w = cv.width / n, mid = cv.height / 2, k = (cv.height * 0.45) / (T.peakMax || 1);
      for (let i = 0; i < n; i++) { const hh = Math.max(1, T.peaks[i] * k); c.fillRect(i * w, mid - hh, Math.max(1, w - 0.5), hh * 2); }
    }
    const clamp = () => {
      if (T.fixed) { const L = Math.min(T.fixed, T.dur); T.start = Math.max(0, Math.min(T.start, T.dur - L)); T.end = T.start + L; }
      else { T.start = Math.max(0, Math.min(T.start, T.dur - T.minLen)); T.end = Math.max(T.start + Math.min(T.minLen, T.dur), Math.min(T.end, T.dur, T.start + T.maxLen)); }
    };
    let drag = null;
    const tAt = (e) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(T.dur, ((e.clientX - r.left) / r.width) * T.dur)); };
    track.addEventListener("pointerdown", (e) => {
      if (!T.dur) return;
      const r = track.getBoundingClientRect(), x = e.clientX - r.left;
      const xs = (T.start / T.dur) * r.width, xe = (T.end / T.dur) * r.width, t = tAt(e);
      if (!T.fixed && Math.abs(x - xs) < 26 && Math.abs(x - xs) <= Math.abs(x - xe)) drag = { k: "s" };
      else if (!T.fixed && Math.abs(x - xe) < 26) drag = { k: "e" };
      else if (t >= T.start && t <= T.end) drag = { k: "w", off: t - T.start };
      else if (T.fixed) { T.start = t - (T.end - T.start) / 2; clamp(); drag = { k: "w", off: t - T.start }; changed("s"); }
      else drag = { k: "p" };
      track.setPointerCapture(e.pointerId); move(e);
    });
    function move(e) {
      if (!drag) return;
      const t = tAt(e);
      if (drag.k === "s") { T.start = Math.min(t, T.end - T.minLen); if (T.end - T.start > T.maxLen) T.end = T.start + T.maxLen; clamp(); changed("s"); }
      else if (drag.k === "e") { T.end = Math.max(t, T.start + T.minLen); if (T.end - T.start > T.maxLen) T.start = T.end - T.maxLen; clamp(); changed("e"); }
      else if (drag.k === "w") { const L = T.end - T.start; T.start = t - drag.off; T.end = T.start + L; if (T.start < 0) { T.start = 0; T.end = L; } if (T.end > T.dur) { T.end = T.dur; T.start = T.dur - L; } changed("s"); }
      else { T.playhead = t; layout(); onScrub && onScrub(t); }
    }
    track.addEventListener("pointermove", move);
    const up = () => { drag = null; };
    track.addEventListener("pointerup", up); track.addEventListener("pointercancel", up);
    function changed(w) { T.playhead = w === "e" ? T.end : T.start; layout(); onChange && onChange(w); }
    window.addEventListener("resize", draw);
    return {
      set(dur, o = {}) { Object.assign(T, { dur, start: 0, end: 0, fixed: 0, maxLen: MAX, peaks: null, peakMax: 1 }, o); clamp(); T.playhead = T.start; layout(); requestAnimationFrame(draw); },
      setFixed(L) { T.fixed = L; clamp(); layout(); },
      get start() { return T.start; }, get end() { return T.end; },
    };
  }

  // ================================================================ 1. visual + lienzo
  const vid = $("vidVivo"), cv = $("lienzo"), cx = cv.getContext("2d");
  let fuente = null; // { draw(t) -> CanvasImageSource }
  async function elegirVisual(f) {
    if (!f) return;
    try {
      const m = await Motor.probeVisual(f);
      if (S.visual && S.visual.url) URL.revokeObjectURL(S.visual.url);
      if (fuente && fuente.close) fuente.close();
      S.visual = { ...m, file: f, url: URL.createObjectURL(f), hasAudio: false };
      S.L = { ...S.L, zoom: 1, x: 0, y: 0 }; $("zoom").value = 100;
      if (m.kind === "video") {
        vid.src = S.visual.url; vid.muted = true;
        await new Promise((r) => { vid.onloadeddata = r; setTimeout(r, 4000); });
        fuente = { img: () => vid, w: () => vid.videoWidth, h: () => vid.videoHeight };
        $("recorteWrap").hidden = false;
        vTrim.set(m.duration, { start: 0, end: Math.min(m.duration, 8) });
        S.vStart = vTrim.start; S.vEnd = vTrim.end;
        try { vid.currentTime = S.vStart; } catch (e) { /* nada */ }
        Motor.hasAudioTrack(f).then((has) => { S.visual.hasAudio = has; if (has && !S.sound) S.original = true; sync(); });
      } else if (m.kind === "anim") {
        vid.removeAttribute("src");
        fuente = await fuenteAnimada(f, m.anim);
        $("recorteWrap").hidden = true;
      } else {
        vid.removeAttribute("src");
        const bmp = await createImageBitmap(f);
        fuente = { img: () => bmp, w: () => bmp.width, h: () => bmp.height, close: () => bmp.close() };
        $("recorteWrap").hidden = true;
      }
      $("editor").hidden = false;
      $("visualInfo").textContent = m.kind === "video" ? `Video · ${fmtS(m.duration)} · ${m.width}×${m.height}. Elige el tramo abajo (hasta 10 s).`
        : m.kind === "anim" ? `GIF animado · ${fmtS(m.duration)}. Se repite mientras dure el sonido.` : `Foto · ${m.width}×${m.height}. Dura lo que dure el sonido.`;
      $("guiaLienzo").style.opacity = ".85"; setTimeout(() => ($("guiaLienzo").style.opacity = "0"), 3500);
      if (S.sound) ventanaAudio();
      App.log("visual", { tipo: m.kind, dur: m.duration, w: m.width, h: m.height, bytes: f.size });
    } catch (e) {
      App.log("visual-error", String(e.message || e));
      toast("No se pudo leer: " + (e.message || e), 4000);
    }
    sync();
  }
  async function fuenteAnimada(file, info) {
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type || "image/gif" });
    await dec.completed;
    const n = Math.min(info.frames, 300), bmps = [], ends = [];
    let acc = 0;
    for (let i = 0; i < n; i++) { const { image } = await dec.decode({ frameIndex: i }); bmps.push(await createImageBitmap(image)); image.close(); acc += info.durs[i] || 100; ends.push(acc); }
    dec.close();
    let cur = bmps[0];
    return {
      img: () => { const t = performance.now() % acc; let k = 0; while (k < ends.length - 1 && ends[k] <= t) k++; cur = bmps[k]; return cur; },
      w: () => cur.width, h: () => cur.height, close: () => bmps.forEach((b) => b.close()),
    };
  }
  $("inVisual").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; elegirVisual(f); });

  // dibujo continuo del lienzo
  function pintar() {
    requestAnimationFrame(pintar);
    if (!fuente || !$("vMis").hidden || document.hidden) return;
    const src = fuente.img();
    if (!src || !fuente.w()) return;
    try { WAAS.drawFrame(cx, src, S.L, 512); } catch (e) { /* cuadro no listo */ }
  }
  requestAnimationFrame(pintar);

  // gestos: arrastrar = mover, pellizcar = zoom
  const ptrs = new Map();
  let gesto = null;
  cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); gesto = null; });
  cv.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId), r = cv.getBoundingClientRect();
    if (ptrs.size === 1) {
      S.L.x += (e.clientX - prev.x) / r.width; S.L.y += (e.clientY - prev.y) / r.height;
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.entries()].map(([id, p]) => (id === e.pointerId ? { x: e.clientX, y: e.clientY } : p));
      const [a0, b0] = [...ptrs.values()];
      const d1 = Math.hypot(a.x - b.x, a.y - b.y), d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
      if (d0 > 10) { S.L.zoom = Math.max(0.5, Math.min(3, S.L.zoom * (d1 / d0))); $("zoom").value = Math.round(S.L.zoom * 100); }
    }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    S.L.x = Math.max(-1, Math.min(1, S.L.x)); S.L.y = Math.max(-1, Math.min(1, S.L.y));
  });
  const soltar = (e) => ptrs.delete(e.pointerId);
  cv.addEventListener("pointerup", soltar); cv.addEventListener("pointercancel", soltar);
  cv.addEventListener("wheel", (e) => { e.preventDefault(); S.L.zoom = Math.max(0.5, Math.min(3, S.L.zoom * (e.deltaY < 0 ? 1.08 : 0.92))); $("zoom").value = Math.round(S.L.zoom * 100); }, { passive: false });
  $("zoom").addEventListener("input", (e) => { S.L.zoom = +e.target.value / 100; });
  $("btnCentrar").addEventListener("click", () => { S.L.zoom = 1; S.L.x = 0; S.L.y = 0; $("zoom").value = 100; });
  function seg(id, fn) {
    document.querySelectorAll("#" + id + " button").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll("#" + id + " button").forEach((x) => x.classList.toggle("on", x === b)); fn(b.dataset.v);
    }));
  }
  seg("segFill", (v) => { S.L.fill = v; });
  seg("segTexto", (v) => { S.L.textPos = v; });
  $("texto").addEventListener("input", (e) => { S.L.text = e.target.value; });

  const vTrim = makeTrim($("vTrim"), {
    onChange: (w) => {
      S.vStart = vTrim.start; S.vEnd = vTrim.end;
      try { vid.pause(); vid.currentTime = w === "e" ? S.vEnd : S.vStart; } catch (e) { /* nada */ }
      if (S.sound) { aTrim.setFixed(Math.min(D(), S.sound.duration)); syncA(); }
      sync();
    },
    onScrub: (t) => { try { vid.currentTime = t; } catch (e) { /* nada */ } },
  });

  // ================================================================ 2. sonido
  const aud = new Audio(); aud.preload = "auto";
  const aTrim = makeTrim($("aTrim"), { waveform: true, onChange: () => { syncA(); sync(); }, onScrub: (t) => { aud.currentTime = t; } });
  function syncA() { S.aStart = aTrim.start; S.aEnd = aTrim.end; }
  function ventanaAudio() {
    const s = S.sound; if (!s) return;
    if (S.visual && S.visual.kind === "video") {
      aTrim.set(s.duration, { fixed: Math.min(D() || MAX, s.duration), peaks: s.peaks, peakMax: s.peakMax });
      $("aTrimTitulo").textContent = "Desde dónde suena (arrastra la ventana)";
    } else {
      aTrim.set(s.duration, { start: 0, end: Math.min(s.duration, MAX), maxLen: MAX, peaks: s.peaks, peakMax: s.peakMax });
      $("aTrimTitulo").textContent = "Parte que suena (hasta 10 s)";
    }
    syncA();
  }
  async function ponerSonido(file, tipo, nombre, extra = {}) {
    try {
      const a = await Motor.probeAudio(file);
      if (a.duration < 0.1) throw new Error("El audio es demasiado corto");
      S.sound = { file, tipo, nombre, duration: a.duration, peaks: a.peaks, peakMax: a.peakMax, ...extra };
      if (S.visual && S.visual.kind === "video" && tipo !== "grabacion") S.original = false;
      if (aud.src) URL.revokeObjectURL(aud.src);
      aud.src = URL.createObjectURL(file);
      ventanaAudio();
      App.log("sonido", { tipo, nombre, dur: a.duration });
    } catch (e) { toast("No se pudo usar ese audio: " + (e.message || e), 4000); }
    marcarLista(); sync();
  }
  $("btnQuitarSonido").addEventListener("click", () => { S.sound = null; aud.pause(); if (S.visual && S.visual.hasAudio) S.original = true; marcarLista(); sync(); });
  $("btnOirSonido").addEventListener("click", () => {
    if (!aud.paused) { aud.pause(); return; }
    aud.currentTime = S.aStart; aud.volume = 1; aud.play().catch(() => {});
    const fin = S.aEnd; const tick = () => { if (aud.paused) return; if (aud.currentTime >= fin) { aud.pause(); return; } requestAnimationFrame(tick); }; tick();
  });
  aud.onplay = () => ($("btnOirSonido").textContent = "■"); aud.onpause = () => ($("btnOirSonido").textContent = "▶");
  $("inAudio").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) ponerSonido(f, "archivo", "📁 " + f.name); });

  let rec = null;
  $("btnRec").addEventListener("click", async () => {
    const btn = $("btnRec");
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = []; r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const t0 = performance.now();
      const timer = setInterval(() => { const s = (performance.now() - t0) / 1000; btn.textContent = "■ " + fmtS(s); if (s >= MAX && r.state === "recording") r.stop(); }, 150);
      r.onstop = async () => {
        clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); rec = null; btn.textContent = "🎙️ Grabar";
        const type = (r.mimeType || "audio/webm").split(";")[0];
        const file = new File([new Blob(chunks, { type })], "grabacion." + (type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"), { type });
        $("recInfo").textContent = "";
        await ponerSonido(file, "grabacion", "🎙️ Mi grabación", { emoji: "🎙️" });
      };
      r.start(200); rec = r; $("recInfo").textContent = "Grabando… habla ahora (máx. 10 s).";
    } catch (e) {
      $("recInfo").textContent = e && e.name === "NotAllowedError" ? "Sin permiso de micrófono: actívalo en Ajustes › Apps › Stickers con Sonido › Permisos." : "No se pudo grabar: " + (e.message || e);
    }
  });

  $("chkOriginal").addEventListener("change", (e) => { S.original = e.target.checked; sync(); });
  $("volMusica").addEventListener("input", (e) => { S.musicVol = +e.target.value; $("volMusicaV").textContent = S.musicVol + " %"; });
  $("volOriginal").addEventListener("input", (e) => { S.origVol = +e.target.value; $("volOriginalV").textContent = S.origVol + " %"; });
  $("fadeOut").addEventListener("change", (e) => { S.fadeOut = e.target.checked; });

  function sync() {
    const v = S.visual, isVid = v && v.kind === "video";
    $("sonidoSel").hidden = !S.sound;
    $("aTrimWrap").hidden = !S.sound;
    if (S.sound) { $("sonidoNombre").textContent = S.sound.nombre; $("sonidoInfo").textContent = fmtS(S.sound.duration) + " · suena " + fmtS(S.aEnd - S.aStart); }
    $("rowOriginal").hidden = !(isVid && v.hasAudio);
    $("chkOriginal").checked = !!S.original;
    $("mezcla").hidden = !(S.sound && isVid && v.hasAudio && S.original);
    $("rowVolSonido").hidden = !S.sound; $("rowVolOriginal").hidden = !(isVid && S.original);
    $("btnPrevia").hidden = !v;
    if (isVid) $("lblRecorte").textContent = `${fmtS(S.vStart)} → ${fmtS(S.vEnd)} (${fmtS(D())})`;
    $("btnCrear").disabled = !listo() || S.busy;
    $("secFormato").classList.toggle("off", !v || S.busy);
    $("secCrear").classList.toggle("off", !v || S.busy);
    if (v) {
      const partes = [v.kind === "video" ? "Video" : v.kind === "anim" ? "GIF" : "Foto", "512 × 512", fmtS(D())];
      if (S.sound) partes.push(S.sound.nombre);
      else if (isVid && S.original) partes.push("audio original");
      else partes.push("⚠️ elige un sonido");
      $("resumen").textContent = partes.join(" · ");
    }
  }

  // vista previa: video (o lienzo) + sonido a la vez
  let previaT = 0;
  function pararPrevia() { clearTimeout(previaT); vid.pause(); aud.pause(); $("btnPrevia").textContent = "▶ Vista previa"; }
  $("btnPrevia").addEventListener("click", () => {
    if ($("btnPrevia").textContent.startsWith("■")) return pararPrevia();
    const d = D(); if (!d) return toast("Elige un sonido primero");
    $("btnPrevia").textContent = "■ Detener";
    if (S.visual.kind === "video") { vid.currentTime = S.vStart; vid.muted = !S.original; vid.volume = Math.min(1, S.origVol / 100); vid.play().catch(() => {}); }
    if (S.sound) { aud.currentTime = S.aStart; aud.volume = Math.min(1, S.musicVol / 100); aud.play().catch(() => {}); }
    previaT = setTimeout(() => { pararPrevia(); if (S.visual.kind === "video") vid.currentTime = S.vStart; }, d * 1000);
  });

  // ================================================================ 3. crear
  $("btnCrear").addEventListener("click", crear);
  $("btnCancelar").addEventListener("click", () => S.abort && S.abort.abort());
  function progreso(txt, f) { $("progreso").hidden = false; $("progTxt").textContent = txt; if (f != null) $("barra").style.width = Math.round(f * 100) + "%"; }
  async function crear() {
    if (!listo() || S.busy) return;
    pararPrevia(); oido.pause();
    S.busy = true; S.abort = new AbortController(); sync();
    const v = S.visual;
    // Android tiene pocos decodificadores de video: se suelta el de la vista previa mientras se convierte.
    const srcPrevio = v.kind === "video" ? vid.src : null;
    if (srcPrevio) { vid.removeAttribute("src"); vid.load(); }
    try {
      progreso("Mezclando el sonido…", 0.02);
      const mez = await Motor.mezclarWav({
        visual: { kind: v.kind, file: v.file, start: v.kind === "video" ? S.vStart : 0 }, dur: D(),
        music: S.sound ? { file: S.sound.file, start: S.aStart, gain: S.musicVol / 100 } : null,
        original: v.kind === "video" && v.hasAudio && S.original ? { gain: S.origVol / 100 } : null,
        fadeOutMs: S.fadeOut ? 600 : 0,
      });
      if (mez.silent) throw new Error("El sonido quedó en silencio: sube el volumen o elige otro sonido.");
      const visual = v.kind === "video" ? { kind: "video", file: v.file, start: S.vStart, dur: mez.dur }
        : v.kind === "anim" ? { kind: "gif", file: v.file, start: 0, dur: Math.min(MAX, v.duration || mez.dur) }
        : { kind: "image", file: v.file };
      WAAS.config = { pack: true };
      const r = await WAAS.convert({
        visual, audio: { file: mez.file, start: 0, dur: mez.dur }, fit: "repetir", mode: { ...S.L },
        onProgress: (t, f) => progreso(t, f == null ? null : 0.08 + 0.9 * f), signal: S.abort.signal,
      });
      App.log("sticker", { webp: r.webp.size, ogg: r.ogg.size, lado: r.info.lado, fps: r.info.fps });
      $("progreso").hidden = true;
      hojaResultado(r);
    } catch (e) {
      $("progreso").hidden = true;
      if (!(e && e.name === "AbortError")) { App.log("crear-error", String(e && (e.stack || e.message) || e)); toast("No se pudo crear: " + (e.message || e), 5000); }
    } finally {
      if (srcPrevio) { vid.src = srcPrevio; try { vid.currentTime = S.vStart; } catch (e) { /* nada */ } }
      S.busy = false; S.abort = null; sync();
    }
  }

  const EMOJIS = ["😂", "🤣", "😍", "😎", "😮", "😢", "😡", "👍", "🙏", "🎉", "🔥", "❤️", "💀", "🤡", "🥳", "🙈"];
  async function hacerTray(webp) {
    const bmp = await createImageBitmap(webp);
    const c = new OffscreenCanvas(96, 96), x = c.getContext("2d");
    x.drawImage(bmp, 0, 0, 96, 96); bmp.close();
    return blobToB64(await c.convertToBlob({ type: "image/png" }));
  }

  async function hojaResultado(r) {
    const paquetes = await Store.listar();
    const url = URL.createObjectURL(r.webp), urlSnd = URL.createObjectURL(r.ogg);
    const elegidos = new Set([S.sound && S.sound.emoji ? S.sound.emoji : "😂"]);
    const emo = el("div", { class: "emojis" });
    const lista = [...new Set([...elegidos, ...EMOJIS])];
    const pintarEmo = () => { emo.replaceChildren(...lista.map((e) => el("button", { class: elegidos.has(e) ? "on" : "", onclick: () => { if (elegidos.has(e)) { if (elegidos.size > 1) elegidos.delete(e); } else if (elegidos.size < 3) elegidos.add(e); pintarEmo(); } }, e))); };
    pintarEmo();
    const nombre = el("input", { type: "text", value: S.L.text || (S.sound ? S.sound.nombre.replace(/^\S+\s/, "") : "Sticker con sonido"), maxlength: "80" });
    const sel = el("select", null,
      paquetes.map((p) => el("option", { value: p.id, selected: p.id === (S.ultimoPack || (paquetes[0] && paquetes[0].id)) ? "" : null }, `${p.nombre} (${p.stickers.length}/30)`)),
      el("option", { value: "__nuevo" }, "＋ Nuevo paquete…"));
    if (!paquetes.length) sel.value = "__nuevo";
    const nuevoNombre = el("input", { type: "text", placeholder: "Nombre del paquete", value: "Mis stickers con sonido", maxlength: "120" });
    const nuevoAutor = el("input", { type: "text", placeholder: "Autor (tu nombre)", value: localStorage.getItem("autor") || "", maxlength: "120" });
    const cajaNuevo = el("div", null, el("label", { class: "campo" }, "Nombre del paquete"), nuevoNombre, el("label", { class: "campo" }, "Autor"), nuevoAutor);
    const syncNuevo = () => { cajaNuevo.hidden = sel.value !== "__nuevo"; };
    sel.onchange = syncNuevo; syncNuevo();
    const btnOir = el("button", { class: "btn-sec", "data-txt": "▶ Escuchar", onclick: (e) => oir(urlSnd, e.currentTarget) }, "▶ Escuchar");

    async function guardar() {
      if (sel.value === "__nuevo" && !nuevoAutor.value.trim()) { toast("Escribe el autor: WhatsApp no acepta paquetes sin autor"); nuevoAutor.focus(); return null; }
      let packId = sel.value;
      if (packId === "__nuevo") {
        if (!nuevoNombre.value.trim()) { toast("Ponle nombre al paquete"); return null; }
        try { localStorage.setItem("autor", nuevoAutor.value.trim()); } catch (e) { /* nada */ }
        packId = (await Store.crear(nuevoNombre.value.trim(), nuevoAutor.value.trim())).id;
      }
      const res = await Store.guardar({
        packId, webp: await blobToB64(r.webp), ogg: await blobToB64(r.ogg), info: JSON.stringify(r.info),
        emojis: [...elegidos], nombre: nombre.value.trim() || "Sticker con sonido", tray: await hacerTray(r.webp),
      });
      S.ultimoPack = packId;
      const p = res.paquetes.find((x) => x.id === packId);
      return { packId, stickerId: res.id, p };
    }
    const btnGuardar = el("button", { class: "btn" }, "💾 Guardar en el paquete");
    const btnEnviar = el("button", { class: "btn-sec ancho acento" }, "🚀 Guardar y enviar con sonido");
    btnGuardar.onclick = async () => {
      btnGuardar.disabled = true;
      try {
        const g = await guardar(); if (!g) return;
        cerrarHoja();
        const n = g.p.stickers.length;
        toast(`Guardado en «${g.p.nombre}» (${n}/30)` + (n === 3 ? " · ¡ya puedes añadirlo a WhatsApp!" : n < 3 ? ` · faltan ${3 - n} para añadirlo a WhatsApp` : ""), 4000);
      } catch (e) { toast("No se pudo guardar: " + (e.message || e), 5000); } finally { btnGuardar.disabled = false; }
    };
    btnEnviar.onclick = async () => {
      btnEnviar.disabled = true;
      try {
        const g = await guardar(); if (!g) return;
        cerrarHoja();
        await Store.enviar(g.packId, g.stickerId);
      } catch (e) { toast(e.message || String(e), 5000); } finally { btnEnviar.disabled = false; }
    };
    abrirHoja(
      el("h3", null, "Tu sticker"),
      el("img", { class: "prev-grande", src: url, alt: "" }),
      el("div", { class: "fila", style: "justify-content:center" }, btnOir, el("span", { class: "muted" }, `${fmtB(r.webp.size)} · 🔊 ${fmtS(r.info.duracionAudio || D())}`)),
      el("label", { class: "campo" }, "Nombre"), nombre,
      el("label", { class: "campo" }, "Emojis (hasta 3, para buscarlo en WhatsApp)"), emo,
      el("label", { class: "campo" }, "Paquete"), sel, cajaNuevo,
      btnGuardar, btnEnviar,
      el("button", { class: "btn-sec ancho", onclick: cerrarHoja }, "Descartar"),
    );
  }

  // ================================================================ sonidos (biblioteca)
  let catSel = "todos", playing = null;
  const prev = new Audio();
  function renderCats() {
    const box = $("cats"); box.replaceChildren();
    for (const c of [{ id: "todos", nombre: "Todos (" + Biblioteca.lista.length + ")" }].concat(Biblioteca.categorias))
      box.append(el("button", { class: c.id === catSel ? "on" : "", onclick: () => { catSel = c.id; renderCats(); renderLista(); } }, c.nombre));
  }
  function renderLista() {
    const q = norm($("buscar").value.trim()), box = $("lista"); box.replaceChildren();
    let n = 0;
    for (const cat of Biblioteca.categorias) {
      if (catSel !== "todos" && catSel !== cat.id) continue;
      const items = Biblioteca.lista.filter((s) => s.cat === cat.id && (!q || norm(s.nombre + " " + s.nota + " " + cat.nombre).includes(q)));
      if (!items.length) continue;
      box.append(el("div", { class: "grupo" }, cat.nombre));
      for (const s of items) {
        n++;
        const pl = el("button", { class: "redondo", title: "Escuchar" }, "▶");
        pl.onclick = (e) => { e.stopPropagation(); escuchar(s, pl); };
        box.append(el("div", { class: "item", "data-id": s.id, onclick: () => escuchar(s, pl) },
          el("span", { class: "em" }, s.emoji),
          el("div", { class: "tx" }, el("b", null, s.nombre), el("small", null, fmtS(s.dur) + (s.nota ? " · " + s.nota : ""))),
          pl, el("button", { class: "usar", onclick: (e) => { e.stopPropagation(); usar(s); } }, "Usar")));
      }
    }
    if (!n) box.append(el("div", { class: "muted center pie" }, "No hay sonidos con ese nombre."));
    marcarLista();
  }
  function marcarLista() { document.querySelectorAll("#lista .item").forEach((r) => r.classList.toggle("on", !!S.sound && S.sound.id === r.dataset.id)); }
  async function escuchar(s, btn) {
    if (playing === s.id && !prev.paused) { prev.pause(); btn.textContent = "▶"; playing = null; return; }
    document.querySelectorAll("#lista .redondo").forEach((x) => (x.textContent = "▶"));
    btn.textContent = "…";
    try {
      const f = await Biblioteca.render(s.id);
      if (prev.src) URL.revokeObjectURL(prev.src);
      prev.src = URL.createObjectURL(f); playing = s.id;
      await prev.play(); btn.textContent = "■";
      prev.onended = () => { btn.textContent = "▶"; playing = null; };
    } catch (e) { btn.textContent = "▶"; }
  }
  async function usar(s) {
    prev.pause();
    const f = await Biblioteca.render(s.id);
    await ponerSonido(f, "biblioteca", s.emoji + " " + s.nombre, { id: s.id, emoji: s.emoji });
    toast(S.visual ? "Sonido: " + s.nombre : "Sonido elegido. Ahora elige tu video o foto arriba.");
    $("sonidoSel").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  $("buscar").addEventListener("input", renderLista);

  // ================================================================ mis stickers
  let paqActual = null, cache = [];
  async function pintarPaquetes() {
    try { cache = await Store.listar(); } catch (e) { toast("No se pudieron leer tus paquetes: " + (e.message || e)); return; }
    const box = $("paquetes"); box.replaceChildren();
    if (!cache.length) box.append(el("div", { class: "muted center pie" }, "Aún no tienes paquetes. Crea un sticker y guárdalo."));
    for (const p of cache) {
      const estado = el("div", { class: "ok" });
      box.append(el("div", { class: "paq", onclick: () => abrirPaquete(p.id) },
        el("img", { src: p.stickers.length ? Store.url(p, "tray.png") : "", alt: "" }),
        el("div", { class: "grow" }, el("b", null, p.nombre), el("div", { class: "muted" }, (p.autor ? p.autor + " · " : "") + p.stickers.length + "/30 stickers"), estado),
        el("span", { class: "muted" }, "›")));
      if (p.stickers.length >= 3) Store.estado(p.id).then((ok) => { if (ok) estado.textContent = "✓ En WhatsApp"; }).catch(() => {});
    }
    if (paqActual) pintarPaquete();
  }
  function abrirPaquete(id) { paqActual = id; $("misLista").hidden = true; $("misPaquete").hidden = false; pintarPaquete(); window.scrollTo(0, 0); }
  $("btnVolverPaquetes").addEventListener("click", () => { paqActual = null; $("misLista").hidden = false; $("misPaquete").hidden = true; pintarPaquetes(); });
  function pintarPaquete() {
    const p = cache.find((x) => x.id === paqActual);
    if (!p) { paqActual = null; $("misLista").hidden = false; $("misPaquete").hidden = true; return; }
    $("paqTray").src = p.stickers.length ? Store.url(p, "tray.png") : "";
    $("paqNombre").textContent = p.nombre; $("paqAutor").textContent = p.autor || "Sin autor";
    $("paqCuenta").textContent = p.stickers.length + "/30 stickers";
    const faltan = Math.max(0, 3 - p.stickers.length);
    $("btnAgregarWa").disabled = !!faltan;
    $("paqEstado").textContent = faltan ? `WhatsApp pide al menos 3 stickers: faltan ${faltan}.` : "";
    if (!faltan) Store.estado(p.id).then((ok) => { if (ok) $("paqEstado").textContent = "✓ Este paquete ya está en WhatsApp (se actualiza solo)."; }).catch(() => {});
    const g = $("grilla"); g.replaceChildren();
    for (const s of p.stickers) g.append(el("button", { onclick: () => hojaSticker(p, s) }, el("img", { src: Store.url(p, s.id + ".webp"), alt: s.nombre || "" }), s.sonido ? el("span", { class: "snd" }, "🔊") : null));
  }
  function hojaSticker(p, s) {
    const btnOir = s.sonido ? el("button", { class: "btn-sec", "data-txt": "▶ Escuchar", onclick: (e) => oir(Store.url(p, s.id + ".ogg"), e.currentTarget) }, "▶ Escuchar") : null;
    const otros = cache.filter((x) => x.id !== p.id);
    const mover = otros.length ? el("select", { onchange: async (e) => { if (!e.target.value) return; try { cache = await Store.mover(p.id, e.target.value, s.id); cerrarHoja(); pintarPaquete(); toast("Movido"); } catch (er) { toast(er.message || String(er)); } } },
      el("option", { value: "" }, "Mover a otro paquete…"), otros.map((o) => el("option", { value: o.id }, o.nombre))) : null;
    abrirHoja(
      el("h3", null, s.nombre || "Sticker"),
      el("img", { class: "prev-grande", src: Store.url(p, s.id + ".webp"), alt: "" }),
      el("div", { class: "fila", style: "justify-content:center" }, btnOir, el("span", { class: "muted" }, (s.emojis || []).join(" "))),
      s.sonido ? el("button", { class: "btn", onclick: async () => { cerrarHoja(); try { await Store.enviar(p.id, s.id); } catch (e) { toast(e.message || String(e), 4000); } } }, "🚀 Enviar con sonido") : null,
      el("button", { class: "btn-sec ancho", onclick: async () => {
        try { const r = await fetch(Store.url(p, s.id + ".webp")); cache = await Store.tray(p.id, await hacerTray(await r.blob())); cerrarHoja(); pintarPaquete(); toast("Ícono del paquete actualizado"); } catch (e) { toast(e.message || String(e)); }
      } }, "⭐ Usar como ícono del paquete"),
      mover,
      el("button", { class: "btn-sec ancho peligro", style: "margin-top:8px", onclick: async () => {
        if (!(await confirmar("¿Eliminar este sticker?", "Se borra de la app y del paquete de WhatsApp.", "Eliminar"))) return;
        cache = await Store.borrarSticker(p.id, s.id); pintarPaquete();
      } }, "🗑 Eliminar sticker"),
    );
  }
  $("btnNuevoPaquete").addEventListener("click", async () => {
    const r = await pedirTextos("Nuevo paquete", [{ label: "Nombre", valor: "Mis stickers con sonido" }, { label: "Autor", valor: localStorage.getItem("autor") || "", ph: "Tu nombre" }], "Crear");
    if (!r || !r[0]) return;
    if (!r[1]) { toast("Escribe el autor: WhatsApp no acepta paquetes sin autor"); return; }
    try { localStorage.setItem("autor", r[1]); } catch (e) { /* nada */ }
    const c = await Store.crear(r[0], r[1]); cache = c.paquetes; S.ultimoPack = c.id; abrirPaquete(c.id);
  });
  $("btnEditarPaquete").addEventListener("click", async () => {
    const p = cache.find((x) => x.id === paqActual); if (!p) return;
    const r = await pedirTextos("Nombre y autor", [{ label: "Nombre del paquete", valor: p.nombre }, { label: "Autor", valor: p.autor || localStorage.getItem("autor") || "", ph: "Tu nombre" }]);
    if (!r || !r[0]) return;
    if (!r[1]) { toast("El autor es obligatorio para WhatsApp"); return; }
    cache = await Store.editar(p.id, r[0], r[1]); pintarPaquete();
  });
  $("btnBorrarPaquete").addEventListener("click", async () => {
    const p = cache.find((x) => x.id === paqActual); if (!p) return;
    if (!(await confirmar("¿Eliminar «" + p.nombre + "»?", "Se borran sus " + p.stickers.length + " stickers de la app.", "Eliminar"))) return;
    cache = await Store.borrar(p.id); paqActual = null; $("misLista").hidden = false; $("misPaquete").hidden = true; pintarPaquetes();
  });
  // Revisa el paquete con las reglas de WhatsApp antes de enviárselo.
  const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  async function validarPaquete(p) {
    const err = [];
    if (!p.nombre || !p.nombre.trim()) err.push("El paquete no tiene nombre.");
    if (!p.autor || !p.autor.trim()) err.push("El paquete no tiene autor (WhatsApp lo exige). Toca «✎ Nombre y autor».");
    if (p.stickers.length < 3) err.push(`Tiene ${p.stickers.length} stickers; WhatsApp pide al menos 3.`);
    if (p.stickers.length > 30) err.push("Tiene más de 30 stickers.");
    try {
      const t = await (await fetch(Store.url(p, "tray.png"))).blob();
      const bm = await createImageBitmap(t);
      if (bm.width !== 96 || bm.height !== 96) err.push(`El ícono mide ${bm.width}×${bm.height} (debe ser 96×96).`);
      if (t.size > 50 * 1024) err.push(`El ícono pesa ${fmtB(t.size)} (máx. 50 KB).`);
      bm.close();
    } catch (e) { err.push("Falta el ícono del paquete: abre un sticker y toca «⭐ Usar como ícono»."); }
    for (const [i, s] of p.stickers.entries()) {
      const n = `Sticker ${i + 1}`;
      try {
        const b = new Uint8Array(await (await (await fetch(Store.url(p, s.id + ".webp"))).blob()).arrayBuffer());
        if (b.length > 500 * 1024) err.push(`${n}: pesa ${fmtB(b.length)} (máx. 500 KB).`);
        let w = 0, h = 0, frames = 0, total = 0, corto = false;
        for (let o = 12; o + 8 <= b.length;) {
          const tag = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
          const len = b[o + 4] | (b[o + 5] << 8) | (b[o + 6] << 16) | (b[o + 7] << 24);
          if (tag === "VP8X") { w = u24(b, o + 12) + 1; h = u24(b, o + 15) + 1; }
          if (tag === "ANMF") { frames++; const d = u24(b, o + 8 + 12); total += d; if (d < 8) corto = true; }
          o += 8 + len + (len & 1);
        }
        if (w !== 512 || h !== 512) err.push(`${n}: mide ${w}×${h} (debe ser 512×512). Vuelve a crearlo.`);
        if (frames < 2) err.push(`${n}: no es animado (los paquetes de esta app son animados).`);
        if (total > 10000) err.push(`${n}: dura ${fmtS(total / 1000)} (máx. 10 s).`);
        if (corto) err.push(`${n}: tiene cuadros de menos de 8 ms.`);
        if (!s.emojis || !s.emojis.length) err.push(`${n}: no tiene emoji.`);
      } catch (e) { err.push(`${n}: no se pudo leer (${e.message || e}).`); }
    }
    return err;
  }
  $("btnAgregarWa").addEventListener("click", async () => {
    const p = cache.find((x) => x.id === paqActual); if (!p) return;
    const err = await validarPaquete(p);
    if (err.length) {
      App.log("paquete-invalido", err);
      abrirHoja(el("h3", null, "Hay que corregir esto antes"), el("ul", { class: "errores" }, err.map((x) => el("li", null, x))),
        !p.autor ? el("button", { class: "btn", onclick: () => { cerrarHoja(); $("btnEditarPaquete").click(); } }, "✎ Poner nombre y autor") : null,
        el("button", { class: "btn-sec", onclick: cerrarHoja }, "Cerrar"));
      return;
    }
    try {
      const r = await Store.agregar(p.id);
      if (r && r.ok) toast("✓ Paquete añadido a WhatsApp", 3500);
      else if (r && r.error) { App.log("whatsapp-rechazo", r.error); toast("WhatsApp no lo aceptó: " + r.error, 6000); }
      else toast("No se añadió (cancelado)");
      pintarPaquete();
    } catch (e) { toast(e.message || String(e), 5000); }
  });

  // ================================================================ arranque
  renderCats(); renderLista(); sync(); ver("vCrear");
  App.log("inicio", { version: VERSION, nativo: NATIVO });
})();
