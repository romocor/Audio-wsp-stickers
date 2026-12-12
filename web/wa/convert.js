// Conversión en el navegador: video, GIF o imagen + audio -> sticker WebP + audio Ogg/Opus (formato de WhatsApp).
// No depende de WhatsApp; usa <video>, ImageDecoder (GIF), canvas (WebP), WebAudio y WebCodecs.
(() => {
  const WAAS = (window.WAAS = window.WAAS || {});
  const log = (lvl, ev, data) => (WAAS.log ? WAAS.log(lvl, ev, data) : console.log(ev, data));

  const SIDE = 512;                    // lado máximo (WhatsApp usa 512; más grande no se ve mejor y pesa 4 veces más)
  // Modo paquete (APK): WAAS.config = { pack: true } -> 512×512 fijo y ≤ 500 KB, lo que exige la API de
  // paquetes de WhatsApp. Sin él se mantiene el límite de envío de WhatsApp Web (1 MB, lado variable).
  const PACK = () => !!(WAAS.config && WAAS.config.pack);
  const MAX_FOR = () => (PACK() ? 495_000 : 1_000_000);
  let MAX_STICKER_BYTES = 1_000_000; // el servidor de WhatsApp rechaza stickers más pesados (HTTP 413)
  let SAFE_BYTES = 900_000;          // margen para la estimación (verde = estimado ≤ 900 KB)
  const MAX_AUDIO_BYTES = 1_000_000;   // límite de WhatsApp Web para el audio del sticker
  const SAMPLE_RATE = 48000;
  const CAPTURE_MEM_BYTES = 110e6;     // memoria máxima para los cuadros capturados (10 s a 30 fps caben a 512 px)
  // Modo paquete: memoria para cuadros comprimidos (~60 KB c/u) → hasta ~3000 cuadros.
  const CAPTURE_MEM_PACK = 180e6;
  const ALL_SIDES = [512, 448, 384, 320, 256, 224, 192, 160, 128, 96, 64];
  let SIDES = ALL_SIDES;
  function applyConfig() {
    MAX_STICKER_BYTES = MAX_FOR();
    SAFE_BYTES = Math.round(MAX_STICKER_BYTES * 0.9);
    SIDES = PACK() ? [512] : ALL_SIDES;
  }
  const FPS_LIST = [30, 25, 24, 20, 15, 12, 10, 8, 6, 5];
  const Q_MIN = 0.15;
  // Calidad WebP por lado: con menos píxeles conviene comprimir menos.
  const Q_BY_SIDE = { 512: 0.75, 448: 0.7, 384: 0.65, 320: 0.6, 256: 0.55, 224: 0.55, 192: 0.5, 160: 0.5, 128: 0.45, 96: 0.45, 64: 0.4 };

  // Preferencia para la opción automática: la fluidez pesa más que la resolución (en pantalla un
  // sticker es pequeño), pero sin bajar de ~160 px salvo que no quede otra.
  // Más de 20 fps casi no suma (solo desempata); bajar de 192 px penaliza.
  const FPS_SCORE = { 30: 101, 25: 100.5, 24: 100.4, 20: 100, 15: 80, 12: 55, 10: 40, 8: 25, 6: 12, 5: 5 };
  function score(side, fps) {
    return (FPS_SCORE[fps] || 0) + (40 * side) / 512 - (side < 192 ? (192 - side) / 3 : 0);
  }

  // fps de captura según la duración: lo que puede llegar a caber en 1 MB.
  function captureFpsFor(dur) {
    return dur <= 10 ? 30 : dur <= 20 ? 25 : dur <= 40 ? 20 : dur <= 80 ? 15 : 12;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const te = new TextEncoder();

  function checkAbort(signal) {
    if (signal && signal.aborted) throw new DOMException("Cancelado por el usuario", "AbortError");
  }

  // ---------------------------------------------------------------- video
  function loadVideo(file) {
    return new Promise((resolve, reject) => {
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      const url = URL.createObjectURL(file);
      const timer = setTimeout(() => reject(new Error("Tiempo agotado cargando el video")), 30000);
      v.onloadeddata = async () => {
        clearTimeout(timer);
        // Algunos videos recortados conservan marcas de tiempo que no empiezan en 0
        // (p. ej. empiezan en 130 s). Chrome se posiciona en el primer cuadro: ese es el desfase.
        v._waasOffset = Number.isFinite(v.currentTime) ? v.currentTime : 0;
        if (v.readyState < 4) {
          await new Promise((r) => { const t = setTimeout(r, 5000); v.addEventListener("canplaythrough", () => { clearTimeout(t); r(); }, { once: true }); });
        }
        // Chrome solo corrige la duración cuando llega al final del archivo: se salta al final
        // mientras la duración siga creciendo, y luego se vuelve al inicio.
        const seekWait = (t) => new Promise((r) => {
          const to = setTimeout(r, 3000);
          v.addEventListener("seeked", () => { clearTimeout(to); r(); }, { once: true });
          v.currentTime = t;
        });
        const initialDuration = v.duration;
        for (let i = 0; i < 8 && Number.isFinite(v.duration); i++) {
          const d = v.duration;
          await seekWait(Math.max(0, d - 0.01));
          await sleep(40);
          if (!(v.duration > d + 0.01)) break;
        }
        await seekWait(v._waasOffset);
        if (v.duration !== initialDuration) log("info", "video:duracion-corregida", { inicial: initialDuration, final: v.duration, desfase: v._waasOffset });
        resolve(v);
      };
      v.onerror = () => {
        clearTimeout(timer);
        const e = v.error;
        reject(new Error("El navegador no pudo leer el video" + (e ? ` (código ${e.code}: ${e.message || "formato no soportado"})` : "")));
      };
      v.src = url;
      v._waasUrl = url;
    });
  }

  function seek(v, t) {
    return new Promise((resolve, reject) => {
      if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return resolve();
      const timer = setTimeout(() => { v.removeEventListener("seeked", done); reject(new Error(`Tiempo agotado buscando el segundo ${t.toFixed(2)}`)); }, 8000);
      function done() { clearTimeout(timer); resolve(); }
      v.addEventListener("seeked", done, { once: true });
      v.currentTime = t;
    });
  }

  // Dimensiones de cualquier fuente dibujable: <video>, VideoFrame (GIF) o ImageBitmap (imagen).
  const srcW = (s) => s.videoWidth || s.displayWidth || s.width;
  const srcH = (s) => s.videoHeight || s.displayHeight || s.height;

  // mode: "recortar" | "ajustar" | { fill, zoom, x, y, text, textPos }
  //   zoom multiplica la escala base; x, y desplazan en fracciones del lado; text va con borde.
  function drawFrame(ctx, v, mode, side) {
    const m = typeof mode === "string" || !mode ? { fill: mode || "ajustar" } : mode;
    const vw = srcW(v), vh = srcH(v);
    ctx.clearRect(0, 0, side, side);
    const s = (m.fill === "recortar" ? Math.max(side / vw, side / vh) : Math.min(side / vw, side / vh)) * (m.zoom || 1);
    const w = vw * s, h = vh * s;
    ctx.drawImage(v, (side - w) / 2 + (m.x || 0) * side, (side - h) / 2 + (m.y || 0) * side, w, h);
    if (m.text) drawText(ctx, m.text, side, m.textPos || "abajo");
  }

  function drawText(ctx, text, side, pos) {
    const fs = Math.round(side * 0.115);
    ctx.save();
    ctx.font = `900 ${fs}px "Arial Black", Impact, system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    const maxW = side * 0.92, words = String(text).trim().split(/\s+/), lines = [];
    let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    const L = lines.slice(0, 3), lh = fs * 1.08;
    const y0 = pos === "arriba" ? side * 0.04 + lh / 2 : side * 0.96 - lh * (L.length - 0.5);
    L.forEach((ln, i) => {
      const y = y0 + i * lh;
      ctx.lineWidth = Math.max(3, fs * 0.2); ctx.strokeStyle = "#000"; ctx.strokeText(ln, side / 2, y);
      ctx.fillStyle = "#fff"; ctx.fillText(ln, side / 2, y);
    });
    ctx.restore();
  }

  async function probeVideo(file) {
    const v = await loadVideo(file);
    try {
      const offset = v._waasOffset || 0;
      return { duration: v.duration - offset, offset, width: v.videoWidth, height: v.videoHeight };
    } finally {
      URL.revokeObjectURL(v._waasUrl);
    }
  }

  function closeImg(b) { if (b && typeof b.close === "function") b.close(); }

  function makeSnapper(side, mode) {
    const canvas = new OffscreenCanvas(side, side);
    const ctx = canvas.getContext("2d");
    const fpCanvas = new OffscreenCanvas(32, 32);
    const fpCtx = fpCanvas.getContext("2d", { willReadFrequently: true });
    return (v) => {
      drawFrame(ctx, v, mode, side);
      fpCtx.clearRect(0, 0, 32, 32);
      fpCtx.drawImage(canvas, 0, 0, 32, 32);
      const fp = fpCtx.getImageData(0, 0, 32, 32).data;
      // En modo paquete los cuadros se guardan comprimidos (WebP casi sin pérdida, ~50 KB en vez de
      // 1 MB de píxeles): así caben 10 s a 30 fps sin agotar la memoria del teléfono.
      const bmpPromise = PACK() ? canvas.convertToBlob({ type: "image/webp", quality: 0.92 }) : createImageBitmap(canvas);
      return { bmpPromise, fp, used: false };
    };
  }

  // Captura reproduciendo el video y tomando cada cuadro mostrado (requestVideoFrameCallback).
  // Es mucho más rápida que saltar cuadro por cuadro en videos largos.
  function captureByPlayback(v, t0, dur, fps, side, mode, onProgress, signal) {
    return new Promise((resolve, reject) => {
      if (typeof v.requestVideoFrameCallback !== "function") return reject(new Error("sin requestVideoFrameCallback"));
      const n = Math.max(1, Math.round(dur * fps));
      const T = Array.from({ length: n }, (_, k) => t0 + (k + 0.5) / fps);
      const tEnd = t0 + dur;
      const slots = new Array(n);
      const snap = makeSnapper(side, mode);
      let next = 0, last = null, pendingFirst = 0, done = false, presented = 0;
      // El elemento se adjunta al documento (casi invisible) para que Chrome componga sus cuadros.
      v.style.cssText = "position:fixed;right:0;bottom:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1";
      document.body.appendChild(v);
      let watchdog = setTimeout(() => finish(new Error("La reproducción no entregó cuadros")), 4000);
      const finish = (err) => {
        if (done) return;
        done = true;
        clearTimeout(watchdog);
        v.pause();
        v.remove();
        if (err) {
          for (const s of new Set(slots.filter(Boolean).concat(last ? [last] : []))) s.bmpPromise.then(closeImg);
          return reject(err);
        }
        while (next < n && last) slots[next++] = last;
        if (last) last.used = true;
        resolve({ slots, presented });
      };
      const cb = (now, meta) => {
        if (done) return;
        if (signal && signal.aborted) return finish(new DOMException("Cancelado por el usuario", "AbortError"));
        clearTimeout(watchdog);
        watchdog = setTimeout(() => finish(new Error("La reproducción se detuvo")), 4000);
        presented++;
        const mt = meta.mediaTime;
        // Los puntos de muestreo anteriores a este cuadro pertenecen al cuadro previo.
        while (next < n && T[next] < mt - 1e-4) {
          if (last) { slots[next++] = last; last.used = true; } else { pendingFirst++; next++; }
        }
        if (last && !last.used) last.bmpPromise.then(closeImg);
        last = snap(v);
        if (pendingFirst) { for (let i = 0; i < pendingFirst; i++) slots[i] = last; last.used = true; pendingFirst = 0; }
        if (onProgress && presented % 10 === 0) onProgress(`Leyendo cuadros ${next}/${n}`, next / n);
        if (next >= n || mt >= tEnd || v.ended) return finish();
        v.requestVideoFrameCallback(cb);
      };
      v.addEventListener("ended", () => finish(), { once: true });
      seek(v, t0).then(() => {
        v.requestVideoFrameCallback(cb);
        // Modo paquete: se reproduce más rápido para no esperar el tramo completo en tiempo real.
        v.playbackRate = PLAY_RATE();
        return v.play();
      }).catch((e) => finish(e));
    });
  }

  // Captura saltando cuadro por cuadro (respaldo, más lenta pero no depende de la reproducción).
  async function captureBySeeking(v, t0, dur, fps, side, mode, onProgress, signal) {
    const n = Math.max(1, Math.round(dur * fps));
    const snap = makeSnapper(side, mode);
    const maxT = Math.max(0, v.duration - 0.001);
    const slots = [];
    for (let i = 0; i < n; i++) {
      checkAbort(signal);
      // Se toma el cuadro en la mitad de cada intervalo: si el salto cae justo en el borde entre
      // dos cuadros, el navegador a veces devuelve el anterior y se pierden cuadros.
      await seek(v, Math.min(t0 + (i + 0.5) / fps, maxT));
      const s = snap(v);
      s.used = true;
      slots.push(s);
      if (onProgress && (i % 5 === 0 || i === n - 1)) onProgress(`Leyendo cuadros ${i + 1}/${n}`, (i + 1) / n);
    }
    return { slots, presented: n };
  }

  // Por defecto se salta cuadro por cuadro: es más lento pero exacto (cada instante recibe su cuadro).
  // La reproducción queda como respaldo si un salto se atasca.

  // ---------------------------------------------------------------- captura rápida (WebCodecs)
  // Lee el MP4 directamente (lector propio de cajas «moov/trak/stbl») y decodifica solo el tramo con
  // VideoDecoder, más rápido que reproducir en tiempo real. Si algo no se puede (otro contenedor,
  // códec no admitido, MP4 fragmentado), lanza un error y se usa la reproducción como respaldo.
  async function leerCajas(file, inicio, fin) {
    const out = [];
    let pos = inicio;
    while (pos + 8 <= fin) {
      const h = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
      let size = h.getUint32(0); const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
      let hdr = 8;
      if (size === 1) { size = Number(h.getBigUint64(8)); hdr = 16; } else if (size === 0) size = fin - pos;
      if (size < hdr) break;
      out.push({ type, start: pos, hdr, size });
      pos += size;
    }
    return out;
  }
  function hijos(dv, inicio, fin) {
    const out = [];
    let pos = inicio;
    while (pos + 8 <= fin) {
      let size = dv.getUint32(pos); const type = String.fromCharCode(dv.getUint8(pos + 4), dv.getUint8(pos + 5), dv.getUint8(pos + 6), dv.getUint8(pos + 7));
      let hdr = 8;
      if (size === 1) { size = Number(dv.getBigUint64(pos + 8)); hdr = 16; } else if (size === 0) size = fin - pos;
      if (size < hdr || pos + size > fin) break;
      out.push({ type, s: pos + hdr, e: pos + size });
      pos += size;
    }
    return out;
  }
  const caja = (dv, b, ...ruta) => { let cur = b; for (const t of ruta) { cur = hijos(dv, cur.s, cur.e).find((x) => x.type === t); if (!cur) return null; } return cur; };
  const hex2 = (n) => n.toString(16).padStart(2, "0");

  function codecHevc(dv, o) {
    // hvcC: perfil, banderas de compatibilidad, nivel y restricciones → "hvc1.1.6.L93.B0"
    const b1 = dv.getUint8(o + 1);
    const space = ["", "A", "B", "C"][b1 >> 6], tier = (b1 >> 5) & 1, prof = b1 & 31;
    let compat = dv.getUint32(o + 2), rev = 0;
    for (let i = 0; i < 32; i++) { rev = (rev << 1) | (compat & 1); compat >>>= 1; }
    const level = dv.getUint8(o + 12);
    const cons = []; for (let i = 0; i < 6; i++) cons.push(dv.getUint8(o + 6 + i));
    while (cons.length && cons[cons.length - 1] === 0) cons.pop();
    return `hvc1.${space}${prof}.${(rev >>> 0).toString(16)}.${tier ? "H" : "L"}${level}${cons.map((c) => "." + c.toString(16).toUpperCase()).join("")}`;
  }

  async function leerMp4(file) {
    const top = await leerCajas(file, 0, file.size);
    if (top.some((b) => b.type === "moof")) throw new Error("MP4 fragmentado");
    const mv = top.find((b) => b.type === "moov");
    if (!mv || mv.size > 64e6) throw new Error("sin moov");
    const buf = await file.slice(mv.start, mv.start + mv.size).arrayBuffer();
    const dv = new DataView(buf);
    const moov = { s: mv.hdr, e: mv.size };
    const mvhd = caja(dv, moov, "mvhd");
    const movieTs = mvhd ? dv.getUint32(mvhd.s + (dv.getUint8(mvhd.s) === 1 ? 20 : 12)) : 1000;
    for (const trak of hijos(dv, moov.s, moov.e).filter((x) => x.type === "trak")) {
      const hdlr = caja(dv, trak, "mdia", "hdlr");
      if (!hdlr || String.fromCharCode(...new Uint8Array(buf, hdlr.s + 8, 4)) !== "vide") continue;
      const mdhd = caja(dv, trak, "mdia", "mdhd");
      const ts = dv.getUint32(mdhd.s + (dv.getUint8(mdhd.s) === 1 ? 20 : 12));
      // Rotación (matriz de tkhd): los celulares guardan el video acostado y lo marcan como girado.
      const tkhd = caja(dv, trak, "tkhd");
      const mo = tkhd.s + (dv.getUint8(tkhd.s) === 1 ? 52 : 40);
      const a = dv.getInt32(mo) / 65536, b = dv.getInt32(mo + 4) / 65536;
      const rot = ((Math.round((Math.atan2(b, a) * 180) / Math.PI) % 360) + 360) % 360;
      // Lista de edición: desplazamiento del primer cuadro.
      let shift = 0;
      const elst = caja(dv, trak, "edts", "elst");
      if (elst) {
        const v1 = dv.getUint8(elst.s) === 1, n = dv.getUint32(elst.s + 4);
        let o = elst.s + 8, vacio = 0;
        for (let i = 0; i < n; i++) {
          const dur = v1 ? Number(dv.getBigUint64(o)) : dv.getUint32(o);
          const mt = v1 ? Number(dv.getBigInt64(o + 8)) : dv.getInt32(o + 4);
          o += v1 ? 20 : 12;
          if (mt === -1) { vacio += dur / movieTs; continue; }
          shift = mt / ts - vacio; break;
        }
      }
      const stbl = caja(dv, trak, "mdia", "minf", "stbl");
      const stsd = caja(dv, stbl, "stsd");
      const ent = hijos(dv, stsd.s + 8, stsd.e)[0];
      let codec, desc;
      const sub = hijos(dv, ent.s + 78, ent.e);
      if (/^avc[13]$/.test(ent.type)) {
        const c = sub.find((x) => x.type === "avcC"); if (!c) throw new Error("sin avcC");
        codec = "avc1." + hex2(dv.getUint8(c.s + 1)) + hex2(dv.getUint8(c.s + 2)) + hex2(dv.getUint8(c.s + 3));
        desc = new Uint8Array(buf.slice(c.s, c.e));
      } else if (/^(hvc1|hev1)$/.test(ent.type)) {
        const c = sub.find((x) => x.type === "hvcC"); if (!c) throw new Error("sin hvcC");
        codec = codecHevc(dv, c.s); desc = new Uint8Array(buf.slice(c.s, c.e));
      } else throw new Error("códec " + ent.type);
      const width = dv.getUint16(ent.s + 24), height = dv.getUint16(ent.s + 26);
      // Tabla de muestras.
      const t = (n) => caja(dv, stbl, n);
      const stsz = t("stsz"), stsc = t("stsc"), stco = t("stco") || t("co64"), stts = t("stts"), stss = t("stss"), ctts = t("ctts");
      const N = dv.getUint32(stsz.s + 8), fijo = dv.getUint32(stsz.s + 4);
      const size = new Uint32Array(N);
      for (let i = 0; i < N; i++) size[i] = fijo || dv.getUint32(stsz.s + 12 + 4 * i);
      const co64 = !t("stco"), nCh = dv.getUint32(stco.s + 4);
      const chunkOff = (i) => (co64 ? Number(dv.getBigUint64(stco.s + 8 + 8 * i)) : dv.getUint32(stco.s + 8 + 4 * i));
      const off = new Float64Array(N);
      const nSc = dv.getUint32(stsc.s + 4);
      let si = 0;
      for (let e = 0; e < nSc; e++) {
        const first = dv.getUint32(stsc.s + 8 + 12 * e) - 1, per = dv.getUint32(stsc.s + 12 + 12 * e);
        const next = e + 1 < nSc ? dv.getUint32(stsc.s + 8 + 12 * (e + 1)) - 1 : nCh;
        for (let ch = first; ch < next && si < N; ch++) { let o = chunkOff(ch); for (let k = 0; k < per && si < N; k++) { off[si] = o; o += size[si]; si++; } }
      }
      const dts = new Float64Array(N);
      { let i = 0, d = 0; const n = dv.getUint32(stts.s + 4); for (let e = 0; e < n; e++) { const c = dv.getUint32(stts.s + 8 + 8 * e), dl = dv.getUint32(stts.s + 12 + 8 * e); for (let k = 0; k < c && i < N; k++) { dts[i++] = d; d += dl; } } }
      const pts = new Float64Array(N);
      for (let i = 0; i < N; i++) pts[i] = dts[i];
      if (ctts) { const v1 = dv.getUint8(ctts.s) === 1; let i = 0; const n = dv.getUint32(ctts.s + 4); for (let e = 0; e < n; e++) { const c = dv.getUint32(ctts.s + 8 + 8 * e), o = v1 ? dv.getInt32(ctts.s + 12 + 8 * e) : dv.getUint32(ctts.s + 12 + 8 * e); for (let k = 0; k < c && i < N; k++) pts[i++] += o; } }
      const key = new Uint8Array(N);
      if (stss) { const n = dv.getUint32(stss.s + 4); for (let e = 0; e < n; e++) key[dv.getUint32(stss.s + 8 + 4 * e) - 1] = 1; } else key.fill(1);
      const ptsS = Array.from(pts, (x) => x / ts - shift);
      return { codec, desc, width, height, rot, N, size, off, ptsS, key };
    }
    throw new Error("sin pista de video");
  }

  async function captureByDecoding(file, start, dur, fps, side, mode, onProgress, signal) {
    if (typeof VideoDecoder !== "function" || typeof EncodedVideoChunk !== "function") throw new Error("sin WebCodecs");
    const m = await leerMp4(file);
    const config = { codec: m.codec, description: m.desc, codedWidth: m.width, codedHeight: m.height, optimizeForLatency: false };
    const sup = await VideoDecoder.isConfigSupported(config);
    if (!sup.supported) throw new Error("códec no admitido: " + m.codec);
    const t0 = Math.min(...m.ptsS) + start; // mismo criterio que <video>: el tiempo cuenta desde el primer cuadro
    const n = Math.max(1, Math.round(dur * fps));
    const T = Array.from({ length: n }, (_, k) => t0 + (k + 0.5) / fps);
    const tEnd = t0 + dur;
    // Desde el cuadro clave anterior al inicio hasta un poco después del final (por los cuadros B).
    let first = 0;
    for (let i = 0; i < m.N; i++) if (m.key[i] && m.ptsS[i] <= t0 + 1e-3) first = i;
    let last = m.N - 1;
    for (let i = first; i < m.N; i++) if (m.ptsS[i] > tEnd + 0.5) { last = i; break; }
    const lo = m.off[first], hi = Math.max(...Array.from({ length: last - first + 1 }, (_, k) => m.off[first + k] + m.size[first + k]));
    if (hi - lo > 300e6) throw new Error("tramo demasiado grande");
    const datos = new Uint8Array(await file.slice(lo, hi).arrayBuffer());

    // Rotación: se endereza en un lienzo intermedio antes de pasar al recortador.
    const snap = makeSnapper(side, mode);
    const giro = m.rot === 90 || m.rot === 270;
    const rc = m.rot ? new OffscreenCanvas(giro ? m.height : m.width, giro ? m.width : m.height) : null;
    const rctx = rc && rc.getContext("2d");
    const tomar = (fr) => {
      if (!rc) return snap(fr);
      if (rc.width !== (giro ? fr.displayHeight : fr.displayWidth)) { rc.width = giro ? fr.displayHeight : fr.displayWidth; rc.height = giro ? fr.displayWidth : fr.displayHeight; }
      rctx.save(); rctx.translate(rc.width / 2, rc.height / 2); rctx.rotate((m.rot * Math.PI) / 180);
      rctx.drawImage(fr, -fr.displayWidth / 2, -fr.displayHeight / 2); rctx.restore();
      return snap(rc);
    };

    const slots = new Array(n);
    let next = 0, prev = null, prevSlot = null, presented = 0, error = null;
    const asignar = (hasta) => {
      // Los instantes anteriores a «hasta» corresponden al cuadro previo.
      while (next < n && T[next] < hasta - 1e-4) {
        if (!prevSlot) prevSlot = tomar(prev);
        slots[next++] = prevSlot; prevSlot.used = true;
      }
    };
    const dec = new VideoDecoder({
      output: (fr) => {
        presented++;
        const p = fr.timestamp / 1e6;
        if (prev) { if (next < n && T[next] < p - 1e-4) asignar(p); prev.close(); }
        prev = fr; prevSlot = null;
        if (onProgress && presented % 10 === 0) onProgress(`Leyendo cuadros ${next}/${n}`, next / n);
      },
      error: (e) => { error = e; },
    });
    dec.configure(config);
    try {
      for (let i = first; i <= last; i++) {
        checkAbort(signal);
        if (error) throw error;
        const o = m.off[i] - lo;
        dec.decode(new EncodedVideoChunk({ type: m.key[i] ? "key" : "delta", timestamp: Math.round(m.ptsS[i] * 1e6), data: datos.subarray(o, o + m.size[i]) }));
        while (dec.decodeQueueSize > 24) await sleep(4);
      }
      await dec.flush();
      if (error) throw error;
      if (prev) { asignar(Infinity); prev.close(); prev = null; }
      if (next < n || !slots[0]) throw new Error("faltan cuadros");
      return { slots, presented };
    } catch (e) {
      try { if (prev) prev.close(); } catch (_) {}
      for (const s of new Set(slots.filter(Boolean))) s.bmpPromise.then(closeImg);
      throw e;
    } finally {
      try { dec.close(); } catch (_) {}
    }
  }

  // Saltar cuadro por cuadro obliga a decodificar desde el último cuadro clave en cada salto: con
  // videos de celular (un cuadro clave cada 1-2 s) un tramo de 8 s a 30 fps tardaba ~40 s. En modo
  // paquete se reproduce (≈ 8 s para 8 s de video) y los saltos quedan de respaldo.
  // A 1x llegan todos los cuadros; a otras velocidades la pantalla descarta algunos (se nota a saltos).
  const PLAY_RATE = () => (WAAS.config && +WAAS.config.velocidad) || 1;
  async function captureFrames(file, start, dur, fps, side, mode, onProgress, signal, method = PACK() ? "reproduccion" : "saltos") {
    const t0 = performance.now();
    if (PACK() && !(WAAS.config && WAAS.config.sinDecodificador)) {
      try {
        const res = await captureByDecoding(file, start, dur, fps, side, mode, onProgress, signal);
        const frames = [], cache = new Map();
        for (const s of res.slots) { if (!cache.has(s)) cache.set(s, { bmp: await s.bmpPromise, fp: s.fp }); frames.push(cache.get(s)); }
        log("info", "video:cuadros", { metodo: "decodificador", cuadros: frames.length, distintos: cache.size, decodificados: res.presented, fpsCaptura: fps, ms: Math.round(performance.now() - t0) });
        return frames;
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        log("info", "video:decodificador-no", { motivo: String((e && e.message) || e) });
      }
    }
    let v = await loadVideo(file);
    try {
      if (!v.videoWidth || !v.videoHeight) throw new Error("El video no tiene imagen (¿es solo audio?)");
      const offset = v._waasOffset || 0;
      const methods = method === "reproduccion" ? ["reproduccion", "saltos"] : ["saltos", "reproduccion"];
      let res, metodo;
      for (let i = 0; i < methods.length; i++) {
        metodo = methods[i];
        try {
          res = metodo === "saltos"
            ? await captureBySeeking(v, offset + start, dur, fps, side, mode, onProgress, signal)
            : await captureByPlayback(v, offset + start, dur, fps, side, mode, onProgress, signal);
          break;
        } catch (e) {
          if ((e && e.name === "AbortError") || i === methods.length - 1) throw e;
          log("info", "video:captura-respaldo", { fallo: metodo, motivo: String(e && e.message || e) });
          URL.revokeObjectURL(v._waasUrl);
          v = await loadVideo(file);
        }
      }
      // Resolver los bitmaps y deduplicar referencias.
      const frames = [];
      const cache = new Map();
      for (const s of res.slots) {
        if (!cache.has(s)) cache.set(s, { bmp: await s.bmpPromise, fp: s.fp });
        frames.push(cache.get(s));
      }
      let unique = 0;
      for (let i = 0; i < frames.length; i++) if (i === 0 || !sameBytes(frames[i].fp, frames[i - 1].fp)) unique++;
      log("info", "video:cuadros", { metodo, cuadros: frames.length, distintos: unique, mostrados: res.presented, fpsCaptura: fps, ladoCaptura: side, ms: Math.round(performance.now() - t0), ancho: v.videoWidth, alto: v.videoHeight, duracionVideo: v.duration, desfase: offset });
      if (offset > 0) log("info", "video:desfase", `El video empieza en ${offset.toFixed(3)} s; se compensó`);
      return frames;
    } finally {
      URL.revokeObjectURL(v._waasUrl);
      v.removeAttribute("src");
      v.load();
    }
  }

  // ---------------------------------------------------------------- GIF e imágenes
  // GIF, WebP animado y APNG se decodifican con ImageDecoder (WebCodecs): <video> no los abre.
  const animCache = new WeakMap(); // File -> { durs (ms por cuadro), width, height }

  function isAnimationFile(file) {
    return /^image\/(gif|webp|png|apng)$/i.test(file.type || "") || /\.(gif|webp|png|apng)$/i.test(file.name || "");
  }

  function imageType(file) {
    if (file.type && file.type.startsWith("image/")) return file.type;
    const ext = (file.name || "").split(".").pop().toLowerCase();
    return { gif: "image/gif", webp: "image/webp", png: "image/png", apng: "image/apng", jpg: "image/jpeg", jpeg: "image/jpeg" }[ext] || "image/gif";
  }

  async function openDecoder(file) {
    if (typeof ImageDecoder === "undefined") throw new Error("Este navegador no puede leer GIF animados (falta ImageDecoder). Usa Chrome o Edge actualizados.");
    const type = imageType(file);
    if (!(await ImageDecoder.isTypeSupported(type))) throw new Error("El navegador no puede leer imágenes " + type);
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type });
    await dec.completed;
    await dec.tracks.ready;
    return dec;
  }

  // Duración de cada cuadro. Los navegadores muestran a 100 ms los cuadros de GIF que dicen durar
  // 10 ms o menos (muchos GIF viejos dicen 0); aquí se hace lo mismo para que se vea igual.
  async function probeAnimation(file) {
    if (animCache.has(file)) return animCache.get(file);
    const dec = await openDecoder(file);
    try {
      const track = dec.tracks.selectedTrack;
      const n = track ? track.frameCount : 1;
      const durs = [];
      let width = 0, height = 0;
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        if (!i) { width = image.displayWidth; height = image.displayHeight; }
        const ms = image.duration != null ? image.duration / 1000 : 0;
        durs.push(ms > 10 ? ms : 100);
        image.close();
      }
      const info = { frames: n, durs, duration: n > 1 ? durs.reduce((a, b) => a + b, 0) / 1000 : 0, width, height, animated: n > 1 };
      animCache.set(file, info);
      return info;
    } finally {
      dec.close();
    }
  }

  // Captura un GIF a fps fijo durante dur segundos (si dur supera al GIF, este se repite).
  async function captureAnimation(file, dur, fps, side, mode, onProgress, signal) {
    const t0 = performance.now();
    const info = await probeAnimation(file);
    const ends = [];
    let acc = 0;
    for (const d of info.durs) { acc += d; ends.push(acc); }
    const total = acc || 1;
    const n = Math.max(1, Math.round(dur * fps));
    const want = [];
    for (let i = 0; i < n; i++) {
      const t = (((i + 0.5) * 1000) / fps) % total;
      let k = 0;
      while (k < ends.length - 1 && ends[k] <= t) k++;
      want.push(k);
    }
    const needed = [...new Set(want)].sort((a, b) => a - b);
    const snap = makeSnapper(side, mode);
    const byIndex = new Map();
    const dec = await openDecoder(file);
    try {
      for (let j = 0; j < needed.length; j++) {
        checkAbort(signal);
        const { image } = await dec.decode({ frameIndex: needed[j] });
        const s = snap(image);
        image.close();
        byIndex.set(needed[j], { bmp: await s.bmpPromise, fp: s.fp });
        if (onProgress && (j % 5 === 0 || j === needed.length - 1)) onProgress(`Leyendo cuadros del GIF ${j + 1}/${needed.length}`, (j + 1) / needed.length);
      }
    } finally {
      dec.close();
    }
    const frames = want.map((k) => byIndex.get(k));
    log("info", "gif:cuadros", { cuadrosGif: info.frames, usados: needed.length, cuadros: frames.length, fpsCaptura: fps, ladoCaptura: side, duracionGif: info.duration, ms: Math.round(performance.now() - t0) });
    return frames;
  }

  // Imagen fija (JPG, PNG, WebP…). En un GIF se toma el primer cuadro.
  async function probeImage(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error("El navegador no pudo leer la imagen (" + (e && e.message ? e.message : e) + ")"); }
    const out = { width: bmp.width, height: bmp.height, animated: false };
    bmp.close();
    if (isAnimationFile(file) && typeof ImageDecoder !== "undefined") {
      try { out.animated = (await probeAnimation(file)).animated; } catch (e) { /* se usa como imagen fija */ }
    }
    return out;
  }

  async function captureImage(file, side, mode) {
    const bmp = await createImageBitmap(file);
    try {
      const s = makeSnapper(side, mode)(bmp);
      return { bmp: await s.bmpPromise, fp: s.fp };
    } finally {
      bmp.close();
    }
  }

  // Línea de tiempo del sticker: los cuadros capturados (que cubren capDur) se reparten en dur
  // segundos. Si dur es mayor, la animación se repite ("repetir") o se queda en su último cuadro.
  function fitTimeline(captured, capDur, dur, fps, fit) {
    const n = Math.max(1, Math.round(dur * fps));
    if (n === captured.length) return captured;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / fps;
      const tv = fit === "repetir" ? t % capDur : Math.min(t, capDur);
      out[i] = captured[Math.max(0, Math.min(captured.length - 1, Math.floor(tv * fps)))];
    }
    return out;
  }

  // ---------------------------------------------------------------- WebP
  function readChunks(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    if (tag(0) !== "RIFF" || tag(8) !== "WEBP") throw new Error("El canvas no devolvió un WebP válido");
    const chunks = [];
    let i = 12;
    while (i + 8 <= bytes.length) {
      const fourcc = tag(i);
      const size = dv.getUint32(i + 4, true);
      chunks.push({ fourcc, data: bytes.subarray(i + 8, i + 8 + size) });
      i += 8 + size + (size & 1);
    }
    return chunks;
  }

  function chunk(fourcc, data) {
    const pad = data.length & 1;
    const out = new Uint8Array(8 + data.length + pad);
    out.set(te.encode(fourcc), 0);
    new DataView(out.buffer).setUint32(4, data.length, true);
    out.set(data, 8);
    return out;
  }

  function concat(parts) {
    const len = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(len);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  function u24(arr, off, v) { arr[off] = v & 255; arr[off + 1] = (v >> 8) & 255; arr[off + 2] = (v >> 16) & 255; }

  // Codifica un cuadro como WebP estático y devuelve los sub-chunks de imagen (ALPH + VP8 / VP8L).
  async function encodeStaticFrame(bitmap, quality, canvas, ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bitmap instanceof Blob) {
      const b = await createImageBitmap(bitmap);
      ctx.drawImage(b, 0, 0, canvas.width, canvas.height);
      b.close();
    } else ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvasPayload(canvas, quality);
  }

  async function canvasPayload(canvas, quality) {
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    if (blob.type !== "image/webp") throw new Error("Este navegador no puede generar WebP (devolvió " + blob.type + "). Usa Chrome o Edge.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const parts = readChunks(bytes).filter((c) => c.fourcc === "ALPH" || c.fourcc === "VP8 " || c.fourcc === "VP8L");
    if (!parts.some((c) => c.fourcc === "VP8 " || c.fourcc === "VP8L")) throw new Error("WebP sin datos de imagen");
    const payload = concat(parts.map((c) => chunk(c.fourcc, c.data)));
    const hasAlpha = parts.some((c) => c.fourcc === "ALPH" || c.fourcc === "VP8L");
    return { payload, hasAlpha };
  }

  function buildAnimatedWebp(frames, exif, side = SIDE) {
    // frames: [{payload, hasAlpha, durationMs}]
    // Un paquete animado de WhatsApp debe tener stickers animados de verdad (≥ 2 cuadros).
    if (PACK() && frames.length === 1) {
      const d = frames[0].durationMs;
      frames = [{ ...frames[0], durationMs: Math.max(8, Math.floor(d / 2)) }, { ...frames[0], durationMs: Math.max(8, d - Math.floor(d / 2)) }];
    }
    const anyAlpha = frames.some((f) => f.hasAlpha);
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x02 | (anyAlpha ? 0x10 : 0) | (exif ? 0x08 : 0); // animación, alfa, EXIF
    u24(vp8x, 4, side - 1);
    u24(vp8x, 7, side - 1);
    const anim = new Uint8Array(6); // color de fondo 0 (transparente), bucle infinito
    const parts = [chunk("VP8X", vp8x), chunk("ANIM", anim)];
    for (const f of frames) {
      const hdr = new Uint8Array(16);
      // Cuadro parcial (solo la zona que cambió) o completo.
      const fx = f.x || 0, fy = f.y || 0, fw = f.w || side, fh = f.h || side;
      u24(hdr, 0, fx >> 1); u24(hdr, 3, fy >> 1);
      u24(hdr, 6, fw - 1); u24(hdr, 9, fh - 1);
      u24(hdr, 12, Math.max(1, Math.min(0xffffff, f.durationMs)));
      hdr[15] = 0x02; // sin mezcla (el rectángulo reemplaza esos píxeles), sin descarte: lo demás queda
      parts.push(chunk("ANMF", concat([hdr, f.payload])));
    }
    if (exif) parts.push(chunk("EXIF", exif));
    const body = concat(parts);
    const riff = new Uint8Array(12);
    riff.set(te.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
    riff.set(te.encode("WEBP"), 8);
    return concat([riff, body]);
  }

  // WebP fijo (un solo cuadro, sin animación) con los metadatos de WhatsApp.
  function buildStillWebp(frame, exif, side = SIDE) {
    const vp8x = new Uint8Array(10);
    vp8x[0] = (frame.hasAlpha ? 0x10 : 0) | (exif ? 0x08 : 0);
    u24(vp8x, 4, side - 1);
    u24(vp8x, 7, side - 1);
    const body = concat([chunk("VP8X", vp8x), frame.payload].concat(exif ? [chunk("EXIF", exif)] : []));
    const riff = new Uint8Array(12);
    riff.set(te.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, 4 + body.length, true);
    riff.set(te.encode("WEBP"), 8);
    return concat([riff, body]);
  }

  function exifWhatsApp(meta) {
    // Bloque TIFF big-endian con un único tag 0x5741 ("WA") que contiene el JSON (igual que WhatsApp).
    const js = te.encode(JSON.stringify(meta));
    const out = new Uint8Array(26 + js.length);
    const dv = new DataView(out.buffer);
    out.set([0x4d, 0x4d, 0x00, 0x2a], 0);
    dv.setUint32(4, 8);
    dv.setUint16(8, 1);
    dv.setUint16(10, 0x5741);
    dv.setUint16(12, 7);
    dv.setUint32(14, js.length);
    dv.setUint32(18, 26);
    dv.setUint32(22, 0);
    out.set(js, 26);
    return out;
  }

  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }


  // ------------------------------------------------- cuadros parciales (solo lo que cambia)
  // Un sticker animado WebP puede guardar en cada cuadro solo el rectángulo que cambió respecto
  // al anterior; el resto de la imagen se mantiene. En videos con fondo quieto esto reduce mucho
  // el peso y permite usar todos los fps del video dentro del límite de WhatsApp (500 KB).
  const DIFF_TH = 10;      // diferencia mínima por canal (0-255) para considerar que un píxel cambió
  const FULL_FRAC = 0.85;  // si cambia más que esto, se guarda el cuadro completo

  async function framePixels(f, canvas, ctx, side) {
    ctx.clearRect(0, 0, side, side);
    if (f.bmp instanceof Blob) { const b = await createImageBitmap(f.bmp); ctx.drawImage(b, 0, 0, side, side); b.close(); }
    else ctx.drawImage(f.bmp, 0, 0, side, side);
    return ctx.getImageData(0, 0, side, side).data;
  }

  // Rectángulo (alineado a pares, como exige WebP) donde cur difiere de ref; null si no cambia nada.
  function diffRect(cur, ref, side) {
    let x0 = side, y0 = side, x1 = -1, y1 = -1;
    for (let y = 0; y < side; y++) {
      let row = y * side * 4;
      for (let x = 0; x < side; x++, row += 4) {
        if (Math.abs(cur[row] - ref[row]) > DIFF_TH || Math.abs(cur[row + 1] - ref[row + 1]) > DIFF_TH ||
            Math.abs(cur[row + 2] - ref[row + 2]) > DIFF_TH || Math.abs(cur[row + 3] - ref[row + 3]) > DIFF_TH) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 2) & ~1; y0 = Math.max(0, y0 - 2) & ~1;
    x1 = Math.min(side - 1, x1 + 2); y1 = Math.min(side - 1, y1 + 2);
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w * h >= FULL_FRAC * side * side) return { x: 0, y: 0, w: side, h: side };
    return { x: x0, y: y0, w, h };
  }

  function copyRect(dst, src, r, side) {
    for (let y = r.y; y < r.y + r.h; y++) {
      const a = (y * side + r.x) * 4;
      dst.set(src.subarray(a, a + r.w * 4), a);
    }
  }

  async function encodeRect(srcCanvas, r, q) {
    const c = new OffscreenCanvas(r.w, r.h);
    const cx = c.getContext("2d");
    cx.drawImage(srcCanvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    return canvasPayload(c, q);
  }

  // Codifica con cuadros parciales. Hasta ENC_PARALELO cuadros se comprimen a la vez (el navegador
  // usa otros núcleos) y, si a mitad de camino se ve que no va a caber, se corta para no perder tiempo.
  const ENC_PARALELO = 4;
  async function encodeDeltaFrames(frames, p, q, side, rects, { onProgress, signal, fps, limite = Infinity }) {
    const full = new OffscreenCanvas(side, side);
    const fctx = full.getContext("2d", { willReadFrequently: true });
    const out = [], pend = [];
    let ref = null, prevF = null, bytes = 0, hechos = 0, b0 = 0;
    const cerrar = async () => {
      const it = pend.shift();
      const enc = await it.promesa;
      it.fila.payload = enc.payload; it.fila.hasAlpha = enc.hasAlpha;
      bytes += enc.payload.length + 24;
      if (it.k === 0) b0 = enc.payload.length + 24; // el primer cuadro es completo: no se proyecta
      hechos = it.k + 1;
    };
    for (let k = 0; k < p.length; k++) {
      checkAbort(signal);
      const f = frames[p[k].idx];
      const prev = out[out.length - 1];
      if (prev && prevF && (f === prevF || sameBytes(f.fp, prevF.fp))) { prev.durationMs += p[k].durationMs; continue; }
      prevF = f;
      let r;
      if (rects.has(k)) {
        // Ya se conoce la zona que cambia: basta dibujar el cuadro, sin leer píxeles ni comparar.
        r = rects.get(k);
        if (r) await drawFrameTo(f, full, fctx, side);
      } else {
        const cur = await framePixels(f, full, fctx, side);
        if (!ref) { r = { x: 0, y: 0, w: side, h: side }; ref = new Uint8ClampedArray(cur); }
        else { r = diffRect(cur, ref, side); if (r) copyRect(ref, cur, r, side); }
        rects.set(k, r);
      }
      if (!r) { prev.durationMs += p[k].durationMs; continue; }
      const c = new OffscreenCanvas(r.w, r.h);
      c.getContext("2d").drawImage(full, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      const fila = { payload: null, hasAlpha: false, durationMs: p[k].durationMs, ...r };
      out.push(fila);
      pend.push({ k, fila, promesa: canvasPayload(c, q) });
      if (pend.length >= ENC_PARALELO) await cerrar();
      // Corte temprano: ya pasó el límite, o la proyección (después del 20 %) lo supera con holgura.
      const frac = hechos / p.length;
      const proy = hechos > 1 ? b0 + ((bytes - b0) * (p.length - 1)) / (hechos - 1) : bytes;
      if (bytes > limite || (frac >= 0.2 && proy > limite * 1.1)) {
        await Promise.allSettled(pend.map((x) => x.promesa));
        rects.clear(); // incompletas: la próxima pasada las recalcula desde el primer cuadro
        return { out, cortado: true, bytes, proy, frac: Math.max(frac, 1e-3) };
      }
      if (onProgress && k % 10 === 0) onProgress(`Codificando (${side} px, ${fps} fps, calidad ${Math.round(q * 100)}) ${k + 1}/${p.length}`, (k + 1) / p.length);
    }
    while (pend.length) await cerrar();
    return { out, cortado: false, bytes, frac: 1 };
  }

  async function drawFrameTo(f, canvas, ctx, side) {
    ctx.clearRect(0, 0, side, side);
    if (f.bmp instanceof Blob) { const b = await createImageBitmap(f.bmp); ctx.drawImage(b, 0, 0, side, side); b.close(); }
    else ctx.drawImage(f.bmp, 0, 0, side, side);
  }

  // Modo paquete: busca la combinación (fps, calidad) más fluida que quepa en 500 KB. Nunca falla:
  // si no cabe, corrige la estimación con lo que realmente pesó y prueba la siguiente opción
  // (menos calidad y, si hace falta, menos fps) hasta llegar a 5 fps con la calidad mínima.
  async function encodePack(an, side, fps0, q0, exifMeta, { onProgress, signal, syncMs = 0 }) {
    const { frames, dur, captureFps } = an;
    const fpsList = FPS_LIST.filter((f) => f <= captureFps);
    const eff = (f) => (an.effective && an.effective[f]) || (an.distinct && an.distinct[f]) || dur * f;
    const qs = [0.75, 0.65, 0.55, 0.45, 0.35, 0.3, 0.25, 0.2, Q_MIN].filter((q) => q <= (Q_BY_SIDE[side] || 0.75));
    const puntaje = (f, q) => (FPS_SCORE[f] || 0) + 20 * q - (q < 0.3 ? (0.3 - q) * 250 : 0);
    const rectsPorFps = new Map();
    const intentos = [];
    let fps = fps0, q = qs.find((x) => x <= (q0 != null ? q0 + 0.05 : qs[0])) || qs[0];
    let k = 1; // corrección: peso real / peso estimado
    const estimado = (f, qq) => (sampleAvg(an, side, qq) * eff(f) + 32 * (an.distinct ? an.distinct[f] || eff(f) : eff(f)) + 400) * k;
    const probados = new Set();
    for (let i = 0; i < 12; i++) {
      probados.add(fps + "@" + q);
      if (!rectsPorFps.has(fps)) rectsPorFps.set(fps, new Map());
      const p = plan(frames.length, dur, fps, captureFps);
      const ultimo = fps === fpsList[fpsList.length - 1] && q === Q_MIN;
      const r = await encodeDeltaFrames(frames, p, q, side, rectsPorFps.get(fps), { onProgress, signal, fps, limite: ultimo ? Infinity : MAX_STICKER_BYTES });
      if (!r.cortado) {
        if (syncMs > 0) r.out[0] = { ...r.out[0], durationMs: r.out[0].durationMs + syncMs };
        const bytes = buildAnimatedWebp(r.out, exifWhatsApp(exifMeta), side);
        intentos.push({ fps, q, kb: Math.round(bytes.length / 1000) });
        if (bytes.length <= MAX_STICKER_BYTES || ultimo) {
          if (bytes.length > MAX_STICKER_BYTES) { log("info", "pack:intentos", { intentos }); throw new Error(`Este tramo no cabe en ${Math.round(MAX_STICKER_BYTES / 1000)} KB ni a 5 fps (${Math.round(bytes.length / 1000)} KB). Elige un tramo más corto.`); }
          let res = { bytes, side, fps, q, frames: r.out.length };
          // Si sobró mucho espacio, un intento más con mejor calidad (mismos fps; las zonas ya se conocen).
          const qMas = qs.filter((x) => x > q && !probados.has(fps + "@" + x)).reverse()
            .find((x) => (bytes.length * sampleAvg(an, side, x)) / sampleAvg(an, side, q) < MAX_STICKER_BYTES * 0.95);
          if (bytes.length < MAX_STICKER_BYTES * 0.82 && qMas) {
            const r2 = await encodeDeltaFrames(frames, p, qMas, side, rectsPorFps.get(fps), { onProgress, signal, fps, limite: MAX_STICKER_BYTES });
            if (!r2.cortado) {
              if (syncMs > 0) r2.out[0] = { ...r2.out[0], durationMs: r2.out[0].durationMs + syncMs };
              const b2 = buildAnimatedWebp(r2.out, exifWhatsApp(exifMeta), side);
              intentos.push({ fps, q: qMas, kb: Math.round(b2.length / 1000), mejora: true });
              if (b2.length <= MAX_STICKER_BYTES) res = { bytes: b2, side, fps, q: qMas, frames: r2.out.length };
            } else intentos.push({ fps, q: qMas, mejora: "no cupo" });
          }
          log("info", "pack:intentos", { intentos });
          return res;
        }
        k *= bytes.length / estimado(fps, q);
      } else {
        const proy = r.proy;
        intentos.push({ fps, q, cortado: Math.round(r.frac * 100) + "%", proyKB: Math.round(proy / 1000) });
        k *= proy / estimado(fps, q);
      }
      // Siguiente opción: la de mejor puntaje que, con la estimación corregida, quepa con margen.
      let mejor = null;
      for (const f of fpsList) for (const qq of qs) {
        if (probados.has(f + "@" + qq)) continue;
        if (estimado(f, qq) > MAX_STICKER_BYTES * 0.96) continue;
        const sc = puntaje(f, qq);
        if (!mejor || sc > mejor.sc) mejor = { f, qq, sc };
      }
      if (!mejor) mejor = { f: fpsList[fpsList.length - 1], qq: Q_MIN };
      if (probados.has(mejor.f + "@" + mejor.qq)) break;
      fps = mejor.f; q = mejor.qq;
      if (onProgress) onProgress(`Ajustando para que quepa (${fps} fps, calidad ${Math.round(q * 100)})…`, 0);
    }
    log("info", "pack:intentos", { intentos });
    throw new Error(`Este tramo no cabe en ${Math.round(MAX_STICKER_BYTES / 1000)} KB. Elige un tramo más corto.`);
  }

  // Estimación barata (con las huellas de 32×32) de qué fracción de cada cuadro cambia.
  function changedArea(frames, p) {
    const S = 32, TH = 6;
    let ref = null, sum = 0, prevF = null;
    for (let k = 0; k < p.length; k++) {
      const f = frames[p[k].idx];
      if (prevF && (f === prevF || sameBytes(f.fp, prevF.fp))) continue;
      prevF = f;
      if (!ref) { ref = new Uint8ClampedArray(f.fp); sum += 1; continue; }
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      for (let i = 0; i < S * S; i++) {
        const a = i * 4;
        if (Math.abs(f.fp[a] - ref[a]) > TH || Math.abs(f.fp[a + 1] - ref[a + 1]) > TH || Math.abs(f.fp[a + 2] - ref[a + 2]) > TH || Math.abs(f.fp[a + 3] - ref[a + 3]) > TH) {
          const x = i % S, y = (i / S) | 0;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) continue;
      x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(S - 1, x1 + 1); y1 = Math.min(S - 1, y1 + 1);
      let frac = ((x1 - x0 + 1) * (y1 - y0 + 1)) / (S * S);
      if (frac >= FULL_FRAC) frac = 1;
      sum += frac;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const a = (y * S + x) * 4; ref[a] = f.fp[a]; ref[a + 1] = f.fp[a + 1]; ref[a + 2] = f.fp[a + 2]; ref[a + 3] = f.fp[a + 3]; }
    }
    return sum;
  }

  // Elige qué cuadros capturados usar para un fps y cuánto dura cada uno.
  function plan(nCaptured, dur, fps, captureFps) {
    const totalMs = Math.round(dur * 1000);
    const count = Math.max(1, Math.round(dur * fps));
    const out = [];
    for (let k = 0; k < count; k++) {
      const startMs = Math.round((k * 1000) / fps);
      const endMs = k === count - 1 ? totalMs : Math.min(totalMs, Math.round(((k + 1) * 1000) / fps));
      const idx = Math.min(nCaptured - 1, Math.round((k * captureFps) / fps));
      out.push({ idx, durationMs: Math.max(1, endMs - startMs) });
    }
    return out;
  }

  // Codifica el sticker para un lado y fps dados. Empieza con la calidad del lado y la baja
  // solo si hace falta para no pasar de 1 MB.
  async function encodeWebp(an, side, fps, exifMeta, { onProgress, signal, syncMs = 0, still = false, qHint = null }) {
    const { frames, dur, captureFps } = an;
    const canvas = new OffscreenCanvas(side, side);
    const ctx = canvas.getContext("2d");
    const p = plan(frames.length, dur, fps, captureFps);
    // Si el análisis ya estimó la calidad que cabe, se empieza un poco por encima (sin pasar la del lado).
    const qSide = Q_BY_SIDE[side] || 0.5;
    const qStart = qHint != null ? Math.min(qSide, +(qHint + 0.05).toFixed(2)) : qSide;
    const qList = [];
    for (let q = qStart; q >= Q_MIN - 1e-9; q -= 0.1) qList.push(+q.toFixed(2));
    if (qList[qList.length - 1] > Q_MIN) qList.push(Q_MIN);
    const attempts = [];
    let best = null;
    const rects = new Map(); // zonas que cambian por cuadro (no dependen de la calidad: se calculan una vez)
    for (let i = 0; i < qList.length; i++) {
      const q = qList[i];
      // Con la muestra del análisis se salta directo a una calidad que probablemente quepa.
      if (best && an.sampleBytes && i < qList.length - 1) {
        const ratio = sampleAvg(an, side, q) / sampleAvg(an, side, best.q);
        if (ratio > 0 && best.bytes.length * ratio > MAX_STICKER_BYTES * 0.98) { attempts.push({ q, saltado: true, previsto: Math.round(best.bytes.length * ratio) }); continue; }
      }
      const cache = new Map();
      const out = [];
      let prevF = null;
      for (let k = 0; k < p.length; k++) {
        checkAbort(signal);
        const f = frames[p[k].idx];
        const prev = out[out.length - 1];
        // Cuadro repetido (mismo criterio que la estimación): se alarga el anterior y no se codifica.
        if (prev && prevF && (f === prevF || sameBytes(f.fp, prevF.fp))) { prev.durationMs += p[k].durationMs; continue; }
        let enc = cache.get(f);
        if (!enc) { enc = await encodeStaticFrame(f.bmp, q, canvas, ctx); cache.set(f, enc); }
        prevF = f;
        if (prev && sameBytes(prev.payload, enc.payload)) prev.durationMs += p[k].durationMs;
        else out.push({ payload: enc.payload, hasAlpha: enc.hasAlpha, durationMs: p[k].durationMs });
        if (onProgress && k % 10 === 0) onProgress(`Codificando (${side} px, ${fps} fps, calidad ${Math.round(q * 100)}) ${k + 1}/${p.length}`, (k + 1) / p.length);
      }
      // Compensación de desfase: el primer cuadro se muestra syncMs más, para que la imagen espere al audio.
      if (syncMs > 0 && !still) out[0] = { ...out[0], durationMs: out[0].durationMs + syncMs };
      const bytes = still ? buildStillWebp(out[0], exifWhatsApp(exifMeta), side) : buildAnimatedWebp(out, exifWhatsApp(exifMeta), side);
      attempts.push({ q, bytes: bytes.length, cuadros: out.length });
      best = { bytes, side, fps, q, frames: out.length };
      if (bytes.length <= MAX_STICKER_BYTES) break;
    }
    log("info", "webp:intentos", { side, fps, intentos: attempts });
    if (!best || best.bytes.length > MAX_STICKER_BYTES) {
      throw new Error(`No cabe en ${Math.round(MAX_STICKER_BYTES / 1000)} KB ni con la calidad mínima (${Math.round(best.bytes.length / 1000)} KB). Elige menos fps o menos resolución.`);
    }
    return best;
  }

  function sampleAvg(an, side, q) {
    const m = an.sampleBytes && an.sampleBytes[side];
    if (!m) return 0;
    if (m[q] != null) return m[q];
    // Interpolación lineal entre las calidades medidas.
    const qs = Object.keys(m).map(Number).sort((x, y) => x - y);
    if (q <= qs[0]) return m[qs[0]];
    if (q >= qs[qs.length - 1]) return m[qs[qs.length - 1]];
    for (let i = 0; i < qs.length - 1; i++) if (q >= qs[i] && q <= qs[i + 1]) {
      const t = (q - qs[i]) / (qs[i + 1] - qs[i]);
      return m[qs[i]] + t * (m[qs[i + 1]] - m[qs[i]]);
    }
    return 0;
  }

  // ---------------------------------------------------------------- audio
  // El audio decodificado se guarda por archivo: la forma de onda y la creación no lo decodifican dos veces.
  const audioCache = new WeakMap();
  function decodeAudioFile(file) {
    if (!audioCache.has(file)) {
      const p = (async () => {
        const buf = await file.arrayBuffer();
        try {
          const dctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
          return await dctx.decodeAudioData(buf);
        } catch (e) {
          const err = new Error("No se pudo leer el audio. ¿El archivo tiene sonido? (" + (e && e.message ? e.message : e) + ")");
          err.cause = e;
          throw err;
        }
      })();
      p.catch(() => audioCache.delete(file));
      audioCache.set(file, p);
    }
    return audioCache.get(file);
  }

  // Duración y forma de onda (picos por tramo) de un archivo de audio o de video.
  async function probeAudio(file, buckets = 1200) {
    const d = await decodeAudioFile(file);
    const chans = Array.from({ length: d.numberOfChannels }, (_, c) => d.getChannelData(c));
    const per = Math.max(1, Math.floor(d.length / buckets));
    const peaks = new Float32Array(Math.ceil(d.length / per));
    let max = 0;
    for (let b = 0; b < peaks.length; b++) {
      let p = 0;
      const end = Math.min(d.length, (b + 1) * per);
      for (const ch of chans) for (let i = b * per; i < end; i += 4) { const a = Math.abs(ch[i]); if (a > p) p = a; }
      peaks[b] = p;
      if (p > max) max = p;
    }
    return { duration: d.duration, channels: d.numberOfChannels, peaks, peakMax: max };
  }

  async function extractAudio(file, start, dur, fadeMs = 0) {
    const decoded = await decodeAudioFile(file);
    if (decoded.duration < start + 0.05) throw new Error(`El audio dura ${decoded.duration.toFixed(2)} s y el tramo empieza en ${start.toFixed(2)} s`);
    const len = Math.max(1, Math.round(dur * SAMPLE_RATE));
    const octx = new OfflineAudioContext(1, len, SAMPLE_RATE);
    const src = octx.createBufferSource();
    src.buffer = decoded;
    src.connect(octx.destination); // mezcla a mono
    src.start(0, start, dur);
    const rendered = await octx.startRendering();
    const pcm = rendered.getChannelData(0);
    // Fundido muy corto en los bordes: un corte a mitad de una onda suena como un "clic".
    if (fadeMs > 0) {
      const f = Math.min(Math.floor(pcm.length / 2), Math.round((fadeMs / 1000) * SAMPLE_RATE));
      for (let i = 0; i < f; i++) { const g = i / f; pcm[i] *= g; pcm[pcm.length - 1 - i] *= g; }
    }
    let peak = 0, sumsq = 0;
    for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; sumsq += pcm[i] * pcm[i]; }
    const rms = Math.sqrt(sumsq / pcm.length);
    log("info", "audio:pcm", { canalesOriginales: decoded.numberOfChannels, rateOriginal: decoded.sampleRate, duracionAudio: decoded.duration, muestras: pcm.length, pico: +peak.toFixed(4), rms: +rms.toFixed(4) });
    if (peak < 0.0005) log("warn", "audio:silencio", "El tramo elegido parece no tener sonido");
    return pcm;
  }

  async function encodeOpus(pcm, bitrate = 32000) {
    if (typeof AudioEncoder === "undefined") throw new Error("Este navegador no tiene WebCodecs (AudioEncoder). Usa Chrome o Edge actualizados.");
    const base = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 1, bitrate };
    const candidates = [
      { ...base, bitrateMode: "variable", opus: { frameDuration: 20000, complexity: 10, application: "voip", signal: "voice" } },
      { ...base, bitrateMode: "variable", opus: { frameDuration: 20000 } },
      base,
    ];
    let config = null;
    for (const c of candidates) {
      try { if ((await AudioEncoder.isConfigSupported(c)).supported) { config = c; break; } } catch (e) { /* probar siguiente */ }
    }
    if (!config) throw new Error("El navegador no puede codificar Opus con WebCodecs");
    const packets = [];
    let description = null;
    let encError = null;
    const enc = new AudioEncoder({
      output: (chunkOut, meta) => {
        const b = new Uint8Array(chunkOut.byteLength);
        chunkOut.copyTo(b);
        packets.push(b);
        if (!description && meta && meta.decoderConfig && meta.decoderConfig.description) {
          const d = meta.decoderConfig.description;
          description = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        }
      },
      error: (e) => { encError = e; },
    });
    enc.configure(config);
    const BLOCK = 960 * 50;
    for (let i = 0; i < pcm.length; i += BLOCK) {
      const n = Math.min(BLOCK, pcm.length - i);
      const data = new Float32Array(pcm.subarray(i, i + n));
      const ad = new AudioData({ format: "f32-planar", sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((i / SAMPLE_RATE) * 1e6), data });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    enc.close();
    if (encError) throw encError;
    let preSkip = 312;
    if (description && description.length >= 12 && String.fromCharCode(...description.subarray(0, 8)) === "OpusHead") {
      preSkip = description[10] | (description[11] << 8);
    }
    return { packets, preSkip, config };
  }

  // Ogg (RFC 3533) + encapsulado Opus (RFC 7845)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = i << 24;
      for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
      t[i] = r >>> 0;
    }
    return t;
  })();
  function oggCrc(bytes) {
    let c = 0;
    for (let i = 0; i < bytes.length; i++) c = ((c << 8) ^ CRC_TABLE[((c >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
    return c >>> 0;
  }
  function oggPage(headerType, granule, serial, seq, packetList) {
    const lacing = [];
    for (const p of packetList) {
      let len = p.length;
      while (len >= 255) { lacing.push(255); len -= 255; }
      lacing.push(len);
    }
    if (lacing.length > 255) throw new Error("Página Ogg con demasiados segmentos");
    const dataLen = packetList.reduce((a, p) => a + p.length, 0);
    const page = new Uint8Array(27 + lacing.length + dataLen);
    const dv = new DataView(page.buffer);
    page.set(te.encode("OggS"), 0);
    page[4] = 0;
    page[5] = headerType;
    dv.setBigInt64(6, BigInt(granule), true);
    dv.setUint32(14, serial, true);
    dv.setUint32(18, seq, true);
    dv.setUint32(22, 0, true);
    page[26] = lacing.length;
    page.set(lacing, 27);
    let o = 27 + lacing.length;
    for (const p of packetList) { page.set(p, o); o += p.length; }
    dv.setUint32(22, oggCrc(page), true);
    return page;
  }
  function buildOggOpus(packets, preSkip, totalSamples) {
    const serial = (Math.random() * 0xffffffff) >>> 0;
    const head = new Uint8Array(19);
    head.set(te.encode("OpusHead"), 0);
    head[8] = 1; head[9] = 1;
    new DataView(head.buffer).setUint16(10, preSkip, true);
    new DataView(head.buffer).setUint32(12, SAMPLE_RATE, true);
    const vendor = te.encode("WAAudioStickers");
    const tags = new Uint8Array(8 + 4 + vendor.length + 4);
    tags.set(te.encode("OpusTags"), 0);
    new DataView(tags.buffer).setUint32(8, vendor.length, true);
    tags.set(vendor, 12);
    const pages = [oggPage(0x02, 0, serial, 0, [head]), oggPage(0x00, 0, serial, 1, [tags])];
    const finalGranule = preSkip + totalSamples;
    const PER_PAGE = 50; // ~1 s por página con cuadros de 20 ms
    let seq = 2;
    for (let i = 0; i < packets.length; i += PER_PAGE) {
      const group = packets.slice(i, i + PER_PAGE);
      const last = i + PER_PAGE >= packets.length;
      const granule = last ? finalGranule : Math.min(finalGranule, preSkip + (i + group.length) * 960);
      pages.push(oggPage(last ? 0x04 : 0x00, granule, serial, seq++, group));
    }
    return concat(pages);
  }

  async function sha256b64(bytes) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    let s = "";
    for (const b of h) s += String.fromCharCode(b);
    return btoa(s);
  }

  async function verifyOgg(bytes) {
    try {
      const ctx = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE);
      const buf = await ctx.decodeAudioData(bytes.slice().buffer);
      return { ok: true, duracion: +buf.duration.toFixed(3) };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  // ---------------------------------------------------------------- metadatos del sticker
  // WhatsApp muestra el nombre del paquete y el autor bajo el sticker. Los stickers con el mismo
  // paquete y autor comparten identificador (se calcula a partir de ambos) para agruparse.
  async function packIdFor(packName, publisher) {
    if (!packName && !publisher) return crypto.randomUUID();
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode("stickers-con-sonido|" + packName + "|" + publisher)));
    const x = Array.from(h.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
    return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
  }
  async function stickerMeta({ packName = "", publisher = "", soundSha }) {
    packName = String(packName || "").trim().slice(0, 128);
    publisher = String(publisher || "").trim().slice(0, 128);
    const meta = { "sticker-pack-id": await packIdFor(packName, publisher) };
    if (packName) meta["sticker-pack-name"] = packName;
    if (publisher) meta["sticker-pack-publisher"] = publisher;
    meta.emojis = ["🔊"];
    meta["sound-sha256"] = soundSha;
    return meta;
  }
  // Cambia los metadatos (EXIF) de un sticker ya creado sin volver a codificarlo.
  async function retagWebp(blob, { packName, publisher, soundSha }) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunks = readChunks(bytes).filter((c) => c.fourcc !== "EXIF");
    const vp8x = chunks.find((c) => c.fourcc === "VP8X");
    if (vp8x) { const d = new Uint8Array(vp8x.data); d[0] |= 0x08; vp8x.data = d; }
    const meta = await stickerMeta({ packName, publisher, soundSha });
    const body = concat([te.encode("WEBP")].concat(chunks.map((c) => chunk(c.fourcc, c.data)), [chunk("EXIF", exifWhatsApp(meta))]));
    const riff = new Uint8Array(8);
    riff.set(te.encode("RIFF"), 0);
    new DataView(riff.buffer).setUint32(4, body.length, true);
    return new Blob([concat([riff, body])], { type: "image/webp" });
  }

  // ---------------------------------------------------------------- API pública
  // Paso 1: captura el tramo una sola vez y estima cuánto pesaría cada combinación de
  // resolución y fps. Los cuadros quedan en memoria para crear el sticker sin recapturar.
  //
  // Fuentes:
  // - visual: { kind: "video" | "gif" | "image", file, start, dur }  (un GIF se usa completo: start 0)
  // - audio:  { file, start, dur }  (puede ser otro archivo; por defecto, el mismo video y tramo)
  // - fit, cuando la imagen y el audio duran distinto:
  //   "repetir"       el sticker dura lo que el audio y la animación se repite;
  //   "congelar"      el sticker dura lo que el audio y queda en el último cuadro;
  //   "independiente" cada uno conserva su duración (WhatsApp no exige que coincidan).
  // Si la animación es más larga que el audio, con "repetir"/"congelar" se corta al largo del audio.
  // Una imagen fija siempre dura lo que el audio.
  async function analyze({ file, start = 0, duration, mode = "ajustar", visual, audio, fit = "repetir", onProgress, signal }) {
    if (!visual) visual = { kind: "video", file, start, dur: duration };
    if (!audio) audio = { file: visual.file, start: visual.start, dur: visual.dur };
    const prog = onProgress || (() => {});
    applyConfig();
    const t0 = performance.now();
    const vDur = visual.kind === "image" ? audio.dur : visual.dur;
    const dur = visual.kind === "image" || fit !== "independiente" ? audio.dur : vDur; // duración del sticker
    const capDur = Math.min(vDur, dur);                                                // lo que se captura
    const base = { file: visual.file, start: visual.start || 0, visual, audio, fit, dur, vDur, mode };

    if (visual.kind === "image") {
      // Un solo cuadro que dura todo el audio: no hay combinaciones de fps que elegir.
      log("info", "analizar:parametros", { tipo: "imagen", archivo: visual.file.name, bytes: visual.file.size, duracionAudio: audio.dur, modo: mode });
      prog("Leyendo la imagen…", 0.3);
      const f = await captureImage(visual.file, SIDE, mode);
      const cells = SIDES.map((side) => ({ side, fps: 1, estado: "ok", score: side }));
      const an = { ...base, frames: [f], captureFps: 1, captureSide: SIDE, distinct: { 1: 1 }, cells, auto: cells[0], ms: Math.round(performance.now() - t0) };
      prog("Imagen lista", 1);
      return an;
    }

    let captureFps = captureFpsFor(dur);
    if (PACK()) {
      // El paquete exige 512 px; los cuadros van comprimidos, así que se captura con toda la fluidez
      // del video (hasta 30 fps) y solo se limita el número de cuadros por seguridad.
      const maxSlots = Math.floor(CAPTURE_MEM_PACK / 60e3);
      captureFps = FPS_LIST.find((f) => f <= captureFps && Math.ceil(capDur * f) <= maxSlots) || FPS_LIST[FPS_LIST.length - 1];
    }
    const slots = Math.ceil(capDur * captureFps);
    const captureSide = PACK() ? SIDE : Math.max(64, Math.min(SIDE, Math.floor(Math.sqrt(CAPTURE_MEM_BYTES / (4 * slots)))));
    log("info", "analizar:parametros", {
      tipo: visual.kind, archivo: visual.file.name, bytes: visual.file.size, inicio: visual.start || 0, duracionImagen: vDur,
      audioAparte: audio.file !== visual.file, duracionAudio: audio.dur, ajuste: fit, duracionSticker: dur, modo: mode, captureFps, captureSide,
    });
    const capProg = (t, f) => prog(t, f * 0.8);
    const captured = visual.kind === "gif"
      ? await captureAnimation(visual.file, capDur, captureFps, captureSide, mode, capProg, signal)
      : await captureFrames(visual.file, visual.start || 0, capDur, captureFps, captureSide, mode, capProg, signal);
    const frames = fitTimeline(captured, capDur, dur, captureFps, fit);
    const sides = SIDES.filter((x) => x <= captureSide);
    const fpsList = FPS_LIST.filter((x) => x <= captureFps);
    // Cuadros distintos para cada fps (los repetidos se fusionan y casi no pesan).
    const distinct = {}, effective = {};
    for (const f of fpsList) {
      const p = plan(frames.length, dur, f, captureFps);
      let d = 0;
      for (let k = 0; k < p.length; k++) {
        const a = frames[p[k].idx], b = k ? frames[p[k - 1].idx] : null;
        if (!b || (a !== b && !sameBytes(a.fp, b.fp))) d++;
      }
      distinct[f] = d;
      // Con cuadros parciales lo que pesa es el área que cambia, no el número de cuadros.
      if (PACK()) effective[f] = changedArea(frames, p);
    }
    // Muestra: hasta 24 cuadros distintos repartidos por el tramo, con un desplazamiento
    // irregular para no coincidir con contenidos que se repiten en ciclos (p. ej. cada segundo).
    const uniq = [];
    for (let i = 0; i < frames.length; i++) if (!i || (frames[i] !== frames[i - 1] && !sameBytes(frames[i].fp, frames[i - 1].fp))) uniq.push(frames[i]);
    const M = Math.min(24, uniq.length);
    const sample = Array.from({ length: M }, (_, i) => uniq[Math.min(uniq.length - 1, Math.floor(((i + ((i * 0.618) % 1)) * uniq.length) / M))]);
    const sampleBytes = {};
    let done = 0;
    for (const side of sides) {
      const canvas = new OffscreenCanvas(side, side);
      const ctx = canvas.getContext("2d");
      sampleBytes[side] = {};
      for (const q of [Q_BY_SIDE[side], 0.35, Q_MIN]) {
        if (sampleBytes[side][q] != null) continue;
        let sum = 0;
        for (const f of sample) { checkAbort(signal); sum += (await encodeStaticFrame(f.bmp, q, canvas, ctx)).payload.length; }
        sampleBytes[side][q] = sum / sample.length;
      }
      prog("Calculando opciones…", 0.8 + (0.2 * ++done) / sides.length);
    }
    const overhead = 32; // cabecera ANMF + chunk
    const cells = [];
    for (const side of SIDES) for (const fps of FPS_LIST) {
      if (!sampleBytes[side] || distinct[fps] == null) { cells.push({ side, fps, estado: "fuera" }); continue; }
      const n = distinct[fps];
      const eff = effective[fps] != null ? effective[fps] : n;
      const est = sampleBytes[side][Q_BY_SIDE[side]] * eff + overhead * n + 400;
      const estMin = sampleBytes[side][Q_MIN] * eff + overhead * n + 400;
      const estado = est <= SAFE_BYTES ? "ok" : estMin <= SAFE_BYTES ? "baja" : "no";
      cells.push({ side, fps, est: Math.round(est), estMin: Math.round(estMin), estado, score: score(side, fps) });
    }
    // Calidad más alta (entre la inicial y la mínima) con la que se estima que cabe cada celda.
    for (const c of cells) {
      if (c.estado === "fuera" || c.estado === "no") continue;
      const qs = Q_BY_SIDE[c.side];
      let qf = Q_MIN;
      for (let q = qs; q >= Q_MIN - 1e-9; q -= 0.05) {
        const eff = effective[c.fps] != null ? effective[c.fps] : distinct[c.fps];
        if (sampleAvg({ sampleBytes }, c.side, +q.toFixed(2)) * eff + overhead * distinct[c.fps] + 400 <= SAFE_BYTES) { qf = +q.toFixed(2); break; }
      }
      c.q = qf;
      // Paquete (512 px fijos): la fluidez manda. Se acepta bajar la calidad antes que los fps,
      // pero por debajo de 0,30 la imagen se ve en bloques y se penaliza.
      if (PACK()) c.score = (FPS_SCORE[c.fps] || 0) + 20 * qf - (qf < 0.3 ? (0.3 - qf) * 200 : 0);
    }
    const pick = (st) => cells.filter((c) => c.estado === st).sort((x, y) => y.score - x.score)[0];
    const pickAny = () => cells.filter((c) => c.estado === "ok" || c.estado === "baja").sort((x, y) => y.score - x.score)[0];
    const auto = (PACK() ? pickAny() : pick("ok") || pick("baja")) || null;
    const an = { ...base, frames, captureFps, captureSide, sampleBytes, distinct, effective, cells, auto, ms: Math.round(performance.now() - t0) };
    log("info", "analizar:resultado", {
      ms: an.ms, captureFps, captureSide, distintos: distinct, muestra: M,
      auto: auto && { side: auto.side, fps: auto.fps, est: auto.est, estado: auto.estado, calidad: auto.q },
      caben: cells.filter((c) => c.estado === "ok").length, conMenosCalidad: cells.filter((c) => c.estado === "baja").length,
    });
    prog("Opciones listas", 1);
    return an;
  }

  function release(an) {
    if (!an || !an.frames) return;
    for (const f of new Set(an.frames)) { try { f.bmp.close(); } catch (e) { /* ya cerrado */ } }
    an.frames = null;
  }

  // Paso 2: codifica el audio y el sticker con la combinación elegida.
  async function create(an, { side, fps, syncMs = 0, still = false, audio = null, onProgress, signal, packName = "", publisher = "" }) {
    if (!an || !an.frames) throw new Error("Primero calcula las opciones del tramo");
    syncMs = Math.max(0, Math.min(1000, Math.round(+syncMs || 0)));
    still = !!still && an.visual.kind === "image";
    const prog = onProgress || (() => {});
    const t0 = performance.now();
    const { dur } = an;
    // El audio puede cambiar después del análisis sin recalcular: con "independiente" no afecta a los cuadros.
    const A = audio || an.audio;
    if (an.visual.kind === "image" || an.fit !== "independiente") {
      if (Math.abs(A.dur - an.audio.dur) > 0.002) throw new Error("La duración del audio cambió: vuelve a calcular las opciones");
    }
    const cell = an.cells.find((c) => c.side === side && c.fps === fps);
    log("info", "crear:parametros", { side, fps, compensacionMs: syncMs, estatico: still, estimado: cell && cell.est, estado: cell && cell.estado });

    // Audio: la tasa de bits baja en clips largos para no pasar de 1 MB (límite de WhatsApp).
    const bitrate = Math.max(12000, Math.min(32000, Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / A.dur)));
    if ((bitrate / 8) * A.dur > 0.97 * MAX_AUDIO_BYTES) throw new Error(`Con ${Math.round(A.dur)} s el audio no cabe en 1 MB (límite de WhatsApp). Máximo unos ${Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / 12000 / 60)} minutos.`);
    prog("Extrayendo audio…", 0);
    // Un audio aparte se corta donde el usuario quiera: se suaviza el corte para evitar clics.
    const pcm = await extractAudio(A.file, A.start, A.dur, A.file !== an.visual.file ? 8 : 0);
    checkAbort(signal);
    prog("Codificando audio…", 0.05);
    const { packets, preSkip, config } = await encodeOpus(pcm, bitrate);
    const ogg = buildOggOpus(packets, preSkip, pcm.length);
    if (ogg.length > MAX_AUDIO_BYTES) throw new Error(`El audio pesa ${Math.round(ogg.length / 1000)} KB (máximo 1000 KB)`);
    const soundSha = await sha256b64(ogg);
    const oggCheck = await verifyOgg(ogg);
    log(oggCheck.ok ? "info" : "error", "audio:ogg", { bytes: ogg.length, paquetes: packets.length, preSkip, config, verificacion: oggCheck, soundSha256: soundSha });
    if (!oggCheck.ok) throw new Error("El audio generado no se puede reproducir: " + oggCheck.error);

    const exifMeta = await stickerMeta({ packName, publisher, soundSha });
    const w = PACK() && !still
      ? await encodePack(an, side, fps, cell && cell.q != null ? cell.q : null, exifMeta, { onProgress: prog, signal, syncMs })
      : await encodeWebp(an, side, fps, exifMeta, { onProgress: prog, signal, syncMs, still, qHint: cell && cell.q != null ? cell.q : null });
    const info = {
      tipo: an.visual.kind, ajuste: an.fit,
      duracion: dur, duracionAudio: A.dur, segundosAudio: Math.max(1, Math.round(A.dur)),
      fps: an.visual.kind === "image" ? null : w.fps, calidad: w.q, lado: w.side, cuadros: w.frames, isAnimated: !still,
      compensacionMs: syncMs, webpBytes: w.bytes.length, estimado: cell && cell.est,
      oggBytes: ogg.length, audioKbps: Math.round(bitrate / 1000), soundSha256: soundSha, paquete: exifMeta["sticker-pack-name"] || "", autor: exifMeta["sticker-pack-publisher"] || "",
      msTotal: Math.round(performance.now() - t0),
    };
    log("info", "crear:resultado", info);
    prog("Listo", 1);
    return { webp: new Blob([w.bytes], { type: "image/webp" }), ogg: new Blob([ogg], { type: "audio/ogg; codecs=opus" }), info };
  }

  // Atajo (pruebas): analizar + elegir (automático o fijo) + crear.
  async function convert({ file, start = 0, duration, mode = "ajustar", visual, audio, fit, still = false, syncMs = 0, side = "auto", fps = "auto", onProgress, signal }) {
    const an = await analyze({ file, start, duration, mode, visual, audio, fit, onProgress, signal });
    try {
      let c = an.auto;
      if (side !== "auto" || fps !== "auto") {
        const ok = an.cells.filter((x) => (side === "auto" || x.side === +side) && (fps === "auto" || x.fps === +fps) && x.estado !== "no" && x.estado !== "fuera");
        c = ok.sort((x, y) => y.score - x.score)[0];
      }
      if (!c) throw new Error("Ninguna combinación cabe en " + Math.round(MAX_STICKER_BYTES / 1000) + " KB para este tramo");
      const r = await create(an, { side: c.side, fps: c.fps, syncMs, still, onProgress, signal });
      r.analysis = { auto: an.auto, cells: an.cells, ms: an.ms, captureFps: an.captureFps, captureSide: an.captureSide };
      return r;
    } finally {
      release(an);
    }
  }

  // Comprobaciones del navegador para el diagnóstico.
  async function capabilities() {
    const out = { offscreenCanvas: typeof OffscreenCanvas !== "undefined", webCodecsAudio: typeof AudioEncoder !== "undefined" };
    try {
      const c = new OffscreenCanvas(4, 4);
      c.getContext("2d").fillRect(0, 0, 2, 2);
      const b = await c.convertToBlob({ type: "image/webp", quality: 0.5 });
      out.webpEncode = b.type;
    } catch (e) { out.webpEncode = "error: " + e.message; }
    if (out.webCodecsAudio) {
      try { out.opus = (await AudioEncoder.isConfigSupported({ codec: "opus", sampleRate: 48000, numberOfChannels: 1, bitrate: 32000 })).supported; } catch (e) { out.opus = "error: " + e.message; }
    }
    return out;
  }

  WAAS.convert = convert;
  WAAS.probeVideo = probeVideo;
  WAAS.probeAudio = probeAudio;
  WAAS.probeImage = probeImage;
  WAAS.probeAnimation = probeAnimation;
  WAAS.isAnimationFile = isAnimationFile;
  WAAS.capabilities = capabilities;
  WAAS.analyze = analyze;
  WAAS.retagWebp = retagWebp;
  WAAS.create = create;
  WAAS.release = release;
  WAAS.limits = { SIDE, get MAX_STICKER_BYTES() { applyConfig(); return MAX_STICKER_BYTES; }, MAX_AUDIO_BYTES, get SIDES() { applyConfig(); return SIDES; }, FPS_LIST };
  WAAS.drawFrame = drawFrame;
  WAAS._internals = { buildOggOpus, buildAnimatedWebp, buildStillWebp, fitTimeline, exifWhatsApp, readChunks, plan, sha256b64, score };
})();
