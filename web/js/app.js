// Interfaz de Stickers con Sonido.
(() => {
  const $ = (id) => document.getElementById(id);
  const MAX = Motor.MAX_SEG;

  // ================================================================ registro (para diagnosticar en el teléfono)
  const LOG = [];
  const App = (window.App = {
    log(ev, data) {
      const line = new Date().toISOString().slice(11, 19) + " " + ev + (data !== undefined ? " " + (typeof data === "string" ? data : JSON.stringify(data)) : "");
      LOG.push(line); if (LOG.length > 300) LOG.shift();
      console.log("[app]", line);
      const box = $("logBox"); if (box) box.textContent = LOG.slice(-120).join("\n");
    },
  });
  window.addEventListener("error", (e) => App.log("error", String(e.message)));
  window.addEventListener("unhandledrejection", (e) => App.log("promesa", String(e.reason && e.reason.message || e.reason)));

  // ================================================================ formato peruano
  // Coma decimal y espacio fino para miles (convención usada en Perú).
  const nf1 = { format: (x) => x.toFixed(1).replace(".", ",") };
  const nf0 = { format: (x) => String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") };
  const fmtS = (t) => nf1.format(Math.max(0, t)) + " s";
  const fmtB = (b) => (b >= 1e6 ? nf1.format(b / 1e6) + " MB" : nf0.format(b / 1000) + " KB");
  const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  // ================================================================ puente nativo (Capacitor)
  const Nativo = (() => {
    const C = window.Capacitor;
    const isNative = !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform());
    let P = null;
    try { if (isNative) P = C.registerPlugin ? C.registerPlugin("Archivos") : C.Plugins.Archivos; } catch (e) { App.log("plugin", String(e)); }
    return { isNative, P };
  })();
  function blobToB64(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  }
  function descargar(blob, nombre) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
  }
  async function guardar(blob, nombre, mime) {
    if (Nativo.P) { const r = await Nativo.P.guardar({ base64: await blobToB64(blob), nombre, mime }); return r.ruta; }
    descargar(blob, nombre); return "Descargas/" + nombre;
  }
  async function compartir(blob, nombre, mime, whatsapp = false) {
    if (Nativo.P) return Nativo.P.compartir({ base64: await blobToB64(blob), nombre, mime, whatsapp });
    const f = new File([blob], nombre, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f] });
    descargar(blob, nombre);
  }

  // ================================================================ estado
  const S = {
    visual: null,            // { kind, file, url, width, height, duration, anim, hasAudio }
    vStart: 0, vEnd: 0,
    sound: null,             // { file, nombre, tipo, duration, peaks, peakMax, id }
    aStart: 0, aEnd: 0,
    musicVol: 100, origVol: 0, fadeOut: false,
    framing: "recortar", bg: "#ffffff", fps: 24,
    busy: false, abort: null, result: null,
  };
  const D = () => {
    if (!S.visual) return 0;
    if (S.visual.kind === "video") return Math.max(0, S.vEnd - S.vStart);
    if (S.sound) return Math.max(0, S.aEnd - S.aStart);
    return S.visual.kind === "anim" ? Math.min(MAX, S.visual.duration) : 0;
  };
  const listo = () => !!S.visual && D() >= 0.3 && (!!S.sound || (S.visual.kind === "video" && S.visual.hasAudio && S.origVol > 0));

  // ================================================================ recortador táctil
  function makeTrim(host, { onChange, onScrub, waveform = false }) {
    host.innerHTML = "";
    const track = document.createElement("div"); track.className = "trim";
    const cv = document.createElement("canvas");
    const sel = document.createElement("div"); sel.className = "sel";
    const ph = document.createElement("div"); ph.className = "ph";
    const hs = document.createElement("div"); hs.className = "h";
    const he = document.createElement("div"); he.className = "h";
    track.append(cv, sel, ph, hs, he);
    const times = document.createElement("div"); times.className = "trim-times";
    const t0 = document.createElement("span"), t1 = document.createElement("span"); times.append(t0, t1);
    host.append(track, times);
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
      c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--muted") || "#888";
      const n = T.peaks.length, w = cv.width / n, mid = cv.height / 2, k = (cv.height * 0.45) / (T.peakMax || 1);
      for (let i = 0; i < n; i++) { const hh = Math.max(1, T.peaks[i] * k); c.fillRect(i * w, mid - hh, Math.max(1, w - 0.5), hh * 2); }
    }
    const clamp = () => {
      if (T.fixed) {
        const L = Math.min(T.fixed, T.dur);
        T.start = Math.max(0, Math.min(T.start, T.dur - L)); T.end = T.start + L;
      } else {
        T.start = Math.max(0, Math.min(T.start, T.dur - T.minLen));
        T.end = Math.max(T.start + Math.min(T.minLen, T.dur), Math.min(T.end, T.dur, T.start + T.maxLen));
      }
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
      track.setPointerCapture(e.pointerId);
      move(e);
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
    const up = () => { if (drag && drag.k !== "p") onChange && onChange("fin"); drag = null; };
    track.addEventListener("pointerup", up); track.addEventListener("pointercancel", up);
    function changed(which) { T.playhead = which === "e" ? T.end : T.start; layout(); onChange && onChange(which); }
    window.addEventListener("resize", () => { draw(); });
    return {
      set(dur, o = {}) { Object.assign(T, { dur, start: 0, end: 0, fixed: 0, maxLen: MAX, peaks: null, peakMax: 1 }, o); clamp(); T.playhead = T.start; layout(); requestAnimationFrame(draw); },
      setFixed(L) { T.fixed = L; clamp(); layout(); },
      setPlayhead(t) { T.playhead = t; layout(); },
      get start() { return T.start; }, get end() { return T.end; }, get dur() { return T.dur; },
    };
  }

  // ================================================================ 1. visual
  const vPrev = $("vPrev"), iPrev = $("iPrev");
  const vTrim = makeTrim($("vTrim"), {
    onChange: (w) => {
      S.vStart = vTrim.start; S.vEnd = vTrim.end;
      const t = w === "e" ? S.vEnd : S.vStart;
      try { vPrev.pause(); vPrev.currentTime = t; } catch (e) { /* nada */ }
      if (S.sound) { aTrim.setFixed(Math.min(D(), S.sound.duration)); syncA(); }
      refresh();
    },
    onScrub: (t) => { try { vPrev.currentTime = t; } catch (e) { /* nada */ } },
  });
  $("inVisual").addEventListener("change", async (ev) => {
    const f = ev.target.files && ev.target.files[0]; ev.target.value = "";
    if (!f) return;
    $("visualInfo").textContent = "Leyendo " + f.name + "…";
    try {
      const m = await Motor.probeVisual(f);
      if (S.visual && S.visual.url) URL.revokeObjectURL(S.visual.url);
      S.visual = { ...m, file: f, url: URL.createObjectURL(f), hasAudio: false };
      S.result = null; $("resultado").hidden = true;
      $("visualPrev").hidden = false;
      if (m.kind === "video") {
        iPrev.hidden = true; vPrev.hidden = false; vPrev.src = S.visual.url; vPrev.muted = true;
        $("vTrimWrap").hidden = false;
        vTrim.set(m.duration, { start: 0, end: Math.min(m.duration, 8) });
        S.vStart = vTrim.start; S.vEnd = vTrim.end;
        $("visualInfo").textContent = `Video · ${fmtS(m.duration)} · ${m.width}×${m.height}. Arrastra las asas verdes para elegir hasta 10 s.`;
        Motor.hasAudioTrack(f).then((has) => { S.visual.hasAudio = has; if (has && !S.sound) S.origVol = 100; syncMix(); refresh(); });
      } else {
        vPrev.hidden = true; vPrev.removeAttribute("src"); iPrev.hidden = false; iPrev.src = S.visual.url;
        $("vTrimWrap").hidden = true;
        $("visualInfo").textContent = m.kind === "anim" ? `GIF animado · ${fmtS(m.duration)} · ${m.width}×${m.height}. Se repite mientras dure el sonido.` : `Foto · ${m.width}×${m.height}. El sticker dura lo que dure el sonido.`;
      }
      if (S.sound) setAudioWindow();
      App.log("visual", { tipo: m.kind, dur: m.duration, w: m.width, h: m.height, bytes: f.size });
    } catch (e) {
      App.log("visual-error", String(e.message || e));
      $("visualInfo").textContent = "No se pudo leer: " + (e.message || e);
      S.visual = null; $("visualPrev").hidden = true; $("vTrimWrap").hidden = true;
    }
    syncMix(); refresh();
  });

  // ================================================================ 2. sonido
  const aTrim = makeTrim($("aTrim"), { waveform: true, onChange: () => { syncA(); refresh(); }, onScrub: (t) => { aud.currentTime = t; } });
  const aud = new Audio(); aud.preload = "auto";
  function syncA() { S.aStart = aTrim.start; S.aEnd = aTrim.end; $("aTrimLbl").textContent = fmtS(S.aEnd - S.aStart); }
  function setAudioWindow() {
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
  async function setSound(file, tipo, nombre, id = null) {
    try {
      const a = await Motor.probeAudio(file);
      if (a.duration < 0.1) throw new Error("El audio es demasiado corto");
      S.sound = { file, tipo, nombre, id, duration: a.duration, peaks: a.peaks, peakMax: a.peakMax };
      if (S.visual && S.visual.kind === "video" && S.origVol === 100 && tipo !== "grabacion") S.origVol = 0;
      $("sonidoSel").hidden = false; $("sonidoNombre").textContent = nombre + " · " + fmtS(a.duration);
      if (aud.src) URL.revokeObjectURL(aud.src);
      aud.src = URL.createObjectURL(file);
      setAudioWindow();
      S.result = null; $("resultado").hidden = true;
      App.log("sonido", { tipo, nombre, dur: a.duration, bytes: file.size });
    } catch (e) {
      App.log("sonido-error", String(e.message || e));
      alert("No se pudo usar ese audio: " + (e.message || e));
    }
    marcarLista(); syncMix(); refresh();
  }
  $("btnQuitarSonido").addEventListener("click", () => {
    S.sound = null; aud.pause(); $("sonidoSel").hidden = true;
    if (S.visual && S.visual.kind === "video" && S.visual.hasAudio) S.origVol = 100;
    marcarLista(); syncMix(); refresh();
  });

  // pestañas
  document.querySelectorAll("#tabsSonido button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#tabsSonido button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll("[data-pane]").forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.t; });
  }));

  // biblioteca
  let catSel = "todos", playing = null;
  const prevAudio = new Audio();
  function renderCats() {
    const box = $("cats"); box.innerHTML = "";
    const all = [{ id: "todos", nombre: "Todos (" + Biblioteca.lista.length + ")" }].concat(Biblioteca.categorias);
    for (const c of all) {
      const b = document.createElement("button"); b.textContent = c.nombre; b.className = c.id === catSel ? "on" : "";
      b.onclick = () => { catSel = c.id; renderCats(); renderLista(); }; box.append(b);
    }
  }
  function renderLista() {
    const q = norm($("buscar").value.trim()), box = $("lista"); box.innerHTML = "";
    let n = 0;
    for (const cat of Biblioteca.categorias) {
      if (catSel !== "todos" && catSel !== cat.id) continue;
      const items = Biblioteca.lista.filter((s) => s.cat === cat.id && (!q || norm(s.nombre + " " + s.nota + " " + cat.nombre).includes(q)));
      if (!items.length) continue;
      const g = document.createElement("div"); g.className = "grupo"; g.textContent = cat.nombre; box.append(g);
      for (const s of items) {
        n++;
        const row = document.createElement("div"); row.className = "item"; row.dataset.id = s.id;
        const em = document.createElement("span"); em.className = "em"; em.textContent = s.emoji;
        const tx = document.createElement("div"); tx.className = "tx";
        const b = document.createElement("b"); b.textContent = s.nombre;
        const sm = document.createElement("small"); sm.textContent = fmtS(s.dur) + (s.nota ? " · " + s.nota : "");
        tx.append(b, sm);
        const pl = document.createElement("button"); pl.className = "play"; pl.textContent = "▶"; pl.title = "Escuchar";
        pl.onclick = (e) => { e.stopPropagation(); escuchar(s, pl); };
        const us = document.createElement("button"); us.className = "usar"; us.textContent = "Usar";
        us.onclick = (e) => { e.stopPropagation(); usarBiblioteca(s); };
        row.onclick = () => escuchar(s, pl);
        row.append(em, tx, pl, us); box.append(row);
      }
    }
    if (!n) { const d = document.createElement("div"); d.className = "item muted"; d.textContent = "No hay sonidos con ese nombre."; box.append(d); }
    marcarLista();
  }
  function marcarLista() { document.querySelectorAll("#lista .item").forEach((r) => r.classList.toggle("on", !!S.sound && S.sound.id === r.dataset.id)); }
  async function escuchar(s, btn) {
    if (playing === s.id && !prevAudio.paused) { prevAudio.pause(); btn.textContent = "▶"; playing = null; return; }
    document.querySelectorAll("#lista .play").forEach((x) => (x.textContent = "▶"));
    btn.textContent = "…";
    try {
      const f = await Biblioteca.render(s.id);
      if (prevAudio.src) URL.revokeObjectURL(prevAudio.src);
      prevAudio.src = URL.createObjectURL(f); playing = s.id;
      await prevAudio.play(); btn.textContent = "■";
      prevAudio.onended = () => { btn.textContent = "▶"; playing = null; };
    } catch (e) { btn.textContent = "▶"; App.log("escuchar-error", String(e.message || e)); }
  }
  async function usarBiblioteca(s) {
    prevAudio.pause();
    const f = await Biblioteca.render(s.id);
    await setSound(f, "biblioteca", s.emoji + " " + s.nombre, s.id);
  }
  $("buscar").addEventListener("input", renderLista);

  // mi música
  $("inAudio").addEventListener("change", (ev) => {
    const f = ev.target.files && ev.target.files[0]; ev.target.value = "";
    if (f) setSound(f, "archivo", "📁 " + f.name);
  });

  // grabar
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
      const timer = setInterval(() => { const s = (performance.now() - t0) / 1000; btn.textContent = "■ Detener · " + nf1.format(s) + " s"; if (s >= MAX && r.state === "recording") r.stop(); }, 150);
      r.onstop = async () => {
        clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); rec = null;
        btn.classList.remove("on"); btn.textContent = "● Grabar de nuevo";
        const type = (r.mimeType || "audio/webm").split(";")[0];
        const file = new File([new Blob(chunks, { type })], "grabacion." + (type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"), { type });
        $("recInfo").textContent = "Grabación lista.";
        await setSound(file, "grabacion", "🎙️ Mi grabación");
      };
      r.start(200); rec = r; btn.classList.add("on");
      $("recInfo").textContent = "Grabando… habla ahora.";
    } catch (e) {
      App.log("grabar-error", String(e.message || e));
      $("recInfo").textContent = e && e.name === "NotAllowedError" ? "Sin permiso de micrófono. Actívalo en Ajustes › Apps › Stickers con Sonido › Permisos." : "No se pudo grabar: " + (e.message || e);
    }
  });

  // mezcla
  function syncMix() {
    const isVid = S.visual && S.visual.kind === "video" && S.visual.hasAudio;
    $("mezcla").hidden = !(S.sound || isVid);
    $("rowMusica").hidden = !S.sound;
    $("rowOriginal").hidden = !isVid;
    $("volMusica").value = S.musicVol; $("volMusicaV").textContent = S.musicVol + " %";
    $("volOriginal").value = S.origVol; $("volOriginalV").textContent = S.origVol + " %";
    $("btnPrevia").hidden = !(S.visual && (S.sound || isVid));
  }
  $("volMusica").addEventListener("input", (e) => { S.musicVol = +e.target.value; syncMix(); });
  $("volOriginal").addEventListener("input", (e) => { S.origVol = +e.target.value; syncMix(); refresh(); });
  $("fadeOut").addEventListener("change", (e) => { S.fadeOut = e.target.checked; });

  // vista previa aproximada (sin codificar)
  let prevTimer = 0;
  function pararPrevia() { clearTimeout(prevTimer); try { vPrev.pause(); } catch (e) { /* nada */ } aud.pause(); $("btnPrevia").textContent = "▶ Vista previa"; }
  $("btnPrevia").addEventListener("click", async () => {
    if ($("btnPrevia").textContent.startsWith("■")) return pararPrevia();
    const d = D(); if (!d) return;
    $("btnPrevia").textContent = "■ Detener";
    if (S.visual.kind === "video") {
      vPrev.currentTime = S.vStart; vPrev.muted = !(S.origVol > 0); vPrev.volume = Math.min(1, S.origVol / 100);
      vPrev.play().catch(() => {});
    }
    if (S.sound) { aud.currentTime = S.aStart; aud.volume = Math.min(1, S.musicVol / 100); aud.play().catch(() => {}); }
    prevTimer = setTimeout(pararPrevia, d * 1000);
  });

  // ================================================================ 3. formato
  function seg(id, key, cast = (x) => x) {
    document.querySelectorAll("#" + id + " button").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll("#" + id + " button").forEach((x) => x.classList.toggle("on", x === b));
      S[key] = cast(b.dataset.v); $("rowFondo").hidden = S.framing !== "ajustar"; refresh();
    }));
  }
  seg("segEncuadre", "framing"); seg("segFps", "fps", Number);
  document.querySelectorAll("#colores button").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("#colores button").forEach((x) => x.classList.toggle("on", x === b)); S.bg = b.dataset.c;
  }));

  // ================================================================ 4. crear
  function refresh() {
    $("secSonido").classList.toggle("off", !S.visual || S.busy);
    const ok = listo();
    $("secFormato").classList.toggle("off", !ok || S.busy);
    $("secCrear").classList.toggle("off", !ok && !S.result);
    $("btnCrear").disabled = !ok || S.busy;
    $("btnEnviar").disabled = !ok || S.busy;
    $("vTrimLbl").textContent = S.visual && S.visual.kind === "video" ? fmtS(D()) : "";
    if (S.visual) {
      const partes = [S.visual.kind === "video" ? "Video " + fmtS(D()) : S.visual.kind === "anim" ? "GIF" : "Foto"];
      if (S.sound) partes.push(S.sound.nombre);
      if (S.visual.kind === "video" && S.visual.hasAudio && S.origVol > 0) partes.push("audio original " + S.origVol + " %");
      partes.push(S.framing === "original" ? "proporción original" : "512×512", S.fps + " fps", "dura " + fmtS(D()));
      $("resumen").textContent = partes.join(" · ");
    }
  }
  $("btnCrear").addEventListener("click", async () => {
    if (!listo() || S.busy) return;
    pararPrevia(); prevAudio.pause();
    S.busy = true; S.abort = new AbortController(); refresh();
    $("progreso").hidden = false; $("error").hidden = true; $("resultado").hidden = true;
    const prog = (txt, f) => { $("progTxt").textContent = txt; $("barra").style.width = Math.round(f * 100) + "%"; };
    const v = S.visual;
    const job = {
      visual: { kind: v.kind, file: v.file, width: v.width, height: v.height, anim: v.anim, start: v.kind === "video" ? S.vStart : 0 },
      dur: D(), fps: S.fps, framing: S.framing, bg: S.bg,
      music: S.sound ? { file: S.sound.file, start: S.aStart, gain: S.musicVol / 100 } : null,
      original: v.kind === "video" && v.hasAudio && S.origVol > 0 ? { gain: S.origVol / 100 } : null,
      fadeOutMs: S.fadeOut ? 600 : 0,
    };
    try {
      const r = await Motor.crear(job, { onProgress: prog, signal: S.abort.signal });
      S.result = r;
      const vid = $("resVideo");
      if (vid.src) URL.revokeObjectURL(vid.src);
      vid.src = URL.createObjectURL(r.blob);
      $("resInfo").textContent = `${r.ext.toUpperCase()} · ${r.w}×${r.h} · ${fmtS(r.dur)} · ${fmtB(r.blob.size)}` + (r.silent ? " · ⚠️ el sonido quedó en silencio" : "");
      $("resultado").hidden = false;
      setTimeout(() => $("resultado").scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (e) {
      if (e && e.name === "AbortError") prog("Cancelado", 0);
      else { App.log("crear-error", String(e && (e.stack || e.message) || e)); $("error").hidden = false; $("error").textContent = "No se pudo crear: " + (e.message || e); }
    } finally {
      S.busy = false; S.abort = null; $("progreso").hidden = true; refresh();
    }
  });
  $("btnCancelar").addEventListener("click", () => S.abort && S.abort.abort());

  const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  async function conBoton(btn, fn) {
    const txt = btn.textContent; btn.disabled = true;
    try { await fn(); } catch (e) { App.log("accion-error", String(e.message || e)); alert(e.message || e); } finally { btn.disabled = false; btn.textContent = txt; }
  }
  $("btnGuardar").addEventListener("click", () => conBoton($("btnGuardar"), async () => {
    const r = S.result; if (!r) return;
    const ruta = await guardar(r.blob, `sticker-sonido-${stamp()}.${r.ext}`, r.blob.type || "video/mp4");
    $("btnGuardar").textContent = "✅ Guardado"; App.log("guardado", ruta);
    setTimeout(() => ($("btnGuardar").textContent = "💾 Guardar en la galería"), 2500);
    alert("Guardado en " + ruta + ".\nAhora ábrelo desde WhatsApp › Stickers › Crear.");
  }));
  $("btnCompartir").addEventListener("click", () => conBoton($("btnCompartir"), async () => {
    const r = S.result; if (!r) return;
    await compartir(r.blob, `sticker-sonido-${stamp()}.${r.ext}`, r.blob.type || "video/mp4");
  }));
  $("btnAudio").addEventListener("click", () => conBoton($("btnAudio"), async () => {
    const r = S.result; if (!r) return;
    const a = await Motor.encodeAudioFile(r.pcm);
    const ruta = await guardar(a.blob, `sonido-sticker-${stamp()}.${a.ext}`, a.mime);
    alert("Audio guardado en " + ruta + ".\nEn WhatsApp puedes usarlo con «Importar audio».");
  }));
  $("btnWhatsApp").addEventListener("click", () => conBoton($("btnWhatsApp"), async () => {
    if (Nativo.P) await Nativo.P.abrirWhatsApp(); else window.open("https://web.whatsapp.com", "_blank");
  }));

  // Atajo sin WhatsApp Web: guarda el video y abre WhatsApp en un solo toque.
  $("btnRapido").addEventListener("click", () => conBoton($("btnRapido"), async () => {
    const r = S.result; if (!r) return;
    const ruta = await guardar(r.blob, `sticker-sonido-${stamp()}.${r.ext}`, r.blob.type || "video/mp4");
    App.log("guardado", ruta);
    if (Nativo.P) await Nativo.P.abrirWhatsApp(); else window.open("https://web.whatsapp.com", "_blank");
  }));

  // ================================================================ envío como sticker con sonido (WhatsApp Web integrado)
  $("btnDirecto").addEventListener("click", () => conBoton($("btnDirecto"), async () => {
    if (Nativo.P) await Nativo.P.abrirWhatsAppWeb(); else alert("Esto funciona en la app de Android. En la computadora usa la extensión de Chrome.");
  }));
  $("btnEnviar").addEventListener("click", async () => {
    if (!listo() || S.busy) return;
    pararPrevia(); prevAudio.pause();
    S.busy = true; S.abort = new AbortController(); refresh();
    $("progreso").hidden = false; $("error").hidden = true;
    const prog = (txt, f) => { $("progTxt").textContent = txt; if (f != null) $("barra").style.width = Math.round(f * 100) + "%"; };
    const v = S.visual;
    try {
      prog("Mezclando el sonido…", 0.02);
      const job = {
        visual: { kind: v.kind, file: v.file, start: v.kind === "video" ? S.vStart : 0 }, dur: D(),
        music: S.sound ? { file: S.sound.file, start: S.aStart, gain: S.musicVol / 100 } : null,
        original: v.kind === "video" && v.hasAudio && S.origVol > 0 ? { gain: S.origVol / 100 } : null,
        fadeOutMs: S.fadeOut ? 600 : 0,
      };
      const mez = await Motor.mezclarWav(job);
      if (mez.silent) throw new Error("El sonido quedó en silencio: sube el volumen o elige otro sonido.");
      const visual = v.kind === "video" ? { kind: "video", file: v.file, start: S.vStart, dur: mez.dur }
        : v.kind === "anim" ? { kind: "gif", file: v.file, start: 0, dur: Math.min(MAX, v.duration || mez.dur) }
        : { kind: "image", file: v.file };
      const r = await WAAS.convert({
        visual, audio: { file: mez.file, start: 0, dur: mez.dur }, fit: "repetir",
        mode: S.framing === "recortar" ? "recortar" : "ajustar",
        onProgress: (t, f) => prog(t, f == null ? null : 0.1 + 0.85 * f), signal: S.abort.signal,
      });
      App.log("sticker", { webp: r.webp.size, ogg: r.ogg.size, lado: r.info.lado, fps: r.info.fps });
      prog(`Sticker listo (${fmtB(r.webp.size)} + audio ${fmtB(r.ogg.size)}). Abriendo WhatsApp…`, 1);
      if (!Nativo.P) { descargar(r.webp, "sticker.webp"); descargar(r.ogg, "sonido.ogg"); return; }
      await Nativo.P.enviarSticker({ webp: await blobToB64(r.webp), ogg: await blobToB64(r.ogg), info: JSON.stringify(r.info) });
    } catch (e) {
      if (e && e.name === "AbortError") prog("Cancelado", 0);
      else { App.log("enviar-error", String(e && (e.stack || e.message) || e)); $("error").hidden = false; $("error").textContent = "No se pudo crear el sticker: " + (e.message || e); }
    } finally {
      S.busy = false; S.abort = null; setTimeout(() => { $("progreso").hidden = true; }, 1500); refresh();
    }
  });

  // ================================================================ ayuda y arranque
  $("btnAyuda").addEventListener("click", () => $("dlgAyuda").showModal());
  const pie = document.querySelector(".pie");
  const det = document.createElement("details");
  det.innerHTML = '<summary class="muted">Registro técnico</summary><pre id="logBox" class="muted" style="white-space:pre-wrap;max-height:200px;overflow:auto"></pre><button class="mini" id="btnCopiarLog">Copiar registro</button>';
  pie.append(det);
  $("btnCopiarLog").addEventListener("click", () => navigator.clipboard && navigator.clipboard.writeText(LOG.join("\n")));

  renderCats(); renderLista(); syncMix(); refresh();
  Motor.capabilities().then((c) => {
    App.log("capacidades", { ...c, nativo: Nativo.isNative, ua: navigator.userAgent });
    const v = c.video ? "H.264 " + (c.videoHw === "prefer-hardware" ? "(hardware)" : "") : c.mediaRecorder.length ? "grabación en tiempo real" : "⚠️ sin códec de video";
    $("caps").textContent = `Motor: ${v} · audio ${c.audio ? c.audio.toUpperCase() : "por grabación"} · ${Biblioteca.lista.length} sonidos`;
  });
  App.log("inicio", { version: "1.2.1", nativo: Nativo.isNative });
})();
