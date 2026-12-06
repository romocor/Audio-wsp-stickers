// Biblioteca de sonidos sintetizados en el navegador (WebAudio, sin archivos ni copyright)
// y grabación desde el micrófono. Cada sonido se entrega como un File WAV para que siga el
// mismo camino que un audio subido (forma de onda, tramo, Opus).
(() => {
  const WAAS = (window.WAAS = window.WAAS || {});
  const log = (lvl, ev, data) => (WAAS.log ? WAAS.log(lvl, ev, data) : console.log(ev, data));
  const SR = 48000;

  // ------------------------------------------------------------ utilidades
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function noiseBuffer(ctx, secs, seed = 1) {
    const r = rng(seed);
    const b = ctx.createBuffer(1, Math.max(1, Math.round(secs * ctx.sampleRate)), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    return b;
  }

  // Envolvente ataque/caída sobre un GainNode.
  function env(g, t0, { a = 0.005, peak = 1, hold = 0, d = 0.3, end = 0.0001 } = {}) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    if (hold) g.gain.setValueAtTime(peak, t0 + a + hold);
    g.gain.exponentialRampToValueAtTime(end, t0 + a + hold + d);
  }

  function osc(ctx, type, freq, dest, t0, t1) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    o.connect(dest);
    o.start(t0);
    o.stop(t1);
    return o;
  }

  function gainTo(ctx, dest, v = 1) {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(dest);
    return g;
  }

  function filter(ctx, type, freq, q, dest) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  function noise(ctx, dest, t0, dur, seed) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer(ctx, dur, seed);
    s.connect(dest);
    s.start(t0);
    return s;
  }

  // Golpe de tambor: seno con caída de tono.
  function tom(ctx, dest, t0, f0, f1, d, vol = 0.9) {
    const g = gainTo(ctx, dest, 0);
    env(g, t0, { a: 0.002, peak: vol, d });
    const o = osc(ctx, "sine", f0, g, t0, t0 + d + 0.05);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + d);
  }

  function cymbal(ctx, dest, t0, d, vol = 0.5, seed = 7) {
    const g = gainTo(ctx, dest, 0);
    env(g, t0, { a: 0.003, peak: vol, d });
    noise(ctx, filter(ctx, "highpass", 6500, 0.7, g), t0, d + 0.05, seed);
  }

  // Nota tipo metal: sierra filtrada con brillo que se abre.
  function brass(ctx, dest, t0, freq, d, { vol = 0.35, vib = 0, bend = 0 } = {}) {
    const g = gainTo(ctx, dest, 0);
    env(g, t0, { a: 0.04, peak: vol, hold: Math.max(0, d - 0.12), d: 0.08 });
    const lp = filter(ctx, "lowpass", 600, 2, g);
    lp.frequency.setValueAtTime(500, t0);
    lp.frequency.linearRampToValueAtTime(2200, t0 + 0.08);
    lp.frequency.linearRampToValueAtTime(1200, t0 + d);
    for (const det of [-6, 6]) {
      const o = osc(ctx, "sawtooth", freq, lp, t0, t0 + d + 0.02);
      o.detune.value = det;
      if (bend) o.frequency.linearRampToValueAtTime(freq * bend, t0 + d);
      if (vib) {
        const l = ctx.createOscillator(); l.frequency.value = 5.5;
        const lg = ctx.createGain(); lg.gain.value = vib;
        l.connect(lg); lg.connect(o.frequency); l.start(t0 + 0.25); l.stop(t0 + d);
      }
    }
  }

  const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI -> Hz

  // ------------------------------------------------------------ catálogo
  // dur en segundos; build(ctx, out) programa el sonido sobre un OfflineAudioContext.
  const SOUNDS = [
    { id: "boing", nombre: "Boing", emoji: "🌀", dur: 1.1, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.005, peak: 0.8, d: 1.0 });
      const o = osc(ctx, "triangle", 180, g, 0, 1.1);
      o.frequency.setValueAtTime(110, 0); o.frequency.exponentialRampToValueAtTime(420, 0.08); o.frequency.exponentialRampToValueAtTime(240, 1.0);
      const l = ctx.createOscillator(); l.frequency.setValueAtTime(14, 0); l.frequency.linearRampToValueAtTime(7, 1.0);
      const lg = ctx.createGain(); lg.gain.setValueAtTime(90, 0); lg.gain.exponentialRampToValueAtTime(4, 1.0);
      l.connect(lg); lg.connect(o.frequency); l.start(0); l.stop(1.1);
    } },
    { id: "pedo", nombre: "Pedo", emoji: "💨", dur: 1.3, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.03, peak: 0.9, hold: 0.7, d: 0.45 });
      const lp = filter(ctx, "lowpass", 380, 6, g);
      const o = osc(ctx, "sawtooth", 70, lp, 0, 1.3);
      const r = rng(42);
      for (let t = 0; t < 1.2; t += 0.06) o.frequency.linearRampToValueAtTime(55 + r() * 45 - t * 15, t);
      const ng = gainTo(ctx, lp, 0.35); noise(ctx, ng, 0, 1.3, 3);
      const am = ctx.createOscillator(); am.frequency.value = 23; const amg = ctx.createGain(); amg.gain.value = 0.4;
      am.connect(amg); amg.connect(g.gain); am.start(0); am.stop(1.3);
    } },
    { id: "badumtss", nombre: "Ba dum tss", emoji: "🥁", dur: 1.9, build(ctx, out) {
      tom(ctx, out, 0.0, 220, 90, 0.22);
      tom(ctx, out, 0.28, 160, 70, 0.28);
      tom(ctx, out, 0.62, 60, 40, 0.3, 0.8);
      cymbal(ctx, out, 0.62, 1.25, 0.55);
    } },
    { id: "trombon", nombre: "Trombón triste", emoji: "🎺", dur: 2.6, build(ctx, out) {
      brass(ctx, out, 0.0, NOTE(55), 0.42);
      brass(ctx, out, 0.48, NOTE(54), 0.42);
      brass(ctx, out, 0.96, NOTE(53), 0.42);
      brass(ctx, out, 1.44, NOTE(52), 1.1, { vib: 6, bend: 0.94 });
    } },
    { id: "victoria", nombre: "Victoria", emoji: "🏆", dur: 1.8, build(ctx, out) {
      [60, 64, 67].forEach((n, i) => brass(ctx, out, i * 0.14, NOTE(n), 0.13, { vol: 0.3 }));
      brass(ctx, out, 0.42, NOTE(72), 1.25, { vol: 0.32, vib: 4 });
      brass(ctx, out, 0.42, NOTE(64), 1.25, { vol: 0.18 });
      cymbal(ctx, out, 0.42, 1.2, 0.3);
    } },
    { id: "suspenso", nombre: "Dun dun duuun", emoji: "😱", dur: 2.6, build(ctx, out) {
      const hit = (t, d, notes) => notes.forEach((n) => brass(ctx, out, t, NOTE(n), d, { vol: 0.22 }));
      hit(0, 0.32, [43, 50, 55]);
      hit(0.42, 0.32, [44, 51, 56]);
      hit(0.84, 1.7, [41, 48, 53, 56]);
      tom(ctx, out, 0.84, 70, 35, 1.2, 0.8);
    } },
    { id: "bocina", nombre: "Bocina", emoji: "📯", dur: 1.0, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.01, peak: 0.35, hold: 0.8, d: 0.08 });
      const lp = filter(ctx, "lowpass", 2500, 1, g);
      osc(ctx, "square", 415, lp, 0, 1.0); osc(ctx, "square", 523, lp, 0, 1.0);
    } },
    { id: "aplausos", nombre: "Aplausos", emoji: "👏", dur: 2.4, build(ctx, out) {
      const r = rng(9);
      const bp = filter(ctx, "bandpass", 1600, 0.8, out);
      for (let i = 0; i < 140; i++) {
        const t = r() * 2.0;
        const g = gainTo(ctx, bp, 0); env(g, t, { a: 0.001, peak: 0.25 + r() * 0.35, d: 0.03 + r() * 0.03 });
        noise(ctx, g, t, 0.08, 100 + i);
      }
    } },
    { id: "ding", nombre: "Ding", emoji: "🔔", dur: 1.6, build(ctx, out) {
      [[1, 0.5], [2.76, 0.25], [5.4, 0.12], [8.93, 0.06]].forEach(([m, v]) => {
        const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.002, peak: v, d: 1.5 / Math.sqrt(m) });
        osc(ctx, "sine", 880 * m, g, 0, 1.6);
      });
    } },
    { id: "error", nombre: "Error", emoji: "❌", dur: 0.9, build(ctx, out) {
      [0, 0.32].forEach((t, i) => {
        const g = gainTo(ctx, out, 0); env(g, t, { a: 0.005, peak: 0.35, hold: i ? 0.4 : 0.2, d: 0.05 });
        osc(ctx, "square", 140, filter(ctx, "lowpass", 1800, 1, g), t, t + 0.6);
      });
    } },
    { id: "laser", nombre: "Láser", emoji: "🔫", dur: 0.5, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.002, peak: 0.6, d: 0.45 });
      const o = osc(ctx, "square", 1800, filter(ctx, "lowpass", 4000, 1, g), 0, 0.5);
      o.frequency.exponentialRampToValueAtTime(120, 0.45);
    } },
    { id: "pop", nombre: "Pop", emoji: "🫧", dur: 0.35, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.001, peak: 0.9, d: 0.12 });
      const o = osc(ctx, "sine", 300, g, 0, 0.3);
      o.frequency.exponentialRampToValueAtTime(1100, 0.05);
    } },
    { id: "explosion", nombre: "Explosión", emoji: "💥", dur: 2.4, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.005, peak: 1, d: 2.2 });
      const lp = filter(ctx, "lowpass", 1200, 0.7, g);
      lp.frequency.setValueAtTime(3000, 0); lp.frequency.exponentialRampToValueAtTime(120, 2.0);
      noise(ctx, lp, 0, 2.4, 5);
      tom(ctx, out, 0, 90, 30, 1.2, 0.9);
    } },
    { id: "censura", nombre: "Pi (censura)", emoji: "🤬", dur: 1.0, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.005, peak: 0.45, hold: 0.9, d: 0.03 });
      osc(ctx, "sine", 1000, g, 0, 1.0);
    } },
    { id: "grillos", nombre: "Grillos", emoji: "🦗", dur: 3.0, build(ctx, out) {
      for (let c = 0; c < 5; c++) {
        const t0 = 0.15 + c * 0.6;
        for (let k = 0; k < 3; k++) {
          const t = t0 + k * 0.07;
          const g = gainTo(ctx, out, 0); env(g, t, { a: 0.005, peak: 0.18, d: 0.045 });
          const o = osc(ctx, "sine", 4400, g, t, t + 0.07);
          const am = ctx.createOscillator(); am.frequency.value = 180; const amg = ctx.createGain(); amg.gain.value = 0.6;
          am.connect(amg); amg.connect(g.gain); am.start(t); am.stop(t + 0.07);
          o.detune.value = c % 2 ? 30 : 0;
        }
      }
    } },
    { id: "redoble", nombre: "Redoble", emoji: "🎉", dur: 2.6, build(ctx, out) {
      const bp = filter(ctx, "bandpass", 2200, 0.6, out);
      for (let t = 0, i = 0; t < 1.6; t += 0.045, i++) {
        const g = gainTo(ctx, bp, 0); env(g, t, { a: 0.001, peak: 0.15 + 0.35 * (t / 1.6), d: 0.05 });
        noise(ctx, g, t, 0.07, 200 + i);
      }
      tom(ctx, out, 1.65, 120, 50, 0.4);
      cymbal(ctx, out, 1.65, 0.9, 0.6);
    } },
    { id: "sirena", nombre: "Sirena", emoji: "🚨", dur: 2.4, build(ctx, out) {
      const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.05, peak: 0.3, hold: 2.2, d: 0.1 });
      const o = osc(ctx, "sawtooth", 700, filter(ctx, "lowpass", 2500, 1, g), 0, 2.4);
      for (let t = 0; t < 2.4; t += 0.6) { o.frequency.linearRampToValueAtTime(1300, t + 0.3); o.frequency.linearRampToValueAtTime(700, t + 0.6); }
    } },
  ];

  // ------------------------------------------------------------ render y WAV
  function wavFile(pcm, name) {
    const n = pcm.length;
    const buf = new ArrayBuffer(44 + n * 2);
    const dv = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); str(8, "WAVE");
    str(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, "data"); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new File([buf], name, { type: "audio/wav" });
  }

  const rendered = new Map(); // id -> Promise<File>
  async function renderSound(id) {
    const s = SOUNDS.find((x) => x.id === id);
    if (!s) throw new Error("Sonido desconocido: " + id);
    if (!rendered.has(id)) {
      const p = (async () => {
        const ctx = new OfflineAudioContext(1, Math.round(s.dur * SR), SR);
        // Compresor suave para que todos suenen a un volumen parecido y no saturen.
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 4; comp.knee.value = 10;
        comp.connect(ctx.destination);
        s.build(ctx, comp);
        const pcm = (await ctx.startRendering()).getChannelData(0);
        let peak = 0;
        for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
        const k = peak > 0 ? 0.89 / peak : 1; // normalizar a -1 dBFS
        const f = Math.min(pcm.length >> 1, Math.round(0.004 * SR));
        for (let i = 0; i < pcm.length; i++) pcm[i] *= k;
        for (let i = 0; i < f; i++) pcm[pcm.length - 1 - i] *= i / f; // sin clic al final
        log("info", "sonido:generado", { id, duracion: s.dur, pico: +peak.toFixed(3) });
        return wavFile(pcm, "sonido-" + id + ".wav");
      })();
      p.catch(() => rendered.delete(id));
      rendered.set(id, p);
    }
    return rendered.get(id);
  }

  // ------------------------------------------------------------ micrófono
  const MAX_REC_S = 30;
  async function startRecording({ onTick, maxSeconds = MAX_REC_S } = {}) {
    if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error("Este navegador no permite grabar audio");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const t0 = performance.now();
    const timer = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      if (onTick) onTick(s);
      if (s >= maxSeconds && rec.state === "recording") rec.stop();
    }, 200);
    const done = new Promise((resolve, reject) => {
      rec.onstop = () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        const type = (rec.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunks, { type });
        if (!blob.size) return reject(new Error("La grabación quedó vacía"));
        const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, "");
        log("info", "grabacion:fin", { bytes: blob.size, tipo: type, segundos: +((performance.now() - t0) / 1000).toFixed(2) });
        resolve(new File([blob], "grabacion-" + stamp + (type.includes("ogg") ? ".ogg" : ".webm"), { type }));
      };
      rec.onerror = (e) => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); reject(e.error || new Error("Error grabando")); };
    });
    rec.start(250);
    log("info", "grabacion:inicio", { mime: rec.mimeType });
    return { stop: () => { if (rec.state === "recording") rec.stop(); }, done };
  }

  // Si está la biblioteca completa (126 sonidos en categorías), se usa esa; si no, la básica.
  const B = window.Biblioteca;
  WAAS.sounds = B
    ? { list: B.lista, categorias: B.categorias, render: B.render, startRecording, MAX_REC_S }
    : { list: SOUNDS.map(({ id, nombre, emoji, dur }) => ({ id, nombre, emoji, dur, cat: "memes" })), categorias: [{ id: "memes", nombre: "Sonidos" }], render: renderSound, startRecording, MAX_REC_S };
})();
