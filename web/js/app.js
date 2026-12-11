// Stickers con Sonido 1.4: editor cuadrado (512×512), sonidos, paquetes para WhatsApp y envío con sonido.
(() => {
  const $ = (id) => document.getElementById(id);
  const MAX = Motor.MAX_SEG;
  const VERSION = "1.4.0";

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
        enviar: (packId, stickerId) => P.enviarGuardado({ packId, stickerId, idioma: I18N.lang }),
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

  // ================================================================ navegación: barra inferior, ajustes y pasos
  const VISTAS = ["vCrear", "vMis", "vAjustes"];
  let vistaActual = "vCrear", vistaPrev = "vCrear", paso = 1;
  const setUse = (raiz, n) => raiz.querySelector("use").setAttribute("href", "#i-" + n);
  function ver(id) {
    if (id === "vAjustes" && vistaActual !== "vAjustes") vistaPrev = vistaActual;
    vistaActual = id;
    for (const v of VISTAS) $(v).hidden = v !== id;
    document.querySelectorAll("#nav button").forEach((b) => {
      const on = b.dataset.v === id; b.classList.toggle("on", on);
      setUse(b, (b.dataset.v === "vCrear" ? "add_circle" : "sticky_note_2") + (on ? "_fill" : ""));
    });
    $("btnAtras").hidden = id !== "vAjustes"; $("btnAjustes").hidden = id === "vAjustes";
    $("tituloTop").textContent = id === "vAjustes" ? t("aj.titulo") : id === "vMis" ? t("nav.mis") : t("app.nombre");
    if (id === "vMis") pintarPaquetes();
    window.scrollTo(0, 0);
    actualizarAccion();
  }
  document.querySelectorAll("#nav button").forEach((b) => b.addEventListener("click", () => ver(b.dataset.v)));
  $("btnAjustes").addEventListener("click", () => ver("vAjustes"));
  $("btnAtras").addEventListener("click", () => ver(vistaPrev));
  function irPaso(n) {
    if (n === 2 && !S.visual) return;
    paso = n;
    $("paso1").hidden = n !== 1; $("paso2").hidden = n !== 2;
    document.querySelectorAll("#pasos button").forEach((b) => b.classList.toggle("on", +b.dataset.paso === n));
    window.scrollTo(0, 0);
    actualizarAccion();
    if (n === 2) setTimeout(() => window.dispatchEvent(new Event("resize")), 40); // redibuja las ondas ahora que se ven
  }
  document.querySelectorAll("#pasos button").forEach((b) => b.addEventListener("click", () => irPaso(+b.dataset.paso)));
  $("btnSiguiente").addEventListener("click", () => irPaso(2));
  $("btnPaso1").addEventListener("click", () => irPaso(1));
  // barra de acciones (vista previa + crear): solo en el paso 2 de Crear
  function actualizarAccion() {
    const si = vistaActual === "vCrear" && paso === 2 && !!S.visual;
    $("barraAccion").hidden = !si; document.body.classList.toggle("con-accion", si);
  }
  const abrirWa = async () => { if (P) await P.abrirWhatsAppWeb({ idioma: I18N.lang }); else toast(t("wa.soloAndroid")); };
  $("btnWa").addEventListener("click", abrirWa); $("btnWa2").addEventListener("click", abrirWa);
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
  function pedirTextos(titulo, campos, okTxt = t("mis.guardar")) {
    return new Promise((res) => {
      const ins = campos.map((c) => el("input", { type: "text", value: c.valor || "", placeholder: c.ph || "", maxlength: "120" }));
      abrirHoja(el("h3", null, titulo),
        campos.map((c, i) => [el("label", { class: "campo" }, c.label), ins[i]]),
        el("button", { class: "btn", onclick: () => { cerrarHoja(); res(ins.map((x) => x.value.trim())); } }, okTxt),
        el("button", { class: "btn-sec ancho", onclick: () => { cerrarHoja(); res(null); } }, t("mis.cancelar")));
      setTimeout(() => ins[0] && ins[0].focus(), 50);
    });
  }
  function confirmar(titulo, texto, okTxt = t("mis.si")) {
    return new Promise((res) => abrirHoja(el("h3", null, titulo), el("div", { class: "muted center" }, texto),
      el("button", { class: "btn", onclick: () => { cerrarHoja(); res(true); } }, okTxt),
      el("button", { class: "btn-sec ancho", onclick: () => { cerrarHoja(); res(false); } }, t("mis.cancelar"))));
  }
  const oido = new Audio();
  const lblBtn = (btn, ic, txt) => btn.replaceChildren(ico(ic), ...(txt ? [el("span", null, txt)] : []));
  function oir(url, btn) {
    if (!url) return;
    const txt = btn ? (btn.dataset.txt || "") : "";
    if (!oido.paused && oido.dataset.url === url) { oido.pause(); if (btn) lblBtn(btn, "play_arrow", txt); return; }
    oido.src = url; oido.dataset.url = url; oido.currentTime = 0;
    oido.play().then(() => { if (btn) lblBtn(btn, "stop", txt); }).catch(() => {});
    oido.onended = oido.onpause = () => { if (btn) lblBtn(btn, "play_arrow", txt); };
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
      $("visualInfo").textContent = m.kind === "video" ? t("vis.video", { dur: fmtS(m.duration), w: m.width, h: m.height })
        : m.kind === "anim" ? t("vis.gif", { dur: fmtS(m.duration) }) : t("vis.foto", { w: m.width, h: m.height });
      $("guiaLienzo").style.opacity = ".85"; setTimeout(() => ($("guiaLienzo").style.opacity = "0"), 3500);
      if (S.sound) ventanaAudio();
      App.log("visual", { tipo: m.kind, dur: m.duration, w: m.width, h: m.height, bytes: f.size });
    } catch (e) {
      App.log("visual-error", String(e.message || e));
      toast(t("vis.error", { e: e.message || e }), 4000);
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
    if (!fuente || vistaActual !== "vCrear" || paso !== 2 || document.hidden) return;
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
      $("aTrimTitulo").textContent = t("snd.desde");
    } else {
      aTrim.set(s.duration, { start: 0, end: Math.min(s.duration, MAX), maxLen: MAX, peaks: s.peaks, peakMax: s.peakMax });
      $("aTrimTitulo").textContent = t("snd.parte");
    }
    syncA();
  }
  async function ponerSonido(file, tipo, nombre, extra = {}) {
    try {
      const a = await Motor.probeAudio(file);
      if (a.duration < 0.1) throw new Error(t("snd.corto"));
      S.sound = { file, tipo, nombre, duration: a.duration, peaks: a.peaks, peakMax: a.peakMax, ...extra };
      if (S.visual && S.visual.kind === "video" && tipo !== "grabacion") S.original = false;
      if (aud.src) URL.revokeObjectURL(aud.src);
      aud.src = URL.createObjectURL(file);
      ventanaAudio();
      App.log("sonido", { tipo, nombre, dur: a.duration });
    } catch (e) { toast(t("snd.error", { e: e.message || e }), 4000); }
    marcarLista(); sync();
  }
  $("btnQuitarSonido").addEventListener("click", () => { S.sound = null; aud.pause(); if (S.visual && S.visual.hasAudio) S.original = true; marcarLista(); sync(); });
  $("btnOirSonido").addEventListener("click", () => {
    if (!aud.paused) { aud.pause(); return; }
    aud.currentTime = S.aStart; aud.volume = 1; aud.play().catch(() => {});
    const fin = S.aEnd; const tick = () => { if (aud.paused) return; if (aud.currentTime >= fin) { aud.pause(); return; } requestAnimationFrame(tick); }; tick();
  });
  aud.onplay = () => setUse($("btnOirSonido"), "stop"); aud.onpause = () => setUse($("btnOirSonido"), "play_arrow");
  $("inAudio").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) ponerSonido(f, "archivo", f.name, { limpio: f.name }); });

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
      const timer = setInterval(() => { const s = (performance.now() - t0) / 1000; $("recTxt").textContent = fmtS(s); if (s >= MAX && r.state === "recording") r.stop(); }, 150);
      r.onstop = async () => {
        clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); rec = null; $("recTxt").textContent = t("snd.rec"); setUse(btn, "mic"); btn.classList.remove("on");
        const type = (r.mimeType || "audio/webm").split(";")[0];
        const file = new File([new Blob(chunks, { type })], "grabacion." + (type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"), { type });
        $("recInfo").textContent = t("snd.recInfo");
        await ponerSonido(file, "grabacion", t("snd.miGrabacion"), { emoji: "🎙️", limpio: t("snd.miGrabacion") });
      };
      r.start(200); rec = r; setUse(btn, "stop"); btn.classList.add("on"); $("recInfo").textContent = t("snd.grabando");
    } catch (e) {
      $("recInfo").textContent = e && e.name === "NotAllowedError" ? t("snd.sinPermiso") : t("snd.noGrabo", { e: e.message || e });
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
    if (S.sound) { $("sonidoNombre").textContent = S.sound.nombre; $("sonidoInfo").textContent = fmtS(S.sound.duration) + " · " + t("snd.suena", { d: fmtS(S.aEnd - S.aStart) }); }
    $("rowOriginal").hidden = !(isVid && v.hasAudio);
    $("chkOriginal").checked = !!S.original;
    $("mezcla").hidden = !(S.sound && isVid && v.hasAudio && S.original);
    $("rowVolSonido").hidden = !S.sound; $("rowVolOriginal").hidden = !(isVid && S.original);
    $("btnSiguiente").disabled = !v; document.querySelector('#pasos button[data-paso="2"]').disabled = !v; $("sinSonidoAviso").hidden = !!S.sound; $("btnPrevia").disabled = S.busy;
    if (isVid) $("lblRecorte").textContent = `${fmtS(S.vStart)} → ${fmtS(S.vEnd)} (${fmtS(D())})`;
    $("btnCrear").disabled = !listo() || S.busy;
    actualizarAccion();
    if (v) {
      const partes = [t(v.kind === "video" ? "res.video" : v.kind === "anim" ? "res.gif" : "res.foto"), "512 × 512", fmtS(D())];
      if (S.sound) partes.push(S.sound.nombre);
      else if (isVid && S.original) partes.push(t("res.audioOriginal"));
      else partes.push(t("res.elige"));
      $("resumen").textContent = partes.join(" · ");
    }
  }

  // vista previa: video (o lienzo) + sonido a la vez
  let previaT = 0, previaOn = false;
  function pintarPrevia() { setUse($("btnPrevia"), previaOn ? "stop" : "play_arrow"); $("txtPrevia").textContent = t(previaOn ? "act.detener" : "act.previa"); }
  function pararPrevia() { clearTimeout(previaT); vid.pause(); aud.pause(); previaOn = false; pintarPrevia(); }
  $("btnPrevia").addEventListener("click", () => {
    if (previaOn) return pararPrevia();
    const d = D(); if (!d) return toast(t("act.elegirSonido"));
    previaOn = true; pintarPrevia();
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
      progreso(t("crear.mezclando"), 0.02);
      const mez = await Motor.mezclarWav({
        visual: { kind: v.kind, file: v.file, start: v.kind === "video" ? S.vStart : 0 }, dur: D(),
        music: S.sound ? { file: S.sound.file, start: S.aStart, gain: S.musicVol / 100 } : null,
        original: v.kind === "video" && v.hasAudio && S.original ? { gain: S.origVol / 100 } : null,
        fadeOutMs: S.fadeOut ? 600 : 0,
      });
      if (mez.silent) throw new Error(t("crear.silencio"));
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
      if (!(e && e.name === "AbortError")) { App.log("crear-error", String(e && (e.stack || e.message) || e)); toast(t("crear.error", { e: e.message || e }), 5000); }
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
    const nombre = el("input", { type: "text", value: S.L.text || (S.sound ? (S.sound.limpio || S.sound.nombre.replace(/^\S+\s/, "")) : t("hoja.stickerDefecto")), maxlength: "80" });
    const sel = el("select", null,
      paquetes.map((p) => el("option", { value: p.id, selected: p.id === (S.ultimoPack || (paquetes[0] && paquetes[0].id)) ? "" : null }, `${p.nombre} (${p.stickers.length}/30)`)),
      el("option", { value: "__nuevo" }, t("hoja.nuevoPaq")));
    if (!paquetes.length) sel.value = "__nuevo";
    const nuevoNombre = el("input", { type: "text", placeholder: t("hoja.nombrePaq"), value: t("hoja.paqDefecto"), maxlength: "120" });
    const nuevoAutor = el("input", { type: "text", placeholder: t("hoja.autorPh"), value: localStorage.getItem("autor") || "", maxlength: "120" });
    const cajaNuevo = el("div", null, el("label", { class: "campo" }, t("hoja.nombrePaq")), nuevoNombre, el("label", { class: "campo" }, t("hoja.autor")), nuevoAutor);
    const syncNuevo = () => { cajaNuevo.hidden = sel.value !== "__nuevo"; };
    sel.onchange = syncNuevo; syncNuevo();
    const btnOir = el("button", { class: "btn-sec", "data-txt": t("snd.escuchar"), onclick: (e) => oir(urlSnd, e.currentTarget) }, ico("play_arrow"), el("span", null, t("snd.escuchar")));

    async function guardar() {
      if (sel.value === "__nuevo" && !nuevoAutor.value.trim()) { toast(t("hoja.sinAutor")); nuevoAutor.focus(); return null; }
      let packId = sel.value;
      if (packId === "__nuevo") {
        if (!nuevoNombre.value.trim()) { toast(t("hoja.sinNombrePaq")); return null; }
        try { localStorage.setItem("autor", nuevoAutor.value.trim()); } catch (e) { /* nada */ }
        packId = (await Store.crear(nuevoNombre.value.trim(), nuevoAutor.value.trim())).id;
      }
      const res = await Store.guardar({
        packId, webp: await blobToB64(r.webp), ogg: await blobToB64(r.ogg), info: JSON.stringify(r.info),
        emojis: [...elegidos], nombre: nombre.value.trim() || t("hoja.stickerDefecto"), tray: await hacerTray(r.webp),
      });
      S.ultimoPack = packId;
      const p = res.paquetes.find((x) => x.id === packId);
      return { packId, stickerId: res.id, p };
    }
    const btnGuardar = el("button", { class: "btn" }, ico("save"), t("hoja.guardar"));
    const btnEnviar = el("button", { class: "btn-sec ancho acento" }, ico("send"), t("hoja.guardarEnviar"));
    btnGuardar.onclick = async () => {
      btnGuardar.disabled = true;
      try {
        const g = await guardar(); if (!g) return;
        cerrarHoja();
        const n = g.p.stickers.length;
        toast(t("hoja.guardado", { p: g.p.nombre, n }) + (n === 3 ? t("hoja.yaPuedes") : n < 3 ? t("hoja.faltan", { f: 3 - n }) : ""), 4000);
      } catch (e) { toast(t("hoja.errGuardar", { e: e.message || e }), 5000); } finally { btnGuardar.disabled = false; }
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
      el("h3", null, t("hoja.titulo")),
      el("img", { class: "prev-grande", src: url, alt: "" }),
      el("div", { class: "fila", style: "justify-content:center" }, btnOir, el("span", { class: "muted" }, `${fmtB(r.webp.size)} · ${fmtS(r.info.duracionAudio || D())}`)),
      el("label", { class: "campo" }, t("hoja.nombre")), nombre,
      el("label", { class: "campo" }, t("hoja.emojis")), emo,
      el("label", { class: "campo" }, t("hoja.paquete")), sel, cajaNuevo,
      btnGuardar, btnEnviar,
      el("button", { class: "btn-sec ancho", onclick: cerrarHoja }, t("hoja.descartar")),
    );
  }

  // ================================================================ sonidos (biblioteca)
  let catSel = "todos", playing = null;
  const prev = new Audio();
  function renderCats() {
    const box = $("cats"); box.replaceChildren();
    for (const c of [{ id: "todos", nombre: t("snd.todos", { n: Biblioteca.lista.length }) }].concat(Biblioteca.categorias))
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
        const pl = el("button", { class: "redondo", title: t("snd.escuchar") }, ico("play_arrow"));
        pl.onclick = (e) => { e.stopPropagation(); escuchar(s, pl); };
        box.append(el("div", { class: "item", "data-id": s.id, onclick: () => escuchar(s, pl) },
          el("span", { class: "em" }, s.emoji),
          el("div", { class: "tx" }, el("b", null, s.nombre), el("small", null, fmtS(s.dur) + (s.nota ? " · " + s.nota : ""))),
          pl, el("button", { class: "usar", onclick: (e) => { e.stopPropagation(); usar(s); } }, t("snd.usar"))));
      }
    }
    if (!n) box.append(el("div", { class: "muted center pie" }, t("snd.ninguno")));
    marcarLista();
  }
  function marcarLista() { document.querySelectorAll("#lista .item").forEach((r) => r.classList.toggle("on", !!S.sound && S.sound.id === r.dataset.id)); }
  async function escuchar(s, btn) {
    if (playing === s.id && !prev.paused) { prev.pause(); lblBtn(btn, "play_arrow"); playing = null; return; }
    document.querySelectorAll("#lista .redondo").forEach((x) => lblBtn(x, "play_arrow"));
    lblBtn(btn, "refresh");
    try {
      const f = await Biblioteca.render(s.id);
      if (prev.src) URL.revokeObjectURL(prev.src);
      prev.src = URL.createObjectURL(f); playing = s.id;
      await prev.play(); lblBtn(btn, "stop");
      prev.onended = () => { lblBtn(btn, "play_arrow"); playing = null; };
    } catch (e) { lblBtn(btn, "play_arrow"); }
  }
  async function usar(s) {
    prev.pause();
    const f = await Biblioteca.render(s.id);
    await ponerSonido(f, "biblioteca", s.emoji + " " + s.nombre, { id: s.id, emoji: s.emoji });
    toast(S.visual ? t("snd.elegido", { n: s.nombre }) : t("snd.elegidoSinVisual"));
    $("sonidoSel").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  $("buscar").addEventListener("input", renderLista);

  // ================================================================ mis stickers
  let paqActual = null, cache = [];
  async function pintarPaquetes() {
    try { cache = await Store.listar(); } catch (e) { toast(t("mis.errLeer", { e: e.message || e })); return; }
    const box = $("paquetes"); box.replaceChildren();
    if (!cache.length) box.append(el("div", { class: "muted center pie" }, t("mis.vacio")));
    for (const p of cache) {
      const estado = el("div", { class: "ok" });
      box.append(el("div", { class: "paq", onclick: () => abrirPaquete(p.id) },
        el("img", { src: p.stickers.length ? Store.url(p, "tray.png") : "", alt: "" }),
        el("div", { class: "grow" }, el("b", null, p.nombre), el("div", { class: "muted" }, (p.autor ? p.autor + " · " : "") + t("mis.stickers", { n: p.stickers.length })), estado),
        ico("navigate_next")));
      if (p.stickers.length >= 3) Store.estado(p.id).then((ok) => { if (ok) estado.textContent = t("mis.enWa"); }).catch(() => {});
    }
    if (paqActual) pintarPaquete();
  }
  function abrirPaquete(id) { paqActual = id; $("misLista").hidden = true; $("misPaquete").hidden = false; pintarPaquete(); window.scrollTo(0, 0); }
  $("btnVolverPaquetes").addEventListener("click", () => { paqActual = null; $("misLista").hidden = false; $("misPaquete").hidden = true; pintarPaquetes(); });
  function pintarPaquete() {
    const p = cache.find((x) => x.id === paqActual);
    if (!p) { paqActual = null; $("misLista").hidden = false; $("misPaquete").hidden = true; return; }
    $("paqTray").src = p.stickers.length ? Store.url(p, "tray.png") : "";
    $("paqNombre").textContent = p.nombre; $("paqAutor").textContent = p.autor || t("mis.sinAutor");
    $("paqCuenta").textContent = t("mis.stickers", { n: p.stickers.length });
    const faltan = Math.max(0, 3 - p.stickers.length);
    $("btnAgregarWa").disabled = !!faltan;
    $("paqEstado").textContent = faltan ? t("mis.faltan", { f: faltan }) : "";
    if (!faltan) Store.estado(p.id).then((ok) => { if (ok) $("paqEstado").textContent = t("mis.yaEsta"); }).catch(() => {});
    const g = $("grilla"); g.replaceChildren();
    for (const s of p.stickers) g.append(el("button", { onclick: () => hojaSticker(p, s) }, el("img", { src: Store.url(p, s.id + ".webp"), alt: s.nombre || "" }), s.sonido ? el("span", { class: "snd" }, ico("volume_up")) : null));
  }
  function hojaSticker(p, s) {
    const btnOir = s.sonido ? el("button", { class: "btn-sec", "data-txt": t("snd.escuchar"), onclick: (e) => oir(Store.url(p, s.id + ".ogg"), e.currentTarget) }, ico("play_arrow"), el("span", null, t("snd.escuchar"))) : null;
    const otros = cache.filter((x) => x.id !== p.id);
    const mover = otros.length ? el("select", { onchange: async (e) => { if (!e.target.value) return; try { cache = await Store.mover(p.id, e.target.value, s.id); cerrarHoja(); pintarPaquete(); toast(t("mis.movido")); } catch (er) { toast(er.message || String(er)); } } },
      el("option", { value: "" }, t("mis.mover")), otros.map((o) => el("option", { value: o.id }, o.nombre))) : null;
    abrirHoja(
      el("h3", null, s.nombre || t("mis.sticker")),
      el("img", { class: "prev-grande", src: Store.url(p, s.id + ".webp"), alt: "" }),
      el("div", { class: "fila", style: "justify-content:center" }, btnOir, el("span", { class: "muted" }, (s.emojis || []).join(" "))),
      s.sonido ? el("button", { class: "btn", onclick: async () => { cerrarHoja(); try { await Store.enviar(p.id, s.id); } catch (e) { toast(e.message || String(e), 4000); } } }, ico("send"), t("mis.enviar")) : null,
      el("button", { class: "btn-sec ancho", onclick: async () => {
        try { const r = await fetch(Store.url(p, s.id + ".webp")); cache = await Store.tray(p.id, await hacerTray(await r.blob())); cerrarHoja(); pintarPaquete(); toast(t("mis.iconoOk")); } catch (e) { toast(e.message || String(e)); }
      } }, ico("star"), t("mis.icono")),
      mover,
      el("button", { class: "btn-sec ancho peligro", style: "margin-top:8px", onclick: async () => {
        if (!(await confirmar(t("mis.elimStickerQ"), t("mis.elimStickerT"), t("mis.eliminar")))) return;
        cache = await Store.borrarSticker(p.id, s.id); pintarPaquete();
      } }, ico("delete"), t("mis.elimSticker")),
    );
  }
  $("btnNuevoPaquete").addEventListener("click", async () => {
    const r = await pedirTextos(t("mis.nuevoTitulo"), [{ label: t("mis.nombre"), valor: t("hoja.paqDefecto") }, { label: t("hoja.autor"), valor: localStorage.getItem("autor") || "", ph: t("mis.tuNombre") }], t("mis.crear"));
    if (!r || !r[0]) return;
    if (!r[1]) { toast(t("hoja.sinAutor")); return; }
    try { localStorage.setItem("autor", r[1]); } catch (e) { /* nada */ }
    const c = await Store.crear(r[0], r[1]); cache = c.paquetes; S.ultimoPack = c.id; abrirPaquete(c.id);
  });
  $("btnEditarPaquete").addEventListener("click", async () => {
    const p = cache.find((x) => x.id === paqActual); if (!p) return;
    const r = await pedirTextos(t("mis.nombreAutor"), [{ label: t("mis.nombrePaq"), valor: p.nombre }, { label: t("hoja.autor"), valor: p.autor || localStorage.getItem("autor") || "", ph: t("mis.tuNombre") }]);
    if (!r || !r[0]) return;
    if (!r[1]) { toast(t("mis.autorObl")); return; }
    cache = await Store.editar(p.id, r[0], r[1]); pintarPaquete();
  });
  $("btnBorrarPaquete").addEventListener("click", async () => {
    const p = cache.find((x) => x.id === paqActual); if (!p) return;
    if (!(await confirmar(t("mis.elimPaqQ", { p: p.nombre }), t("mis.elimPaqT", { n: p.stickers.length }), t("mis.eliminar")))) return;
    cache = await Store.borrar(p.id); paqActual = null; $("misLista").hidden = false; $("misPaquete").hidden = true; pintarPaquetes();
  });
  // Revisa el paquete con las reglas de WhatsApp antes de enviárselo.
  const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  async function validarPaquete(p) {
    const err = [];
    if (!p.nombre || !p.nombre.trim()) err.push(t("val.sinNombre"));
    if (!p.autor || !p.autor.trim()) err.push(t("val.sinAutor"));
    if (p.stickers.length < 3) err.push(t("val.pocos", { n: p.stickers.length }));
    if (p.stickers.length > 30) err.push(t("val.muchos"));
    try {
      const tb = await (await fetch(Store.url(p, "tray.png"))).blob();
      const bm = await createImageBitmap(tb);
      if (bm.width !== 96 || bm.height !== 96) err.push(t("val.iconoTam", { w: bm.width, h: bm.height }));
      if (tb.size > 50 * 1024) err.push(t("val.iconoPeso", { p: fmtB(tb.size) }));
      bm.close();
    } catch (e) { err.push(t("val.sinIcono")); }
    for (const [i, s] of p.stickers.entries()) {
      const n = t("val.sticker", { i: i + 1 });
      try {
        const b = new Uint8Array(await (await (await fetch(Store.url(p, s.id + ".webp"))).blob()).arrayBuffer());
        if (b.length > 500 * 1024) err.push(t("val.peso", { n, p: fmtB(b.length) }));
        let w = 0, h = 0, frames = 0, total = 0, corto = false;
        for (let o = 12; o + 8 <= b.length;) {
          const tag = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
          const len = b[o + 4] | (b[o + 5] << 8) | (b[o + 6] << 16) | (b[o + 7] << 24);
          if (tag === "VP8X") { w = u24(b, o + 12) + 1; h = u24(b, o + 15) + 1; }
          if (tag === "ANMF") { frames++; const d = u24(b, o + 8 + 12); total += d; if (d < 8) corto = true; }
          o += 8 + len + (len & 1);
        }
        if (w !== 512 || h !== 512) err.push(t("val.tam", { n, w, h }));
        if (frames < 2) err.push(t("val.animado", { n }));
        if (total > 10000) err.push(t("val.dura", { n, d: fmtS(total / 1000) }));
        if (corto) err.push(t("val.cuadros", { n }));
        if (!s.emojis || !s.emojis.length) err.push(t("val.emoji", { n }));
      } catch (e) { err.push(t("val.noLeyo", { n, e: e.message || e })); }
    }
    return err;
  }
  $("btnAgregarWa").addEventListener("click", async () => {
    const p = cache.find((x) => x.id === paqActual); if (!p) return;
    const err = await validarPaquete(p);
    if (err.length) {
      App.log("paquete-invalido", err);
      abrirHoja(el("h3", null, t("mis.corregir")), el("ul", { class: "errores" }, err.map((x) => el("li", null, x))),
        !p.autor ? el("button", { class: "btn", onclick: () => { cerrarHoja(); $("btnEditarPaquete").click(); } }, ico("edit"), t("mis.ponerAutor")) : null,
        el("button", { class: "btn-sec", onclick: cerrarHoja }, t("mis.cerrar")));
      return;
    }
    try {
      const r = await Store.agregar(p.id);
      if (r && r.ok) toast(t("mis.agregado"), 3500);
      else if (r && r.error) { App.log("whatsapp-rechazo", r.error); toast(t("mis.rechazo", { e: r.error }), 6000); }
      else toast(t("mis.cancelado"));
      pintarPaquete();
    } catch (e) { toast(e.message || String(e), 5000); }
  });

  // ================================================================ ajustes e idioma
  const marcarIdioma = () => document.querySelectorAll("#segIdioma button").forEach((b) => b.classList.toggle("on", b.dataset.v === I18N.lang));
  seg("segIdioma", (v) => I18N.poner(v));
  document.addEventListener("idioma", () => {
    marcarIdioma(); $("versionTxt").textContent = t("aj.version", { v: VERSION });
    renderCats(); renderLista(); sync(); pintarPrevia(); ver(vistaActual);
    if (paqActual) pintarPaquete();
  });

  // ================================================================ arranque + pantalla de carga
  I18N.aplicar(); marcarIdioma(); $("versionTxt").textContent = t("aj.version", { v: VERSION });
  renderCats(); renderLista(); sync(); ver("vCrear"); irPaso(1);
  App.log("inicio", { version: VERSION, nativo: NATIVO, idioma: I18N.lang });
  Promise.all([document.fonts ? document.fonts.ready : 0, new Promise((r) => setTimeout(r, Math.max(0, 1500 - performance.now())))]).then(() => {
    const sp = $("splash"); sp.classList.add("fuera"); setTimeout(() => sp.remove(), 500);
  });
})();
