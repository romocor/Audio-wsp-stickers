// Motor: lee video/foto/GIF y audio, mezcla el sonido y genera un MP4 (H.264 + AAC u Opus)
// listo para que WhatsApp lo convierta en sticker con sonido. Todo ocurre en el dispositivo.
(() => {
  const SR = 48000;
  const MAX_SEG = 10;          // WhatsApp recorta el sonido del sticker a 10 s
  const SIDE = 512;            // lado del sticker
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => { try { (window.App && App.log) ? App.log(...a) : console.log("[motor]", ...a); } catch (e) { /* nada */ } };
  const abortIf = (signal) => { if (signal && signal.aborted) throw new DOMException("Cancelado", "AbortError"); };

  // ================================================================ tipo de archivo
  function guessKind(file) {
    const t = (file.type || "").toLowerCase(), n = (file.name || "").toLowerCase();
    if (t.startsWith("video/") || /\.(mp4|mov|webm|mkv|3gp|m4v|avi)$/.test(n)) return "video";
    if (/^image\/(gif|webp|apng|png)$/.test(t) || /\.(gif|webp|apng|png)$/.test(n)) return "anim?";
    if (t.startsWith("image/") || /\.(jpe?g|heic|heif|bmp|avif)$/.test(n)) return "image";
    if (t.startsWith("audio/")) return "audio";
    return null;
  }

  // ================================================================ video
  function loadVideo(file) {
    return new Promise((resolve, reject) => {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.preload = "auto";
      v.setAttribute("playsinline", ""); v.setAttribute("webkit-playsinline", "");
      const url = URL.createObjectURL(file);
      const timer = setTimeout(() => reject(new Error("Tiempo agotado cargando el video")), 30000);
      v.onloadeddata = async () => {
        clearTimeout(timer);
        v._offset = Number.isFinite(v.currentTime) ? v.currentTime : 0;
        // Algunos videos no informan bien su duración hasta llegar al final.
        if (!Number.isFinite(v.duration)) {
          await new Promise((r) => { const to = setTimeout(r, 3000); v.ondurationchange = () => { if (Number.isFinite(v.duration)) { clearTimeout(to); r(); } }; v.currentTime = 1e7; });
          await seek(v, v._offset).catch(() => {});
        }
        resolve(v);
      };
      v.onerror = () => { clearTimeout(timer); reject(new Error("No se pudo leer el video (formato no soportado)")); };
      v.src = url; v._url = url;
    });
  }
  function seek(v, t) {
    return new Promise((resolve, reject) => {
      if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return resolve();
      const timer = setTimeout(() => { v.removeEventListener("seeked", done); reject(new Error("Tiempo agotado buscando el segundo " + t.toFixed(2))); }, 8000);
      function done() { clearTimeout(timer); resolve(); }
      v.addEventListener("seeked", done, { once: true });
      v.currentTime = t;
    });
  }
  function freeVideo(v) { try { URL.revokeObjectURL(v._url); v.removeAttribute("src"); v.load(); } catch (e) { /* nada */ } }

  // ================================================================ GIF / WebP animado
  async function openDecoder(file) {
    if (typeof ImageDecoder === "undefined") throw new Error("Este dispositivo no puede leer GIF animados");
    const type = file.type && file.type.startsWith("image/") ? file.type : ({ gif: "image/gif", webp: "image/webp", png: "image/png", apng: "image/apng" }[(file.name || "").split(".").pop().toLowerCase()] || "image/gif");
    if (!(await ImageDecoder.isTypeSupported(type))) throw new Error("No se pueden leer imágenes " + type);
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type });
    await dec.completed; await dec.tracks.ready;
    return dec;
  }
  async function probeAnim(file) {
    const dec = await openDecoder(file);
    try {
      const n = dec.tracks.selectedTrack ? dec.tracks.selectedTrack.frameCount : 1;
      const durs = []; let width = 0, height = 0;
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        if (!i) { width = image.displayWidth; height = image.displayHeight; }
        const ms = image.duration != null ? image.duration / 1000 : 0;
        durs.push(ms > 10 ? ms : 100);
        image.close();
      }
      return { frames: n, durs, duration: durs.reduce((a, b) => a + b, 0) / 1000, width, height };
    } finally { dec.close(); }
  }

  // ================================================================ análisis del visual
  async function probeVisual(file) {
    const k = guessKind(file);
    if (k === "video") {
      const v = await loadVideo(file);
      try {
        if (!v.videoWidth) throw new Error("El video no tiene imagen");
        return { kind: "video", duration: v.duration - (v._offset || 0), width: v.videoWidth, height: v.videoHeight };
      } finally { freeVideo(v); }
    }
    if (k === "anim?") {
      try {
        const a = await probeAnim(file);
        if (a.frames > 1) return { kind: "anim", duration: a.duration, width: a.width, height: a.height, anim: a };
      } catch (e) { log("gif:probe", String(e)); }
    }
    if (k === "image" || k === "anim?") {
      let bmp;
      try { bmp = await createImageBitmap(file); } catch (e) { throw new Error("No se pudo leer la imagen"); }
      const r = { kind: "image", duration: 0, width: bmp.width, height: bmp.height };
      bmp.close();
      return r;
    }
    throw new Error("Elige un video, una foto o un GIF");
  }

  // ================================================================ audio
  const audioCache = new WeakMap();
  function decodeAudio(file) {
    if (!audioCache.has(file)) {
      const p = (async () => {
        const buf = await file.arrayBuffer();
        const ctx = new OfflineAudioContext(1, SR, SR);
        try { return await ctx.decodeAudioData(buf); } catch (e) { throw new Error("No se pudo leer el audio de «" + file.name + "»"); }
      })();
      p.catch(() => audioCache.delete(file));
      audioCache.set(file, p);
    }
    return audioCache.get(file);
  }
  async function probeAudio(file, buckets = 600) {
    const d = await decodeAudio(file);
    const chans = Array.from({ length: d.numberOfChannels }, (_, c) => d.getChannelData(c));
    const per = Math.max(1, Math.floor(d.length / buckets));
    const peaks = new Float32Array(Math.ceil(d.length / per));
    let max = 0;
    for (let b = 0; b < peaks.length; b++) {
      let p = 0; const end = Math.min(d.length, (b + 1) * per);
      for (const ch of chans) for (let i = b * per; i < end; i += 8) { const a = Math.abs(ch[i]); if (a > p) p = a; }
      peaks[b] = p; if (p > max) max = p;
    }
    return { duration: d.duration, peaks, peakMax: max };
  }
  async function hasAudioTrack(file) {
    try { const d = await decodeAudio(file); return d.duration > 0.05; } catch (e) { return false; }
  }

  // Mezcla: música (desde su inicio) + audio original del video, a 48 kHz mono.
  async function mixAudio({ dur, sources, fadeOutMs = 0 }) {
    const len = Math.max(1, Math.round(dur * SR));
    const ctx = new OfflineAudioContext(1, len, SR);
    let used = 0;
    for (const s of sources) {
      if (!s || !s.file || !(s.gain > 0)) continue;
      let buf;
      try { buf = await decodeAudio(s.file); } catch (e) { if (s.optional) continue; throw e; }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain(); g.gain.value = s.gain;
      src.connect(g); g.connect(ctx.destination);
      const avail = Math.max(0, buf.duration - s.start);
      if (avail > 0.01) { src.start(0, s.start, Math.min(dur, avail)); used++; }
    }
    const pcm = (await ctx.startRendering()).getChannelData(0);
    // Fundidos: 8 ms en los bordes (sin clics) y, opcional, uno más largo al final.
    const f = Math.min(pcm.length >> 1, Math.round(0.008 * SR));
    for (let i = 0; i < f; i++) { const k = i / f; pcm[i] *= k; pcm[pcm.length - 1 - i] *= k; }
    if (fadeOutMs > 0) {
      const n = Math.min(pcm.length, Math.round((fadeOutMs / 1000) * SR));
      for (let i = 0; i < n; i++) pcm[pcm.length - n + i] *= 1 - i / n;
    }
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
    if (peak > 0.98) { const k = 0.98 / peak; for (let i = 0; i < pcm.length; i++) pcm[i] *= k; }
    return { pcm, used, peak };
  }

  // ================================================================ dibujo
  function outSize(vw, vh, framing) {
    if (framing !== "original") return { w: SIDE, h: SIDE };
    const s = SIDE / Math.max(vw, vh);
    const r16 = (x) => Math.max(16, Math.round((x * s) / 16) * 16);
    return { w: r16(vw), h: r16(vh) };
  }
  function drawInto(ctx, src, sw, sh, W, H, framing, bg) {
    ctx.fillStyle = bg || "#ffffff";
    ctx.fillRect(0, 0, W, H);
    const s = framing === "recortar" ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
    const w = sw * s, h = sh * s;
    ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h);
  }

  // Fuente de cuadros: devuelve draw(i) que pinta el cuadro i en el canvas.
  async function frameSource(visual, { dur, fps, framing, bg, canvas, ctx2d }) {
    const W = canvas.width, H = canvas.height;
    if (visual.kind === "image") {
      const bmp = await createImageBitmap(visual.file);
      drawInto(ctx2d, bmp, bmp.width, bmp.height, W, H, framing, bg);
      bmp.close();
      return { draw: async () => {}, close: () => {} };
    }
    if (visual.kind === "anim") {
      const info = visual.anim;
      const ends = []; let acc = 0;
      for (const d of info.durs) { acc += d; ends.push(acc); }
      const total = acc || 1;
      const dec = await openDecoder(visual.file);
      let lastIdx = -1;
      return {
        async draw(i) {
          const t = (((i + 0.5) * 1000) / fps) % total;
          let k = 0; while (k < ends.length - 1 && ends[k] <= t) k++;
          if (k === lastIdx) return;
          const { image } = await dec.decode({ frameIndex: k });
          drawInto(ctx2d, image, image.displayWidth, image.displayHeight, W, H, framing, bg);
          image.close(); lastIdx = k;
        },
        close: () => dec.close(),
      };
    }
    // video: salto exacto a la mitad de cada intervalo de cuadro
    const v = await loadVideo(visual.file);
    const off = v._offset || 0, maxT = Math.max(0, v.duration - 0.001);
    return {
      async draw(i) {
        await seek(v, Math.min(off + visual.start + (i + 0.5) / fps, maxT));
        drawInto(ctx2d, v, v.videoWidth, v.videoHeight, W, H, framing, bg);
      },
      close: () => freeVideo(v),
      video: v,
    };
  }

  // ================================================================ capacidades
  const VIDEO_CODECS = ["avc1.42001f", "avc1.4d001f", "avc1.640028", "avc1.42e01e"];
  async function pickVideoConfig(w, h, fps) {
    if (typeof VideoEncoder === "undefined") return null;
    for (const codec of VIDEO_CODECS) for (const hw of ["no-preference", "prefer-hardware", "prefer-software"]) {
      const c = { codec, width: w, height: h, bitrate: 2_500_000, framerate: fps, hardwareAcceleration: hw, avc: { format: "avc" } };
      try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch (e) { /* siguiente */ }
    }
    return null;
  }
  async function pickAudioConfig() {
    if (typeof AudioEncoder === "undefined") return null;
    const cands = [
      { kind: "aac", c: { codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 1, bitrate: 128000 } },
      { kind: "aac", c: { codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 1, bitrate: 128000 } },
      { kind: "opus", c: { codec: "opus", sampleRate: SR, numberOfChannels: 1, bitrate: 96000 } },
    ];
    for (const x of cands) {
      try { if ((await AudioEncoder.isConfigSupported(x.c)).supported) return x; } catch (e) { /* siguiente */ }
    }
    return null;
  }
  async function capabilities() {
    const v = await pickVideoConfig(SIDE, SIDE, 30);
    const a = await pickAudioConfig();
    const mr = typeof MediaRecorder !== "undefined" ? ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus"].filter((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) : [];
    return { video: v && v.codec, videoHw: v && v.hardwareAcceleration, audio: a && a.kind, mediaRecorder: mr, imageDecoder: typeof ImageDecoder !== "undefined" };
  }

  // ================================================================ codificación de audio
  function resample(pcm, to) {
    if (to === SR) return pcm;
    const n = Math.round((pcm.length * to) / SR), out = new Float32Array(n), k = SR / to;
    for (let i = 0; i < n; i++) { const x = i * k, j = Math.floor(x), f = x - j; out[i] = (pcm[j] || 0) * (1 - f) + (pcm[j + 1] || 0) * f; }
    return out;
  }
  async function encodeAudioInto(pcm, conf, onChunk) {
    const rate = conf.c.sampleRate;
    const data = resample(pcm, rate);
    let err = null;
    const enc = new AudioEncoder({ output: onChunk, error: (e) => { err = e; } });
    enc.configure(conf.c);
    const BLOCK = 1024 * 8;
    for (let i = 0; i < data.length; i += BLOCK) {
      const n = Math.min(BLOCK, data.length - i);
      const ad = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: n, numberOfChannels: 1, timestamp: Math.round((i / rate) * 1e6), data: new Float32Array(data.subarray(i, i + n)) });
      enc.encode(ad); ad.close();
    }
    await enc.flush(); enc.close();
    if (err) throw err;
  }

  // ================================================================ MP4 con WebCodecs
  // Video por reproducción: cada cuadro mostrado (requestVideoFrameCallback) se pinta y se
  // codifica en los instantes de muestreo que le tocan. Va casi en tiempo real.
  function videoByPlayback(v, visual, { dur, fps, canvas, ctx2d, framing, bg, encodeAt, onProgress, signal }) {
    return new Promise((resolve, reject) => {
      if (typeof v.requestVideoFrameCallback !== "function") return reject(new Error("sin requestVideoFrameCallback"));
      const W = canvas.width, H = canvas.height, n = Math.max(1, Math.round(dur * fps));
      const t0 = (v._offset || 0) + visual.start, tEnd = t0 + dur;
      let next = 0, have = false, done = false, shown = 0;
      v.style.cssText = "position:fixed;right:0;bottom:0;width:4px;height:4px;opacity:0.01;pointer-events:none;z-index:-1";
      document.body.appendChild(v);
      const emit = (upTo) => { while (next < n && t0 + (next + 0.5) / fps <= upTo) encodeAt(next++); };
      let watchdog = setTimeout(() => finish(new Error("La reproducción no entregó cuadros")), 5000);
      const finish = (err) => {
        if (done) return; done = true; clearTimeout(watchdog);
        try { v.pause(); v.remove(); } catch (e) { /* nada */ }
        if (err) return reject(err);
        if (have) emit(Infinity);
        resolve({ shown });
      };
      const cb = (now, meta) => {
        if (done) return;
        if (signal && signal.aborted) return finish(new DOMException("Cancelado", "AbortError"));
        clearTimeout(watchdog); watchdog = setTimeout(() => finish(new Error("La reproducción se detuvo")), 4000);
        const mt = meta.mediaTime;
        if (have) emit(mt - 1e-4);            // puntos anteriores a este cuadro = cuadro previo
        drawInto(ctx2d, v, v.videoWidth, v.videoHeight, W, H, framing, bg); have = true; shown++;
        if (onProgress && shown % 6 === 0) onProgress(`Creando el video ${next}/${n}`, 0.05 + 0.9 * (next / n));
        if (mt >= tEnd - 0.5 / fps || v.ended || next >= n) return finish();
        v.requestVideoFrameCallback(cb);
      };
      v.addEventListener("ended", () => finish(), { once: true });
      v.muted = true; v.playbackRate = 1;
      seek(v, t0).then(() => { v.requestVideoFrameCallback(cb); return v.play(); }).catch((e) => finish(e));
    });
  }

  async function encodeMp4WebCodecs({ visual, dur, fps, framing, bg, pcm, onProgress, signal, method = "auto" }) {
    const { w, h } = outSize(visual.width, visual.height, framing);
    const vconf = await pickVideoConfig(w, h, fps);
    const aconf = await pickAudioConfig();
    if (!vconf || !aconf) throw Object.assign(new Error("sin WebCodecs"), { code: "NO_WEBCODECS" });
    const M = window.Mp4Muxer;
    const target = new M.ArrayBufferTarget();
    const muxer = new M.Muxer({
      target, fastStart: "in-memory", firstTimestampBehavior: "offset",
      video: { codec: "avc", width: w, height: h, frameRate: fps },
      audio: { codec: aconf.kind, numberOfChannels: 1, sampleRate: aconf.c.sampleRate },
    });
    onProgress && onProgress("Codificando el sonido…", 0.02);
    await encodeAudioInto(pcm, aconf, (chunk, meta) => muxer.addAudioChunk(chunk, meta));

    const usePlayback = visual.kind === "video" && method !== "saltos";
    const canvas = usePlayback ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h);
    const ctx2d = canvas.getContext("2d");
    let err = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
    enc.configure(vconf);
    const n = Math.max(1, Math.round(dur * fps));
    const step = 1e6 / fps;
    const encodeAt = (i) => {
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * step), duration: Math.round(step) });
      enc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
    };
    try {
      if (usePlayback) {
        const v = await loadVideo(visual.file);
        try { await videoByPlayback(v, visual, { dur, fps, canvas, ctx2d, framing, bg, encodeAt, onProgress, signal }); }
        finally { freeVideo(v); }
      } else {
        const src = await frameSource(visual, { dur, fps, framing, bg, canvas, ctx2d });
        try {
          for (let i = 0; i < n; i++) {
            abortIf(signal);
            if (err) throw err;
            await src.draw(i);
            encodeAt(i);
            while (enc.encodeQueueSize > 6) await sleep(4);
            if (onProgress && (i % 5 === 0 || i === n - 1)) onProgress(`Creando el video ${i + 1}/${n}`, 0.05 + 0.9 * ((i + 1) / n));
          }
        } finally { src.close(); }
      }
      await enc.flush();
      if (err) throw err;
    } finally {
      try { enc.close(); } catch (e) { /* ya cerrado */ }
    }
    muxer.finalize();
    return { blob: new Blob([target.buffer], { type: "video/mp4" }), ext: "mp4", w, h, videoCodec: vconf.codec, audioCodec: aconf.kind, hw: vconf.hardwareAcceleration, method: "webcodecs-" + (usePlayback ? "reproduccion" : visual.kind === "video" ? "saltos" : visual.kind) };
  }

  // ================================================================ respaldo: MediaRecorder en tiempo real
  async function encodeMediaRecorder({ visual, dur, fps, framing, bg, pcm, onProgress, signal }) {
    if (typeof MediaRecorder === "undefined") throw new Error("Este dispositivo no puede crear videos (sin WebCodecs ni MediaRecorder)");
    const mime = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
    const { w, h } = outSize(visual.width, visual.height, framing);
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const ctx2d = canvas.getContext("2d");
    const ac = new AudioContext({ sampleRate: SR });
    const buf = ac.createBuffer(1, pcm.length, SR); buf.copyToChannel(pcm, 0);
    const dest = ac.createMediaStreamDestination();
    const bs = ac.createBufferSource(); bs.buffer = buf; bs.connect(dest);
    const stream = new MediaStream([...canvas.captureStream(fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000, audioBitsPerSecond: 128000 });
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    // Pintado: el video se reproduce (mudo) y se copia; foto y GIF por cuadro.
    let v = null, dec = null, anim = null, raf = 0;
    if (visual.kind === "video") { v = await loadVideo(visual.file); await seek(v, (v._offset || 0) + visual.start); }
    else if (visual.kind === "image") { const bmp = await createImageBitmap(visual.file); drawInto(ctx2d, bmp, bmp.width, bmp.height, w, h, framing, bg); bmp.close(); }
    else { dec = await openDecoder(visual.file); anim = visual.anim; }
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(200);
    const t0 = ac.currentTime + 0.05;
    bs.start(t0);
    if (v) { v.muted = true; await v.play().catch(() => {}); }
    const total = anim ? anim.durs.reduce((a, b) => a + b, 0) : 0;
    let lastK = -1;
    const paint = async () => {
      const t = ac.currentTime - t0;
      if (v) drawInto(ctx2d, v, v.videoWidth, v.videoHeight, w, h, framing, bg);
      if (anim) {
        const ms = (Math.max(0, t) * 1000) % total; let k = 0, accm = 0;
        while (k < anim.durs.length - 1 && (accm += anim.durs[k]) <= ms) k++;
        if (k !== lastK) { const { image } = await dec.decode({ frameIndex: k }); drawInto(ctx2d, image, image.displayWidth, image.displayHeight, w, h, framing, bg); image.close(); lastK = k; }
      }
      onProgress && onProgress("Grabando el video (tiempo real)…", Math.min(0.98, t / dur));
      if (t < dur && !(signal && signal.aborted)) raf = requestAnimationFrame(paint);
      else rec.stop();
    };
    paint();
    await done;
    cancelAnimationFrame(raf);
    if (v) freeVideo(v);
    if (dec) dec.close();
    ac.close();
    abortIf(signal);
    const type = (mime || "video/webm").split(";")[0];
    return { blob: new Blob(chunks, { type }), ext: type.includes("mp4") ? "mp4" : "webm", w, h, videoCodec: mime, audioCodec: "", method: "mediarecorder" };
  }

  // ================================================================ solo audio (para «importar audio» en WhatsApp)
  async function encodeAudioFile(pcm) {
    const aconf = await pickAudioConfig();
    if (aconf && aconf.kind === "aac" && window.Mp4Muxer) {
      const target = new Mp4Muxer.ArrayBufferTarget();
      const muxer = new Mp4Muxer.Muxer({ target, fastStart: "in-memory", firstTimestampBehavior: "offset", audio: { codec: "aac", numberOfChannels: 1, sampleRate: aconf.c.sampleRate } });
      await encodeAudioInto(pcm, aconf, (c, m) => muxer.addAudioChunk(c, m));
      muxer.finalize();
      return { blob: new Blob([target.buffer], { type: "audio/mp4" }), ext: "m4a", mime: "audio/mp4" };
    }
    return { blob: wavBlob(pcm), ext: "wav", mime: "audio/wav" };
  }
  function wavBlob(pcm) {
    const n = pcm.length, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, "data"); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new Blob([buf], { type: "audio/wav" });
  }

  // ================================================================ flujo completo
  // job: { visual:{kind,file,start,dur,width,height,anim}, dur, fps, framing, bg,
  //        music:{file,start,gain}|null, original:{file,start,gain}|null, fadeOutMs }
  async function crear(job, { onProgress, signal } = {}) {
    const t0 = performance.now();
    const dur = Math.min(MAX_SEG, Math.max(0.3, job.dur));
    onProgress && onProgress("Mezclando el sonido…", 0.01);
    const sources = [];
    if (job.music) sources.push({ file: job.music.file, start: job.music.start, gain: job.music.gain });
    if (job.original && job.visual.kind === "video") sources.push({ file: job.visual.file, start: job.visual.start + 0, gain: job.original.gain, optional: true });
    const mix = await mixAudio({ dur, sources, fadeOutMs: job.fadeOutMs || 0 });
    abortIf(signal);
    let out;
    const base = { visual: job.visual, dur, fps: job.fps, framing: job.framing, bg: job.bg, pcm: mix.pcm, onProgress, signal };
    const intentos = job.visual.kind === "video" && !job.metodo ? ["auto", "saltos"] : [job.metodo || "auto"];
    let lastErr = null;
    for (const method of intentos) {
      try { out = await encodeMp4WebCodecs({ ...base, method }); break; }
      catch (e) {
        if (e && e.name === "AbortError") throw e;
        lastErr = e; log("webcodecs-fallo", { metodo: method, error: String(e && e.message || e) });
        if (e && e.code === "NO_WEBCODECS") break;
      }
    }
    if (!out) {
      log("respaldo-mediarecorder", String(lastErr && lastErr.message || lastErr));
      out = await encodeMediaRecorder(base);
    }
    out.dur = dur; out.pcm = mix.pcm; out.silent = mix.peak < 0.001; out.ms = Math.round(performance.now() - t0);
    log("creado", { bytes: out.blob.size, metodo: out.method, video: out.videoCodec, audio: out.audioCodec, ms: out.ms, w: out.w, h: out.h });
    return out;
  }

  // Mezcla del trabajo como WAV (para el motor de stickers WebP + Ogg).
  async function mezclarWav(job) {
    const dur = Math.min(MAX_SEG, Math.max(0.3, job.dur));
    const sources = [];
    if (job.music) sources.push({ file: job.music.file, start: job.music.start, gain: job.music.gain });
    if (job.original && job.visual.kind === "video") sources.push({ file: job.visual.file, start: job.visual.start, gain: job.original.gain, optional: true });
    const mix = await mixAudio({ dur, sources, fadeOutMs: job.fadeOutMs || 0 });
    return { file: new File([wavBlob(mix.pcm)], "mezcla.wav", { type: "audio/wav" }), dur, silent: mix.peak < 0.001 };
  }

  window.Motor = { mezclarWav, MAX_SEG, SIDE, guessKind, probeVisual, probeAudio, hasAudioTrack, decodeAudio, crear, encodeAudioFile, capabilities, loadVideo, seek, freeVideo };
})();
