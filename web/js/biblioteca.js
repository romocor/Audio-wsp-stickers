// Biblioteca de sonidos para stickers: 100% sintetizados en el dispositivo con WebAudio.
// No hay grabaciones de terceros: los efectos, voces y animales se generan con osciladores,
// ruido y filtros; las melodías son obras de dominio público tocadas nota por nota.
// Cada sonido se entrega como un File WAV (mono, 48 kHz) listo para usar como cualquier audio.
(() => {
  const SR = 48000;

  // ================================================================ utilidades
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
  const noiseCache = new Map();
  function noiseBuffer(ctx, secs, seed = 1) {
    const key = seed + ":" + Math.round(secs * 100);
    if (noiseCache.has(key) && noiseCache.get(key).ctx === ctx) return noiseCache.get(key).b;
    const r = rng(seed);
    const b = ctx.createBuffer(1, Math.max(1, Math.round(secs * SR)), SR);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    noiseCache.set(key, { ctx, b });
    return b;
  }
  // Ruido "8 bits": muestra y retiene cada `hold` muestras (más hold = más grave).
  function crushedNoise(ctx, secs, seed, holdFrom, holdTo) {
    const r = rng(seed);
    const b = ctx.createBuffer(1, Math.round(secs * SR), SR);
    const d = b.getChannelData(0);
    let v = 0, c = 0;
    for (let i = 0; i < d.length; i++) {
      const hold = Math.max(1, Math.round(holdFrom + (holdTo - holdFrom) * (i / d.length)));
      if (c-- <= 0) { v = r() > 0.5 ? 1 : -1; c = hold; }
      d[i] = v;
    }
    return b;
  }
  function env(g, t0, { a = 0.005, peak = 1, hold = 0, d = 0.3, end = 0.0001 } = {}) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    if (hold) g.gain.setValueAtTime(Math.max(0.0002, peak), t0 + a + hold);
    g.gain.exponentialRampToValueAtTime(end, t0 + a + hold + d);
  }
  function gainTo(ctx, dest, v = 1) { const g = ctx.createGain(); g.gain.value = v; g.connect(dest); return g; }
  function osc(ctx, type, freq, dest, t0, t1) {
    const o = ctx.createOscillator();
    if (typeof type === "string") o.type = type; else o.setPeriodicWave(type);
    o.frequency.setValueAtTime(freq, t0);
    o.connect(dest); o.start(t0); o.stop(t1);
    return o;
  }
  function filter(ctx, type, freq, q, dest) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(dest);
    return f;
  }
  function noise(ctx, dest, t0, dur, seed = 1) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer(ctx, dur + 0.05, seed);
    s.connect(dest); s.start(t0, 0, dur + 0.05);
    return s;
  }
  function lfo(ctx, param, rate, depth, t0, t1) {
    const l = ctx.createOscillator(); l.frequency.value = rate;
    const g = ctx.createGain(); g.gain.value = depth;
    l.connect(g); g.connect(param); l.start(t0); l.stop(t1);
    return { l, g };
  }
  const pulseWaves = new Map();
  function pulse(ctx, duty) {
    const k = duty;
    if (pulseWaves.has(k) && pulseWaves.get(k).ctx === ctx) return pulseWaves.get(k).w;
    const n = 40, re = new Float32Array(n), im = new Float32Array(n);
    for (let i = 1; i < n; i++) im[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * duty);
    const w = ctx.createPeriodicWave(re, im);
    pulseWaves.set(k, { ctx, w });
    return w;
  }
  function reverb(ctx, dest, secs = 1.6, wet = 0.25, seed = 77) {
    const ir = ctx.createBuffer(1, Math.round(secs * SR), SR);
    const d = ir.getChannelData(0), r = rng(seed);
    for (let i = 0; i < d.length; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    const c = ctx.createConvolver(); c.buffer = ir;
    const input = ctx.createGain();
    input.connect(gainTo(ctx, dest, 1));
    input.connect(c); c.connect(gainTo(ctx, dest, wet));
    return input;
  }
  const NOTE_RE = /^([A-G])(#|b)?(-?\d)$/;
  function hz(name) {
    const m = NOTE_RE.exec(name);
    if (!m) throw new Error("Nota inválida: " + name);
    const s = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
    return 440 * Math.pow(2, ((+m[3] + 1) * 12 + s - 69) / 12);
  }
  // "E5:1 [C4,E4,G4]:2 R:.5" -> [{notes:[Hz], dur(beats)}]
  function parseSeq(s) {
    return s.trim().split(/\s+/).map((tok) => {
      const i = tok.lastIndexOf(":");
      const n = i > 0 ? tok.slice(0, i) : tok, dur = i > 0 ? +tok.slice(i + 1) : 1;
      if (n === "R") return { notes: [], dur };
      return { notes: n.replace(/[[\]]/g, "").split(",").map(hz), dur };
    });
  }
  const seqBeats = (s) => parseSeq(s).reduce((a, x) => a + x.dur, 0);

  // ================================================================ instrumentos
  function tom(ctx, dest, t0, f0, f1, d, vol = 0.9) {
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.002, peak: vol, d });
    const o = osc(ctx, "sine", f0, g, t0, t0 + d + 0.05);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + d);
  }
  function cymbal(ctx, dest, t0, d, vol = 0.5, seed = 7, cut = 6500) {
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.003, peak: vol, d });
    noise(ctx, filter(ctx, "highpass", cut, 0.7, g), t0, d + 0.05, seed);
  }
  function click(ctx, dest, t0, freq, vol = 0.6, d = 0.012, seed = 3) {
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.0008, peak: vol, d });
    noise(ctx, filter(ctx, "bandpass", freq, 3, g), t0, d + 0.02, seed);
  }
  function brass(ctx, dest, t0, freq, d, { vol = 0.35, vib = 0, bend = 0 } = {}) {
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.04, peak: vol, hold: Math.max(0, d - 0.12), d: 0.08 });
    const lp = filter(ctx, "lowpass", 600, 2, g);
    lp.frequency.setValueAtTime(500, t0);
    lp.frequency.linearRampToValueAtTime(Math.min(9000, freq * 6 + 900), t0 + 0.08);
    lp.frequency.linearRampToValueAtTime(Math.min(6000, freq * 3 + 600), t0 + d);
    for (const det of [-6, 6]) {
      const o = osc(ctx, "sawtooth", freq, lp, t0, t0 + d + 0.02);
      o.detune.value = det;
      if (bend) o.frequency.linearRampToValueAtTime(freq * bend, t0 + d);
      if (vib && d > 0.3) lfo(ctx, o.frequency, 5.5, vib * freq / 260, t0 + 0.25, t0 + d);
    }
  }
  function chip(ctx, dest, t0, f, d, { duty = 0.5, vol = 0.18, slideTo = 0, vib = 0 } = {}) {
    const g = gainTo(ctx, dest, 0);
    g.gain.setValueAtTime(vol, t0);
    g.gain.setValueAtTime(vol, t0 + Math.max(0.001, d - 0.02));
    g.gain.linearRampToValueAtTime(0.0001, t0 + d);
    const o = osc(ctx, pulse(ctx, duty), f, g, t0, t0 + d + 0.01);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + d);
    if (vib) lfo(ctx, o.frequency, 6, vib, t0 + 0.1, t0 + d);
    return o;
  }
  // Cuerda pulsada (Karplus-Strong).
  function pluck(ctx, dest, t0, f, d, vol = 0.6, bright = 0.5, seed = 5) {
    const len = Math.round((d + 0.5) * SR);
    const b = ctx.createBuffer(1, len, SR), y = b.getChannelData(0);
    const N = Math.max(2, Math.round(SR / f)), r = rng(seed + Math.round(f));
    for (let i = 0; i < N; i++) y[i] = r() * 2 - 1;
    const k = 0.5 * (0.996 - 0.002 * (f / 1000));
    for (let i = N; i < len; i++) y[i] = (bright * y[i - N] + (1 - bright) * 0.5 * (y[i - N] + y[i - N - 1 < 0 ? 0 : i - N - 1])) * (2 * k);
    const s = ctx.createBufferSource(); s.buffer = b;
    const g = gainTo(ctx, dest, vol);
    g.gain.setValueAtTime(vol, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.45);
    s.connect(filter(ctx, "lowpass", Math.min(12000, f * 8), 0.5, g));
    s.start(t0);
  }
  function bell(ctx, dest, t0, f, d = 1.5, vol = 0.3, partials = [[1, 1], [2.76, 0.5], [5.4, 0.25], [8.93, 0.12]]) {
    for (const [m, v] of partials) {
      const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.002, peak: vol * v, d: d / Math.sqrt(m) });
      osc(ctx, "sine", f * m, g, t0, t0 + d + 0.05);
    }
  }
  const CHURCH = [[0.5, 0.6], [1, 1], [1.19, 0.5], [1.5, 0.35], [2, 0.4], [2.5, 0.2], [3, 0.15]];
  function organ(ctx, dest, t0, f, d, vol = 0.12) {
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.02, peak: vol, hold: Math.max(0, d - 0.06), d: 0.06 });
    [[1, 1], [2, 0.6], [3, 0.35], [4, 0.25], [6, 0.12], [8, 0.08]].forEach(([m, v]) => osc(ctx, "sine", f * m, gainTo(ctx, g, v), t0, t0 + d + 0.1));
  }
  function strings(ctx, dest, t0, f, d, vol = 0.12, vib = 0.006) {
    const g = gainTo(ctx, dest, 0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.08, d / 3));
    g.gain.setValueAtTime(vol, t0 + Math.max(0.09, d - 0.05));
    g.gain.linearRampToValueAtTime(0.0001, t0 + d + 0.15);
    const lp = filter(ctx, "lowpass", Math.min(9000, f * 5 + 800), 0.8, g);
    for (const det of [-8, 0, 8]) {
      const o = osc(ctx, "sawtooth", f, lp, t0, t0 + d + 0.2);
      o.detune.value = det;
      if (vib && d > 0.25) lfo(ctx, o.frequency, 5.2, f * vib, t0 + 0.15, t0 + d + 0.2);
    }
  }
  function flute(ctx, dest, t0, f, d, vol = 0.3) {
    const g = gainTo(ctx, dest, 0);
    g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.04);
    g.gain.setValueAtTime(vol, t0 + Math.max(0.05, d - 0.04)); g.gain.linearRampToValueAtTime(0.0001, t0 + d + 0.05);
    const o = osc(ctx, "sine", f, g, t0, t0 + d + 0.1);
    osc(ctx, "sine", f * 2, gainTo(ctx, g, 0.15), t0, t0 + d + 0.1);
    if (d > 0.3) lfo(ctx, o.frequency, 5, f * 0.005, t0 + 0.2, t0 + d);
    noise(ctx, filter(ctx, "bandpass", f * 2, 4, gainTo(ctx, g, 0.08)), t0, d, 11);
  }
  function musicbox(ctx, dest, t0, f, d, vol = 0.35) {
    bell(ctx, dest, t0, f, Math.max(0.8, d * 1.5), vol, [[1, 1], [3, 0.25], [6.3, 0.06]]);
  }
  function bass(ctx, dest, t0, f, d, vol = 0.4) {
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.008, peak: vol, hold: Math.max(0, d * 0.6), d: d * 0.4 + 0.05 });
    osc(ctx, "triangle", f, g, t0, t0 + d + 0.1);
    osc(ctx, "sine", f / 2, gainTo(ctx, g, 0.5), t0, t0 + d + 0.1);
  }
  function piano(ctx, dest, t0, f, d, vol = 0.5) {
    pluck(ctx, dest, t0, f, d, vol * 0.7, 0.3);
    const g = gainTo(ctx, dest, 0); env(g, t0, { a: 0.003, peak: vol * 0.35, d: Math.min(2.5, d + 0.8) });
    osc(ctx, "triangle", f, g, t0, t0 + d + 1);
  }

  // Voz por formantes (diente de sierra a través de tres filtros pasabanda).
  const VOW = { a: [800, 1150, 2900], e: [450, 1900, 2600], i: [300, 2300, 3000], o: [480, 850, 2500], u: [330, 750, 2400], m: [280, 1100, 2400], n: [300, 1500, 2600] };
  function voice(ctx, dest, t, d, { f0 = 200, curve = null, vowels = [[0, "a"]], vol = 0.6, vib = 0, vibRate = 5.5, breath = 0.05, a = 0.03, r = 0.08, seed = 21, detune = 0 } = {}) {
    const g = gainTo(ctx, dest, 0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.setValueAtTime(vol, t + Math.max(a, d - r));
    g.gain.linearRampToValueAtTime(0.0001, t + d);
    const src = ctx.createOscillator(); src.type = "sawtooth"; src.detune.value = detune;
    src.frequency.setValueAtTime(f0, t);
    if (curve) for (const [fr, f] of curve) src.frequency.linearRampToValueAtTime(f, t + fr * d);
    if (vib) lfo(ctx, src.frequency, vibRate, vib, t, t + d);
    const sum = gainTo(ctx, g, 3);
    const bws = [90, 120, 180], amps = [1, 0.55, 0.3];
    const bps = [0, 1, 2].map((k) => {
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass";
      const F = VOW[vowels[0][1]][k]; bp.frequency.setValueAtTime(F, t); bp.Q.value = F / bws[k];
      bp.connect(gainTo(ctx, sum, amps[k]));
      for (const [fr, v] of vowels.slice(1)) bp.frequency.linearRampToValueAtTime(VOW[v][k], t + fr * d);
      src.connect(bp);
      return bp;
    });
    if (breath) { const ng = gainTo(ctx, bps[1], breath); noise(ctx, ng, t, d, seed); noise(ctx, gainTo(ctx, bps[2], breath), t, d, seed + 1); }
    src.start(t); src.stop(t + d + 0.05);
  }
  function crowd(ctx, dest, t, d, n, opts) {
    const r = rng(opts.seed || 99);
    for (let i = 0; i < n; i++) {
      const f0 = opts.fMin + r() * (opts.fMax - opts.fMin);
      const st = t + r() * (opts.spread || 0.15);
      const curve = opts.shape ? opts.shape.map(([fr, k]) => [fr, f0 * k]) : null;
      voice(ctx, dest, st, d - (st - t), { f0, curve, vowels: opts.vowels, vol: (opts.vol || 0.5) / Math.sqrt(n), vib: f0 * 0.02, vibRate: 4 + r() * 3, breath: 0.08, a: 0.15, r: 0.3, seed: 300 + i, detune: (r() - 0.5) * 30 });
    }
  }

  const INSTR = {
    chip: (c, d, t, f, l, v) => chip(c, d, t, f, l, { vol: 0.16 * v }),
    chip25: (c, d, t, f, l, v) => chip(c, d, t, f, l, { duty: 0.25, vol: 0.16 * v }),
    tri: (c, d, t, f, l, v) => { const g = gainTo(c, d, 0); env(g, t, { a: 0.005, peak: 0.35 * v, hold: Math.max(0, l - 0.03), d: 0.03 }); osc(c, "triangle", f, g, t, t + l + 0.05); },
    pluck: (c, d, t, f, l, v) => pluck(c, d, t, f, l, 0.6 * v),
    piano: (c, d, t, f, l, v) => piano(c, d, t, f, l, 0.5 * v),
    bell: (c, d, t, f, l, v) => bell(c, d, t, f, Math.max(1, l * 2), 0.3 * v),
    musicbox: (c, d, t, f, l, v) => musicbox(c, d, t, f, l, 0.35 * v),
    brass: (c, d, t, f, l, v) => brass(c, d, t, f, l, { vol: 0.3 * v, vib: l > 0.5 ? 5 : 0 }),
    organ: (c, d, t, f, l, v) => organ(c, d, t, f, l, 0.12 * v),
    strings: (c, d, t, f, l, v) => strings(c, d, t, f, l, 0.12 * v),
    flute: (c, d, t, f, l, v) => flute(c, d, t, f, l, 0.3 * v),
    bass: (c, d, t, f, l, v) => bass(c, d, t, f, l, 0.45 * v),
    choir: (c, d, t, f, l, v) => [0, 1, 2].forEach((k) => voice(c, d, t, l + 0.05, { f0: f, vowels: [[0, "o"]], vol: 0.35 * v, vib: f * 0.012, a: 0.08, r: 0.1, seed: 40 + k, detune: (k - 1) * 9 })),
    timpani: (c, d, t, f, l, v) => tom(c, d, t, f, f * 0.92, Math.max(0.4, l), 0.9 * v),
  };
  // Toca una secuencia; devuelve el instante final.
  function play(ctx, dest, t0, bpm, seq, inst, { vol = 1, legato = 0.92 } = {}) {
    const b = 60 / bpm;
    let t = t0;
    for (const x of parseSeq(seq)) {
      const d = x.dur * b;
      for (const f of x.notes) INSTR[inst](ctx, dest, t, f, d * legato, vol);
      t += d;
    }
    return t;
  }

  // ================================================================ catálogo
  const CATS = [
    ["memes", "😂 Memes"], ["dibujos", "🎨 Dibujos animados"], ["juego", "🎮 Videojuegos"], ["alertas", "🚨 Alertas"],
    ["fanfarria", "🥁 Fanfarrias y percusión"], ["animales", "🐾 Animales"], ["ambiente", "🌧️ Ambiente"], ["musica", "🎼 Música clásica y popular (dominio público)"],
  ];
  const S = [];
  const add = (cat, id, nombre, emoji, dur, build) => S.push({ cat, id, nombre, emoji, dur, build });
  // Canción: melodía + acompañamiento opcional, con reverberación.
  function song(id, nombre, emoji, bpm, mel, inst, { acc = null, accInst = "bass", vol = 1, accVol = 0.8, wet = 0.22, tail = 1, nota = "" } = {}) {
    const dur = Math.min(10, (seqBeats(mel) * 60) / bpm + tail);
    S.push({ cat: "musica", id, nombre, emoji, dur, nota, build(ctx, out) {
      const rv = reverb(ctx, out, 1.8, wet);
      play(ctx, rv, 0.05, bpm, mel, inst, { vol });
      if (acc) play(ctx, rv, 0.05, bpm, acc, accInst, { vol: accVol });
    } });
  }

  // ---------------------------------------------------------------- memes
  add("memes", "boing", "Boing", "🌀", 1.1, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.005, peak: 0.8, d: 1.0 });
    const o = osc(ctx, "triangle", 110, g, 0, 1.1);
    o.frequency.exponentialRampToValueAtTime(420, 0.08); o.frequency.exponentialRampToValueAtTime(240, 1.0);
    const l = ctx.createOscillator(); l.frequency.setValueAtTime(14, 0); l.frequency.linearRampToValueAtTime(7, 1.0);
    const lg = ctx.createGain(); lg.gain.setValueAtTime(90, 0); lg.gain.exponentialRampToValueAtTime(4, 1.0);
    l.connect(lg); lg.connect(o.frequency); l.start(0); l.stop(1.1);
  });
  function fart(ctx, out, dur, seed, base) {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.03, peak: 0.9, hold: dur - 0.5, d: 0.45 });
    const lp = filter(ctx, "lowpass", 380, 6, g);
    const o = osc(ctx, "sawtooth", base, lp, 0, dur);
    const r = rng(seed);
    for (let t = 0; t < dur - 0.1; t += 0.06) o.frequency.linearRampToValueAtTime(Math.max(30, base * 0.8 + r() * base * 0.6 - t * 12), t);
    noise(ctx, gainTo(ctx, lp, 0.35), 0, dur, seed + 1);
    const am = ctx.createOscillator(); am.frequency.value = 23;
    for (let t = 0; t < dur; t += 0.3) am.frequency.setValueAtTime(15 + r() * 20, t);
    const amg = ctx.createGain(); amg.gain.value = 0.4; am.connect(amg); amg.connect(g.gain); am.start(0); am.stop(dur);
  }
  add("memes", "pedo", "Pedo", "💨", 1.3, (ctx, out) => fart(ctx, out, 1.3, 42, 70));
  add("memes", "pedo-largo", "Pedo épico", "🌪️", 2.6, (ctx, out) => fart(ctx, out, 2.6, 7, 85));
  add("memes", "badumtss", "Ba dum tss", "🥁", 1.9, (ctx, out) => {
    tom(ctx, out, 0.0, 220, 90, 0.22); tom(ctx, out, 0.28, 160, 70, 0.28); tom(ctx, out, 0.62, 60, 40, 0.3, 0.8);
    cymbal(ctx, out, 0.62, 1.25, 0.55);
  });
  add("memes", "trombon", "Trombón triste", "🎺", 2.6, (ctx, out) => {
    [55, 54, 53].forEach((n, i) => brass(ctx, out, i * 0.48, 440 * Math.pow(2, (n - 69) / 12), 0.42));
    brass(ctx, out, 1.44, 440 * Math.pow(2, (52 - 69) / 12), 1.1, { vib: 6, bend: 0.94 });
  });
  add("memes", "suspenso", "Dun dun duuun", "😱", 2.6, (ctx, out) => {
    const hit = (t, d, ns) => ns.forEach((n) => brass(ctx, out, t, hz(n), d, { vol: 0.22 }));
    hit(0, 0.32, ["G2", "D3", "G3"]); hit(0.42, 0.32, ["Ab2", "Eb3", "Ab3"]); hit(0.84, 1.7, ["F2", "C3", "F3", "Ab3"]);
    tom(ctx, out, 0.84, 70, 35, 1.2, 0.8);
  });
  add("memes", "grillos", "Grillos (silencio incómodo)", "🦗", 3.0, (ctx, out) => {
    for (let c = 0; c < 5; c++) for (let k = 0; k < 3; k++) {
      const t = 0.15 + c * 0.6 + k * 0.07;
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.005, peak: 0.18, d: 0.045 });
      const o = osc(ctx, "sine", 4400, g, t, t + 0.07); o.detune.value = c % 2 ? 30 : 0;
      lfo(ctx, g.gain, 180, 0.6 * 0.18, t, t + 0.07);
    }
  });
  add("memes", "buzzer", "Respuesta incorrecta", "🙅", 1.3, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.01, peak: 0.5, hold: 1.0, d: 0.15 });
    const lp = filter(ctx, "lowpass", 1600, 1, g);
    osc(ctx, "sawtooth", 110, lp, 0, 1.3); osc(ctx, "sawtooth", 116.5, lp, 0, 1.3); osc(ctx, "square", 55, gainTo(ctx, lp, 0.4), 0, 1.3);
  });
  add("memes", "censura", "Pi (censura)", "🤬", 1.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.005, peak: 0.45, hold: 0.9, d: 0.03 });
    osc(ctx, "sine", 1000, g, 0, 1.0);
  });
  function laugh(ctx, out, t0, n, f0, step, fall, vowel = "a", vol = 0.8) {
    for (let k = 0; k < n; k++) {
      const t = t0 + k * step, f = f0 * Math.pow(fall, k);
      const h = gainTo(ctx, out, 0); env(h, t, { a: 0.005, peak: 0.25 * vol, d: 0.05 });
      noise(ctx, filter(ctx, "bandpass", 1600, 1.2, h), t, 0.06, 60 + k);
      voice(ctx, out, t + 0.035, step * 0.62, { f0: f, curve: [[1, f * 0.9]], vowels: [[0, vowel]], vol, breath: 0.25, a: 0.015, r: 0.05, seed: 80 + k });
    }
  }
  add("memes", "risa", "Ja ja ja", "🤣", 1.6, (ctx, out) => laugh(ctx, out, 0.02, 6, 260, 0.24, 0.96));
  add("memes", "risa-malvada", "Risa malvada", "😈", 2.6, (ctx, out) => {
    const rv = reverb(ctx, out, 1.5, 0.3);
    voice(ctx, rv, 0.02, 0.5, { f0: 110, curve: [[1, 125]], vowels: [[0, "m"], [0.25, "u"], [0.7, "a"]], vol: 0.8 });
    laugh(ctx, rv, 0.55, 7, 135, 0.26, 0.97);
  });
  add("memes", "abucheo", "Abucheo (buuu)", "👎", 2.8, (ctx, out) => crowd(ctx, out, 0, 2.8, 18, { fMin: 95, fMax: 190, vowels: [[0, "u"]], shape: [[0.5, 1.03], [1, 0.9]], vol: 1.2 }));
  add("memes", "oooh", "Ooooh (público)", "😮", 2.4, (ctx, out) => crowd(ctx, out, 0, 2.4, 18, { fMin: 140, fMax: 320, vowels: [[0, "u"], [0.3, "o"]], shape: [[0.4, 1.25], [1, 0.95]], vol: 1.2 }));
  add("memes", "aww", "Awww (ternura)", "🥺", 2.2, (ctx, out) => crowd(ctx, out, 0, 2.2, 16, { fMin: 180, fMax: 360, vowels: [[0, "a"], [0.6, "o"]], shape: [[0.25, 1.15], [1, 0.75]], vol: 1.2 }));
  add("memes", "wow", "Wow", "🤩", 1.1, (ctx, out) => voice(ctx, out, 0.02, 1.0, { f0: 150, curve: [[0.45, 240], [1, 190]], vowels: [[0, "u"], [0.3, "a"], [0.75, "o"], [1, "u"]], vol: 0.8, vib: 3 }));
  add("memes", "ehh", "¿Ehhh?", "🤨", 0.9, (ctx, out) => voice(ctx, out, 0.02, 0.85, { f0: 150, curve: [[0.3, 150], [1, 290]], vowels: [[0, "e"]], vol: 0.8 }));
  function slideWhistle(ctx, out, t, d, f0, f1) {
    const g = gainTo(ctx, out, 0); env(g, t, { a: 0.03, peak: 0.45, hold: d - 0.1, d: 0.07 });
    const o = osc(ctx, "sine", f0, g, t, t + d + 0.05); o.frequency.exponentialRampToValueAtTime(f1, t + d);
    lfo(ctx, o.frequency, 6, 12, t, t + d);
    noise(ctx, filter(ctx, "bandpass", 2500, 2, gainTo(ctx, g, 0.05)), t, d, 9);
  }
  add("memes", "silbato-sube", "Silbato que sube", "⬆️", 1.0, (ctx, out) => slideWhistle(ctx, out, 0, 0.9, 400, 2000));
  add("memes", "silbato-baja", "Silbato que baja", "⬇️", 1.1, (ctx, out) => slideWhistle(ctx, out, 0, 1.0, 2000, 350));
  add("memes", "caida", "Caída… ¡pum!", "🫠", 2.3, (ctx, out) => {
    slideWhistle(ctx, out, 0, 1.3, 1800, 250);
    tom(ctx, out, 1.35, 90, 30, 0.8, 1);
    const g = gainTo(ctx, out, 0); env(g, 1.35, { a: 0.003, peak: 0.6, d: 0.6 });
    noise(ctx, filter(ctx, "lowpass", 900, 0.7, g), 1.35, 0.7, 13);
  });
  add("memes", "violin-triste", "Violín triste", "🎻", 4.2, (ctx, out) => {
    const rv = reverb(ctx, out, 2.2, 0.35);
    const b = 60 / 66;
    let t = 0.05;
    for (const [n, d] of [["A4", 1], ["G4", 0.5], ["F4", 0.5], ["E4", 1], ["D4", 0.5], ["C#4", 0.5], ["D4", 1.6]]) { strings(ctx, rv, t, hz(n), d * b * 0.97, 0.16, 0.012); t += d * b; }
  });

  // ---------------------------------------------------------------- dibujos animados
  function popAt(ctx, out, t, f, vol = 0.9) {
    const g = gainTo(ctx, out, 0); env(g, t, { a: 0.001, peak: vol, d: 0.1 });
    const o = osc(ctx, "sine", f, g, t, t + 0.15); o.frequency.exponentialRampToValueAtTime(f * 3.5, t + 0.05);
  }
  add("dibujos", "pop", "Pop", "🫧", 0.35, (ctx, out) => popAt(ctx, out, 0.01, 300));
  add("dibujos", "burbujas", "Burbujas", "🫧", 1.8, (ctx, out) => { const r = rng(5); for (let i = 0; i < 12; i++) popAt(ctx, out, r() * 1.5, 250 + r() * 500, 0.4 + r() * 0.5); });
  function swoosh(ctx, out, t, d, f0, f1, vol = 0.7, seed = 4) {
    const g = gainTo(ctx, out, 0); env(g, t, { a: d * 0.4, peak: vol, d: d * 0.6 });
    const bp = filter(ctx, "bandpass", f0, 1.5, g);
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + d);
    noise(ctx, bp, t, d, seed);
  }
  add("dibujos", "zas", "Zas (movimiento rápido)", "💨", 0.5, (ctx, out) => swoosh(ctx, out, 0, 0.35, 500, 4500));
  add("dibujos", "golpe", "Puñetazo", "👊", 0.5, (ctx, out) => {
    tom(ctx, out, 0, 150, 50, 0.2, 1);
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.001, peak: 0.8, d: 0.08 });
    noise(ctx, filter(ctx, "lowpass", 2500, 0.7, g), 0, 0.1, 15);
    swoosh(ctx, out, 0, 0.12, 3000, 800, 0.3, 16);
  });
  add("dibujos", "bofetada", "Cachetada", "🖐️", 0.6, (ctx, out) => {
    const rv = reverb(ctx, out, 0.5, 0.2);
    const g = gainTo(ctx, rv, 0); env(g, 0, { a: 0.0008, peak: 1, d: 0.09 });
    noise(ctx, filter(ctx, "highpass", 900, 0.7, g), 0, 0.12, 17);
    const g2 = gainTo(ctx, rv, 0); env(g2, 0, { a: 0.0008, peak: 0.6, d: 0.05 });
    noise(ctx, filter(ctx, "bandpass", 2500, 2, g2), 0, 0.08, 18);
  });
  add("dibujos", "bonk", "Bonk (coscorrón)", "🔨", 0.5, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.001, peak: 0.8, d: 0.25 });
    const o = osc(ctx, "sine", 800, g, 0, 0.4); o.frequency.exponentialRampToValueAtTime(420, 0.15);
    osc(ctx, "triangle", 1600, gainTo(ctx, g, 0.3), 0, 0.4).frequency.exponentialRampToValueAtTime(900, 0.12);
    tom(ctx, out, 0, 200, 90, 0.1, 0.5);
  });
  add("dibujos", "resorte", "Resorte (doing)", "🪀", 1.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.003, peak: 0.7, d: 0.9 });
    const o = osc(ctx, "triangle", 320, g, 0, 1.0);
    const l = ctx.createOscillator(); l.frequency.value = 28;
    const lg = ctx.createGain(); lg.gain.setValueAtTime(160, 0); lg.gain.exponentialRampToValueAtTime(3, 0.9);
    l.connect(lg); lg.connect(o.frequency); l.start(0); l.stop(1.0);
  });
  add("dibujos", "plop", "Plop (al agua)", "💧", 0.6, (ctx, out) => {
    popAt(ctx, out, 0.01, 350, 0.8);
    const g = gainTo(ctx, out, 0); env(g, 0.05, { a: 0.002, peak: 0.25, d: 0.3 });
    noise(ctx, filter(ctx, "lowpass", 1200, 0.7, g), 0.05, 0.35, 19);
  });
  add("dibujos", "gotita", "Gotita", "💦", 0.35, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.001, peak: 0.7, d: 0.08 });
    const o = osc(ctx, "sine", 1300, g, 0, 0.2); o.frequency.exponentialRampToValueAtTime(3000, 0.05);
  });
  add("dibujos", "magia", "Magia ✨", "🪄", 1.8, (ctx, out) => {
    const rv = reverb(ctx, out, 1.5, 0.4), r = rng(3);
    const notes = ["C6", "D6", "E6", "G6", "A6", "C7", "D7", "E7", "G7"].map(hz);
    for (let i = 0; i < 24; i++) bell(ctx, rv, (i / 24) * 0.9 + r() * 0.05, notes[Math.min(8, Math.floor((i / 24) * 9 + r() * 2))], 0.6, 0.12);
  });
  add("dibujos", "teletransporte", "Teletransporte", "🌀", 1.0, (ctx, out) => {
    const rv = reverb(ctx, out, 1.0, 0.3);
    const g = gainTo(ctx, rv, 0); env(g, 0, { a: 0.02, peak: 0.25, hold: 0.55, d: 0.3 });
    const o = osc(ctx, pulse(ctx, 0.3), 200, g, 0, 1.0); o.frequency.exponentialRampToValueAtTime(2400, 0.8);
    lfo(ctx, g.gain, 28, 0.15, 0, 0.9);
  });
  add("dibujos", "rebote", "Pelota que rebota", "⚽", 2.2, (ctx, out) => {
    let t = 0, gap = 0.42, v = 0.9;
    while (gap > 0.04 && t < 2.0) { tom(ctx, out, t, 260, 160, 0.12, v); click(ctx, out, t, 1800, v * 0.3); t += gap; gap *= 0.78; v *= 0.85; }
  });
  add("dibujos", "bocina-payaso", "Bocina de payaso", "🤡", 1.0, (ctx, out) => {
    [0, 0.45].forEach((t, i) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.02, peak: 0.6, hold: 0.22, d: 0.08 });
      const bp = filter(ctx, "bandpass", 900, 1.5, g);
      const o = osc(ctx, "sawtooth", i ? 300 : 330, bp, t, t + 0.35); o.frequency.linearRampToValueAtTime(i ? 270 : 300, t + 0.3);
      osc(ctx, "sawtooth", i ? 451 : 496, bp, t, t + 0.35);
    });
  });
  add("dibujos", "silbato-arbitro", "Silbato de árbitro", "🟨", 1.6, (ctx, out) => {
    [[0, 0.18], [0.3, 0.18], [0.6, 0.85]].forEach(([t, d]) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.01, peak: 0.35, hold: d, d: 0.04 });
      const o = osc(ctx, "sine", 2900, g, t, t + d + 0.06); lfo(ctx, o.frequency, 38, 160, t, t + d + 0.06);
      noise(ctx, filter(ctx, "bandpass", 3000, 3, gainTo(ctx, g, 0.15)), t, d, 23);
    });
  });
  add("dibujos", "salir-corriendo", "Salir corriendo", "🏃", 1.4, (ctx, out) => {
    for (let i = 0; i < 12; i++) click(ctx, out, i * 0.065, i % 2 ? 900 : 1300, 0.7, 0.02, 30 + i);
    swoosh(ctx, out, 0.75, 0.55, 600, 5000, 0.8, 31);
  });
  add("dibujos", "idea", "¡Idea! (foco)", "💡", 1.3, (ctx, out) => {
    const rv = reverb(ctx, out, 1.2, 0.3);
    ["C6", "E6", "G6", "C7"].forEach((n, i) => bell(ctx, rv, i * 0.06, hz(n), 0.4, 0.15));
    bell(ctx, rv, 0.3, hz("E7"), 1.0, 0.3);
  });

  // ---------------------------------------------------------------- videojuegos
  add("juego", "moneda", "Moneda", "🪙", 0.5, (ctx, out) => { chip(ctx, out, 0, hz("B5"), 0.07); const g = gainTo(ctx, out, 0); env(g, 0.07, { a: 0.002, peak: 0.22, d: 0.35 }); osc(ctx, pulse(ctx, 0.5), hz("E6"), g, 0.07, 0.5); });
  add("juego", "salto", "Salto", "🦘", 0.3, (ctx, out) => chip(ctx, out, 0, 220, 0.22, { duty: 0.25, slideTo: 760 }));
  add("juego", "power-up", "Power-up", "⭐", 0.8, (ctx, out) => ["C5", "E5", "G5", "C6", "E6", "G6", "C7", "E7"].forEach((n, i) => { chip(ctx, out, i * 0.07, hz(n), 0.07, { duty: 0.25 }); chip(ctx, out, i * 0.07 + 0.035, hz(n) * 1.5, 0.035, { vol: 0.08 }); }));
  add("juego", "power-down", "Power-down", "🔻", 1.0, (ctx, out) => ["G5", "F#5", "F5", "E5", "D#5", "D5", "C#5", "C5", "B4", "A#4", "A4", "G#4"].forEach((n, i) => chip(ctx, out, i * 0.075, hz(n), 0.075, { slideTo: hz(n) * 0.9 })));
  add("juego", "vida-extra", "Vida extra", "💚", 0.8, (ctx, out) => ["C6", "E6", "G6", "C7", "G6", "C7"].forEach((n, i) => chip(ctx, out, i * 0.1, hz(n), i === 5 ? 0.25 : 0.09, { duty: 0.25 })));
  add("juego", "game-over", "Game over", "💀", 3.0, (ctx, out) => { const t = play(ctx, out, 0.02, 140, "G4:.5 E4:.5 C4:.5 R:.25 Eb4:1 D4:.5 C#4:.5 C4:2", "chip"); play(ctx, out, 0.02, 140, "C3:1.5 R:.25 Ab2:1 G2:1 C2:2", "tri"); return t; });
  add("juego", "nivel-completo", "Nivel completado", "🏁", 2.0, (ctx, out) => { play(ctx, out, 0.02, 160, "C5:.5 E5:.5 G5:.5 C6:1 R:.5 G5:.5 C6:2", "chip25"); play(ctx, out, 0.02, 160, "C3:1.5 G3:1.5 C4:2.5", "tri"); });
  add("juego", "laser", "Láser", "🔫", 0.5, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.002, peak: 0.6, d: 0.45 });
    osc(ctx, "square", 1800, filter(ctx, "lowpass", 4000, 1, g), 0, 0.5).frequency.exponentialRampToValueAtTime(120, 0.45);
  });
  add("juego", "explosion-8bit", "Explosión 8 bits", "💥", 1.3, (ctx, out) => {
    const s = ctx.createBufferSource(); s.buffer = crushedNoise(ctx, 1.3, 8, 6, 60);
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.002, peak: 0.6, d: 1.2 }); s.connect(g); s.start(0);
  });
  add("juego", "disparo", "Disparo", "🎯", 0.4, (ctx, out) => {
    const s = ctx.createBufferSource(); s.buffer = crushedNoise(ctx, 0.3, 9, 2, 14);
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.001, peak: 0.45, d: 0.25 }); s.connect(g); s.start(0);
    chip(ctx, out, 0, 900, 0.18, { slideTo: 90, vol: 0.15 });
  });
  add("juego", "seleccion", "Seleccionar (menú)", "🔘", 0.25, (ctx, out) => { chip(ctx, out, 0, 1000, 0.05, { duty: 0.25 }); chip(ctx, out, 0.06, 1500, 0.08, { duty: 0.25 }); });
  add("juego", "golpe-8bit", "Daño recibido", "🤕", 0.5, (ctx, out) => {
    chip(ctx, out, 0, 420, 0.3, { slideTo: 110, vol: 0.2 });
    const s = ctx.createBufferSource(); s.buffer = crushedNoise(ctx, 0.25, 10, 4, 8);
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.001, peak: 0.3, d: 0.2 }); s.connect(g); s.start(0);
  });
  add("juego", "alarma-8bit", "Alarma 8 bits", "⚠️", 1.3, (ctx, out) => { for (let i = 0; i < 8; i++) chip(ctx, out, i * 0.15, i % 2 ? 660 : 880, 0.14); });
  add("juego", "tesoro", "¡Tesoro encontrado!", "💎", 1.6, (ctx, out) => {
    ["G5", "A5", "B5", "C6", "D6", "E6", "F#6"].forEach((n, i) => chip(ctx, out, i * 0.06, hz(n), 0.06, { duty: 0.25 }));
    chip(ctx, out, 0.42, hz("G6"), 0.9, { duty: 0.5, vib: 25 });
    play(ctx, out, 0.42, 120, "G4:1.8", "tri");
  });
  add("juego", "escalera", "Subiendo de nivel", "🪜", 0.9, (ctx, out) => ["C5", "D5", "E5", "F5", "G5", "A5", "B5", "C6", "D6", "E6", "F6", "G6", "C7"].forEach((n, i) => chip(ctx, out, i * 0.055, hz(n), i === 12 ? 0.2 : 0.05)));

  // ---------------------------------------------------------------- alertas
  add("alertas", "sirena", "Sirena de policía", "🚓", 2.4, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.05, peak: 0.3, hold: 2.2, d: 0.1 });
    const o = osc(ctx, "sawtooth", 700, filter(ctx, "lowpass", 2500, 1, g), 0, 2.4);
    for (let t = 0; t < 2.4; t += 0.6) { o.frequency.linearRampToValueAtTime(1300, t + 0.3); o.frequency.linearRampToValueAtTime(700, t + 0.6); }
  });
  add("alertas", "ambulancia", "Ambulancia", "🚑", 2.8, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.02, peak: 0.3, hold: 2.6, d: 0.1 });
    const o = osc(ctx, "triangle", 960, g, 0, 2.8);
    osc(ctx, "square", 960, gainTo(ctx, filter(ctx, "lowpass", 2000, 1, g), 0.15), 0, 2.8);
    for (let i = 0; i < 6; i++) o.frequency.setValueAtTime(i % 2 ? 770 : 960, i * 0.45);
  });
  add("alertas", "despertador", "Despertador", "⏰", 2.6, (ctx, out) => {
    for (let k = 0; k < 4; k++) {
      const t = k * 0.65;
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.003, peak: 0.35, hold: 0.42, d: 0.06 });
      osc(ctx, "sine", 2100, g, t, t + 0.55); osc(ctx, "sine", 2950, gainTo(ctx, g, 0.6), t, t + 0.55);
      lfo(ctx, g.gain, 18, 0.3, t, t + 0.5);
    }
  });
  add("alertas", "timbre", "Timbre (ding dong)", "🔔", 2.0, (ctx, out) => { const rv = reverb(ctx, out, 1.2, 0.25); bell(ctx, rv, 0, hz("E5"), 1.4, 0.35); bell(ctx, rv, 0.55, hz("C5"), 1.6, 0.35); });
  add("alertas", "telefono", "Teléfono sonando", "☎️", 3.8, (ctx, out) => {
    [0, 2.1].forEach((t) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.01, peak: 0.3, hold: 1.4, d: 0.05 });
      osc(ctx, "sine", 440, g, t, t + 1.5); osc(ctx, "sine", 480, g, t, t + 1.5);
      lfo(ctx, g.gain, 20, 0.28, t, t + 1.5);
    });
  });
  add("alertas", "campana-escuela", "Campana de colegio", "🏫", 2.6, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.01, peak: 0.3, hold: 2.2, d: 0.35 });
    [[1, 1], [2.1, 0.5], [3.6, 0.3]].forEach(([m, v]) => osc(ctx, "sine", 1150 * m, gainTo(ctx, g, v), 0, 2.6));
    lfo(ctx, g.gain, 24, 0.25, 0, 2.3);
  });
  add("alertas", "notificacion", "Notificación", "📲", 1.0, (ctx, out) => { bell(ctx, out, 0, hz("E6"), 0.6, 0.3); bell(ctx, out, 0.12, hz("B6"), 0.8, 0.3); });
  add("alertas", "correcto", "Correcto", "✅", 1.0, (ctx, out) => { const rv = reverb(ctx, out, 1, 0.2); bell(ctx, rv, 0, hz("C6"), 0.5, 0.3); bell(ctx, rv, 0.13, hz("G6"), 0.9, 0.35); });
  add("alertas", "incorrecto", "Incorrecto", "❌", 0.9, (ctx, out) => {
    [0, 0.32].forEach((t, i) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.005, peak: 0.35, hold: i ? 0.4 : 0.2, d: 0.05 });
      osc(ctx, "square", 140, filter(ctx, "lowpass", 1800, 1, g), t, t + 0.6);
    });
  });
  add("alertas", "cuenta-regresiva", "Cuenta regresiva", "⏱️", 3.0, (ctx, out) => {
    [0, 0.7, 1.4].forEach((t) => { const g = gainTo(ctx, out, 0); env(g, t, { a: 0.003, peak: 0.4, hold: 0.12, d: 0.03 }); osc(ctx, "sine", 880, g, t, t + 0.2); });
    const g = gainTo(ctx, out, 0); env(g, 2.1, { a: 0.003, peak: 0.45, hold: 0.7, d: 0.1 }); osc(ctx, "sine", 1760, g, 2.1, 2.95);
  });
  add("alertas", "sonar", "Sonar", "📡", 2.4, (ctx, out) => {
    [[0, 0.4], [0.7, 0.18], [1.4, 0.08]].forEach(([t, v]) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.003, peak: v, d: 0.9 });
      osc(ctx, "sine", 1250, g, t, t + 1.0);
    });
  });
  add("alertas", "alarma-nuclear", "Alarma de emergencia", "☢️", 3.0, (ctx, out) => {
    [0, 1.5].forEach((t) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.05, peak: 0.3, hold: 1.2, d: 0.15 });
      const o = osc(ctx, "sawtooth", 380, filter(ctx, "lowpass", 2200, 1, g), t, t + 1.45);
      o.frequency.linearRampToValueAtTime(920, t + 1.25);
    });
  });
  add("alertas", "bocina", "Bocina de carro", "📯", 1.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.01, peak: 0.35, hold: 0.8, d: 0.08 });
    const lp = filter(ctx, "lowpass", 2500, 1, g);
    osc(ctx, "square", 415, lp, 0, 1.0); osc(ctx, "square", 523, lp, 0, 1.0);
  });

  // ---------------------------------------------------------------- fanfarrias y percusión
  add("fanfarria", "redoble", "Redoble + platillo", "🥁", 2.6, (ctx, out) => {
    const bp = filter(ctx, "bandpass", 2200, 0.6, out);
    for (let t = 0, i = 0; t < 1.6; t += 0.045, i++) { const g = gainTo(ctx, bp, 0); env(g, t, { a: 0.001, peak: 0.15 + 0.35 * (t / 1.6), d: 0.05 }); noise(ctx, g, t, 0.07, 200 + i); }
    tom(ctx, out, 1.65, 120, 50, 0.4); cymbal(ctx, out, 1.65, 0.9, 0.6);
  });
  add("fanfarria", "gong", "Gong", "🔔", 5.0, (ctx, out) => {
    const rv = reverb(ctx, out, 2.5, 0.3);
    [[1, 1, 4.5], [1.47, 0.6, 3.5], [2.09, 0.5, 3], [2.56, 0.4, 2.5], [3.13, 0.3, 2], [4.1, 0.2, 1.5]].forEach(([m, v, d], i) => {
      const g = gainTo(ctx, rv, 0); env(g, 0.02, { a: 0.06, peak: 0.3 * v, d });
      osc(ctx, "sine", 98 * m, g, 0, 5); osc(ctx, "sine", 98 * m * 1.004, gainTo(ctx, g, 0.6), 0, 5);
    });
    const ng = gainTo(ctx, rv, 0); env(ng, 0.05, { a: 0.3, peak: 0.08, d: 3 }); noise(ctx, filter(ctx, "bandpass", 3500, 1, ng), 0, 4, 33);
  });
  add("fanfarria", "platillo", "Platillo", "🥁", 2.6, (ctx, out) => { cymbal(ctx, out, 0, 2.4, 0.6, 34, 4500); cymbal(ctx, out, 0, 0.4, 0.4, 35, 8000); });
  function claps(ctx, out, n, dur, seed, vol = 0.3) {
    const r = rng(seed); const bp = filter(ctx, "bandpass", 1600, 0.8, out);
    for (let i = 0; i < n; i++) { const t = r() * dur; const g = gainTo(ctx, bp, 0); env(g, t, { a: 0.001, peak: vol + r() * vol, d: 0.03 + r() * 0.03 }); noise(ctx, g, t, 0.08, 100 + (i % 40)); }
  }
  add("fanfarria", "aplausos", "Aplausos", "👏", 2.4, (ctx, out) => claps(ctx, out, 140, 2.0, 9));
  add("fanfarria", "ovacion", "Ovación", "🙌", 3.2, (ctx, out) => {
    claps(ctx, out, 320, 3.0, 10, 0.25);
    crowd(ctx, out, 0.1, 3.0, 14, { fMin: 220, fMax: 480, vowels: [[0, "u"], [0.5, "o"]], shape: [[0.3, 1.25], [1, 1.05]], vol: 0.8, spread: 0.6, seed: 12 });
  });
  add("fanfarria", "tambores-guerra", "Tambores de guerra", "🪘", 3.2, (ctx, out) => {
    const rv = reverb(ctx, out, 1.5, 0.3);
    const pat = [0, 0.4, 0.6, 1.0, 1.4, 1.6, 1.8, 2.0, 2.4];
    pat.forEach((t, i) => { tom(ctx, rv, t, i % 3 ? 95 : 70, 42, 0.5, i % 3 ? 0.7 : 1); click(ctx, rv, t, 600, 0.25, 0.02); });
  });
  add("fanfarria", "tada", "¡Ta-dá!", "🎉", 2.0, (ctx, out) => {
    const rv = reverb(ctx, out, 1.5, 0.25);
    ["C4", "E4", "G4", "C5"].forEach((n) => { brass(ctx, rv, 0, hz(n), 0.14, { vol: 0.2 }); brass(ctx, rv, 0.2, hz(n), 1.5, { vol: 0.22, vib: 3 }); });
    cymbal(ctx, rv, 0.2, 1.4, 0.35);
  });
  add("fanfarria", "victoria", "Victoria", "🏆", 1.8, (ctx, out) => {
    [60, 64, 67].forEach((n, i) => brass(ctx, out, i * 0.14, 440 * Math.pow(2, (n - 69) / 12), 0.13, { vol: 0.3 }));
    brass(ctx, out, 0.42, hz("C5"), 1.25, { vol: 0.32, vib: 4 }); brass(ctx, out, 0.42, hz("E4"), 1.25, { vol: 0.18 });
    cymbal(ctx, out, 0.42, 1.2, 0.3);
  });
  add("fanfarria", "trompetas-reales", "Trompetas reales", "👑", 3.4, (ctx, out) => {
    const rv = reverb(ctx, out, 1.8, 0.3);
    const mel = "G4:.33 G4:.33 G4:.34 C5:1 G4:.5 C5:.5 E5:1.5 R:.25 C5:.33 E5:.33 G5:2";
    play(ctx, rv, 0.02, 100, mel, "brass");
    play(ctx, rv, 0.02, 100, "R:1 [C4,E4]:1 [C4,E4]:1 [G3,C4]:1.75 [C4,E4]:2.66", "brass", { vol: 0.6 });
    tom(ctx, rv, 0.6, 110, 90, 0.5); tom(ctx, rv, 3.0 * 0.6, 110, 90, 0.8);
  });
  add("fanfarria", "carga", "¡Carga! (estadio)", "🏟️", 2.4, (ctx, out) => {
    const rv = reverb(ctx, out, 1.5, 0.25);
    play(ctx, rv, 0.02, 160, "G4:1 C5:1 E5:1 G5:1.5 E5:.5 G5:2", "brass", { legato: 0.85 });
    claps(ctx, rv, 40, 0.3, 4, 0.2);
  });
  add("fanfarria", "campanas-iglesia", "Campanas de iglesia", "⛪", 5.0, (ctx, out) => {
    const rv = reverb(ctx, out, 2.5, 0.35);
    ["E4", "C4", "D4", "G3", "G3", "D4", "E4", "C4"].forEach((n, i) => bell(ctx, rv, i * 0.55, hz(n), 2.2, 0.22, CHURCH));
  });
  add("fanfarria", "latido", "Latido de corazón", "❤️", 3.6, (ctx, out) => {
    for (let k = 0; k < 4; k++) { const t = k * 0.85; tom(ctx, out, t, 65, 40, 0.14, 1); tom(ctx, out, t + 0.24, 75, 45, 0.12, 0.8); }
  });
  add("fanfarria", "ding", "Campanita", "🛎️", 1.6, (ctx, out) => bell(ctx, out, 0, 880, 1.5, 0.5));
  add("fanfarria", "explosion", "Explosión", "💥", 2.4, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.005, peak: 1, d: 2.2 });
    const lp = filter(ctx, "lowpass", 1200, 0.7, g);
    lp.frequency.setValueAtTime(3000, 0); lp.frequency.exponentialRampToValueAtTime(120, 2.0);
    noise(ctx, lp, 0, 2.4, 5); tom(ctx, out, 0, 90, 30, 1.2, 0.9);
  });

  // ---------------------------------------------------------------- animales
  add("animales", "gato", "Gato (miau)", "🐱", 0.9, (ctx, out) => voice(ctx, out, 0.02, 0.8, { f0: 520, curve: [[0.35, 720], [1, 480]], vowels: [[0, "m"], [0.12, "i"], [0.4, "a"], [0.85, "u"]], vol: 0.8, vib: 8, breath: 0.12 }));
  add("animales", "gatito", "Gatito", "😺", 0.6, (ctx, out) => voice(ctx, out, 0.02, 0.5, { f0: 800, curve: [[0.4, 1050], [1, 780]], vowels: [[0, "i"], [0.45, "a"], [1, "u"]], vol: 0.7, vib: 10, breath: 0.15 }));
  add("animales", "perro", "Perro (guau guau)", "🐶", 1.0, (ctx, out) => {
    [0, 0.45].forEach((t, i) => {
      voice(ctx, out, t, 0.22, { f0: 330 - i * 20, curve: [[0.3, 380], [1, 210]], vowels: [[0, "u"], [0.35, "a"], [1, "u"]], vol: 0.9, breath: 0.35, a: 0.008, r: 0.06, seed: 70 + i });
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.002, peak: 0.25, d: 0.12 }); noise(ctx, filter(ctx, "bandpass", 900, 1, g), t, 0.15, 71 + i);
    });
  });
  add("animales", "perrito", "Perrito (yip)", "🐕", 0.9, (ctx, out) => {
    [0, 0.3, 0.55].forEach((t, i) => voice(ctx, out, t, 0.13, { f0: 700, curve: [[0.3, 900], [1, 600]], vowels: [[0, "i"], [0.4, "a"]], vol: 0.8, breath: 0.25, a: 0.005, r: 0.04, seed: 75 + i }));
  });
  add("animales", "vaca", "Vaca (muuu)", "🐄", 1.9, (ctx, out) => voice(ctx, out, 0.02, 1.8, { f0: 115, curve: [[0.25, 128], [0.8, 112], [1, 95]], vowels: [[0, "m"], [0.2, "u"], [0.6, "o"], [1, "u"]], vol: 1, vib: 2, breath: 0.1, a: 0.15, r: 0.3 }));
  add("animales", "oveja", "Oveja (beee)", "🐑", 1.2, (ctx, out) => voice(ctx, out, 0.02, 1.1, { f0: 330, curve: [[1, 300]], vowels: [[0, "m"], [0.08, "e"], [1, "e"]], vol: 0.8, vib: 35, vibRate: 8, breath: 0.15 }));
  add("animales", "pato", "Pato (cuac)", "🦆", 1.0, (ctx, out) => {
    [0, 0.42].forEach((t, i) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.01, peak: 0.6, hold: 0.15, d: 0.08 });
      const sum = gainTo(ctx, g, 2);
      const o = osc(ctx, "sawtooth", 420, ctx.createGain(), t, t + 0.3); o.frequency.linearRampToValueAtTime(360, t + 0.25);
      o.disconnect(); [[900, 4, 1], [1500, 8, 0.7], [2700, 6, 0.3]].forEach(([f, q, v]) => o.connect(filter(ctx, "bandpass", f, q, gainTo(ctx, sum, v))));
      lfo(ctx, o.frequency, 30, 20, t, t + 0.3);
    });
  });
  add("animales", "pajaro", "Pajarito", "🐦", 1.6, (ctx, out) => {
    const r = rng(17);
    for (let i = 0; i < 9; i++) {
      const t = i * 0.15 + (i > 4 ? 0.25 : 0) + r() * 0.03, f = 2800 + r() * 1400;
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.004, peak: 0.3, d: 0.08 });
      const o = osc(ctx, "sine", f, g, t, t + 0.1); o.frequency.exponentialRampToValueAtTime(f * (r() > 0.5 ? 1.5 : 0.7), t + 0.07);
    }
  });
  add("animales", "buho", "Búho", "🦉", 2.0, (ctx, out) => {
    const rv = reverb(ctx, out, 1.5, 0.3);
    [[0, 0.3], [0.45, 0.25], [0.8, 0.7]].forEach(([t, d]) => voice(ctx, rv, t, d, { f0: 390, curve: [[0.2, 400], [1, 360]], vowels: [[0, "u"]], vol: 0.8, a: 0.05, r: 0.12, breath: 0.15 }));
  });
  add("animales", "lobo", "Lobo aullando", "🐺", 3.2, (ctx, out) => {
    const rv = reverb(ctx, out, 2.5, 0.45);
    voice(ctx, rv, 0.05, 3.0, { f0: 380, curve: [[0.25, 720], [0.7, 680], [1, 430]], vowels: [[0, "u"], [0.3, "o"], [0.8, "u"]], vol: 0.8, vib: 6, breath: 0.1, a: 0.3, r: 0.6 });
  });
  add("animales", "rana", "Rana", "🐸", 1.6, (ctx, out) => {
    [0, 0.7].forEach((t) => {
      const g = gainTo(ctx, out, 0); env(g, t, { a: 0.01, peak: 0.7, hold: 0.25, d: 0.08 });
      const bp = filter(ctx, "bandpass", 600, 3, g);
      osc(ctx, pulse(ctx, 0.1), 28, gainTo(ctx, bp, 2), t, t + 0.35);
      osc(ctx, "sawtooth", 180, gainTo(ctx, bp, 0.6), t, t + 0.35);
    });
  });
  add("animales", "abeja", "Abeja", "🐝", 2.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.2, peak: 0.3, hold: 1.4, d: 0.35 });
    const o = osc(ctx, "sawtooth", 210, filter(ctx, "bandpass", 900, 1.5, g), 0, 2.0);
    lfo(ctx, o.frequency, 7, 12, 0, 2.0); lfo(ctx, g.gain, 3, 0.1, 0, 2.0);
  });
  add("animales", "mosquito", "Mosquito", "🦟", 2.4, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.4, peak: 0.18, hold: 1.4, d: 0.5 });
    const o = osc(ctx, "sawtooth", 620, filter(ctx, "highpass", 500, 0.7, g), 0, 2.4);
    lfo(ctx, o.frequency, 9, 25, 0, 2.4); lfo(ctx, g.gain, 1.3, 0.1, 0, 2.4);
  });
  add("animales", "gallo", "Gallo (quiquiriquí)", "🐓", 1.8, (ctx, out) => {
    [[0, 0.12, 700, "i"], [0.16, 0.12, 750, "i"], [0.32, 0.12, 820, "i"], [0.48, 1.1, 950, "i"]].forEach(([t, d, f, v], i) =>
      voice(ctx, out, t, d, { f0: f, curve: i === 3 ? [[0.3, 1050], [1, 700]] : [[1, f * 1.05]], vowels: [[0, v], [0.6, i === 3 ? "e" : v]], vol: 0.8, vib: i === 3 ? 25 : 0, vibRate: 7, breath: 0.2, a: 0.01, r: 0.05, seed: 90 + i }));
  });

  // ---------------------------------------------------------------- ambiente
  add("ambiente", "lluvia", "Lluvia", "🌧️", 4.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.5, peak: 0.35, hold: 2.8, d: 0.6 });
    noise(ctx, filter(ctx, "lowpass", 7000, 0.5, filter(ctx, "highpass", 900, 0.5, g)), 0, 4, 41);
    const r = rng(42); for (let i = 0; i < 70; i++) { const t = r() * 3.8; const d = gainTo(ctx, out, 0); env(d, t, { a: 0.001, peak: 0.08 + r() * 0.1, d: 0.03 }); osc(ctx, "sine", 2000 + r() * 2500, d, t, t + 0.05); }
  });
  function thunder(ctx, out, t, seed) {
    const g = gainTo(ctx, out, 0); env(g, t, { a: 0.2, peak: 1, hold: 0.3, d: 3 });
    const lp = filter(ctx, "lowpass", 260, 0.8, g); noise(ctx, lp, t, 3.6, seed);
    const r = rng(seed); for (let k = 0; k < 6; k++) lp.frequency.setValueAtTime(150 + r() * 250, t + k * 0.5);
    const c = gainTo(ctx, out, 0); env(c, t, { a: 0.002, peak: 0.6, d: 0.4 }); noise(ctx, filter(ctx, "highpass", 2000, 0.5, c), t, 0.45, seed + 1);
  }
  add("ambiente", "trueno", "Trueno", "⛈️", 4.0, (ctx, out) => thunder(ctx, out, 0.02, 43));
  add("ambiente", "tormenta", "Tormenta", "🌩️", 6.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.6, peak: 0.3, hold: 4.6, d: 0.7 });
    noise(ctx, filter(ctx, "highpass", 800, 0.5, g), 0, 6, 44);
    thunder(ctx, out, 1.5, 45);
  });
  add("ambiente", "viento", "Viento", "🌬️", 4.5, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 1.2, peak: 0.6, hold: 1.8, d: 1.4 });
    const bp = filter(ctx, "bandpass", 500, 3, g); const r = rng(46);
    for (let t = 0; t < 4.5; t += 0.5) bp.frequency.linearRampToValueAtTime(300 + r() * 700, t);
    noise(ctx, bp, 0, 4.5, 46);
  });
  add("ambiente", "olas", "Olas del mar", "🌊", 6.0, (ctx, out) => {
    [0, 3].forEach((t, i) => {
      const g = gainTo(ctx, out, 0); g.gain.setValueAtTime(0.02, t); g.gain.linearRampToValueAtTime(0.6, t + 1.3); g.gain.linearRampToValueAtTime(0.02, t + 3);
      const lp = filter(ctx, "lowpass", 500, 0.5, g); lp.frequency.setValueAtTime(400, t); lp.frequency.linearRampToValueAtTime(2200, t + 1.3); lp.frequency.linearRampToValueAtTime(500, t + 3);
      noise(ctx, lp, t, 3, 47 + i);
    });
  });
  add("ambiente", "fuego", "Fogata", "🔥", 4.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.4, peak: 0.25, hold: 3.0, d: 0.5 }); noise(ctx, filter(ctx, "lowpass", 400, 0.7, g), 0, 4, 48);
    const r = rng(49); for (let i = 0; i < 90; i++) click(ctx, out, r() * 3.8, 1500 + r() * 4000, 0.1 + r() * 0.5, 0.004 + r() * 0.01, 50 + (i % 20));
  });
  add("ambiente", "tictac", "Reloj (tic tac)", "🕰️", 4.0, (ctx, out) => { for (let i = 0; i < 8; i++) click(ctx, out, i * 0.5, i % 2 ? 1700 : 3200, 0.8, 0.015, 60 + (i % 2)); });
  add("ambiente", "puerta", "Puerta que rechina", "🚪", 2.0, (ctx, out) => {
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.1, peak: 0.6, hold: 1.4, d: 0.3 });
    const s = ctx.createGain(); [[650, 8, 1], [1400, 6, 0.6], [2600, 5, 0.3]].forEach(([f, q, v]) => s.connect(filter(ctx, "bandpass", f, q, gainTo(ctx, g, v * 3))));
    const o = osc(ctx, pulse(ctx, 0.05), 18, s, 0, 2.0);
    [[0.3, 45], [0.6, 30], [0.9, 60], [1.3, 38], [1.8, 22]].forEach(([t, f]) => o.frequency.linearRampToValueAtTime(f, t));
  });
  add("ambiente", "burbujeo", "Olla hirviendo", "🍲", 3.0, (ctx, out) => {
    const r = rng(51);
    for (let i = 0; i < 45; i++) { const t = r() * 2.8, f = 180 + r() * 600; const g = gainTo(ctx, out, 0); env(g, t, { a: 0.002, peak: 0.15 + r() * 0.3, d: 0.05 }); osc(ctx, "sine", f, g, t, t + 0.08).frequency.exponentialRampToValueAtTime(f * 1.8, t + 0.04); }
    const g = gainTo(ctx, out, 0); env(g, 0, { a: 0.3, peak: 0.08, hold: 2.2, d: 0.4 }); noise(ctx, filter(ctx, "lowpass", 600, 0.5, g), 0, 3, 52);
  });
  add("ambiente", "pasos", "Pasos", "👣", 3.0, (ctx, out) => {
    for (let i = 0; i < 6; i++) { const t = i * 0.45; tom(ctx, out, t, 90, 55, 0.08, 0.6); const g = gainTo(ctx, out, 0); env(g, t, { a: 0.002, peak: 0.25, d: 0.06 }); noise(ctx, filter(ctx, "lowpass", 1500, 0.7, g), t, 0.08, 53 + (i % 3)); }
  });
  add("ambiente", "tecleo", "Tecleando", "⌨️", 3.0, (ctx, out) => { const r = rng(55); let t = 0; while (t < 2.8) { click(ctx, out, t, 2500 + r() * 2500, 0.4 + r() * 0.3, 0.012, 56 + Math.floor(r() * 5)); t += 0.07 + r() * 0.16; } });

  // ---------------------------------------------------------------- música de dominio público
  song("cumpleanos", "Cumpleaños feliz", "🎂", 120,
    "G4:.75 G4:.25 A4:1 G4:1 C5:1 B4:2 G4:.75 G4:.25 A4:1 G4:1 D5:1 C5:2 G4:.75 G4:.25 G5:1 E5:1 C5:1 B4:1 A4:1",
    "piano", { acc: "R:1 C3:3 G2:3 G2:3 C3:3 C3:3 F2:2", accInst: "bass", nota: "Melodía de Mildred y Patty Hill (1893), dominio público" });
  song("jingle-bells", "Jingle Bells (Navidad)", "🎄", 160,
    "E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2",
    "musicbox", { acc: "C3:4 C3:4 C3:4 C3:4 F3:4 C3:4 G2:4 G2:4", accInst: "bass", accVol: 0.6, nota: "James Lord Pierpont (1857)" });
  song("noche-de-paz", "Noche de paz", "🌟", 80,
    "G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3",
    "flute", { acc: "[C3,G3]:6 [C3,G3]:6 [G2,D3]:6 [C3,G3]:6", accInst: "organ", accVol: 0.7, nota: "Franz Gruber (1818)" });
  song("himno-alegria", "Himno a la alegría", "🎶", 130,
    "E4:1 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1 E4:1.5 D4:.5 D4:2",
    "strings", { acc: "C3:4 G2:4 C3:4 G2:4", accInst: "bass", nota: "Beethoven, 9.ª sinfonía (1824)" });
  song("para-elisa", "Para Elisa", "🎹", 150,
    "E5:.5 D#5:.5 E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 A4:1.5 R:.5 C4:.5 E4:.5 A4:.5 B4:1.5 R:.5 E4:.5 G#4:.5 B4:.5 C5:1.5 R:.5 E4:.5 E5:.5 D#5:.5 E5:.5 D#5:.5 E5:.5 B4:.5 D5:.5 C5:.5 A4:2",
    "piano", { acc: "R:4 A2:.5 E3:.5 A3:.5 R:1.5 E2:.5 E3:.5 G#3:.5 R:1.5 A2:.5 E3:.5 A3:.5 R:4 A2:2", accInst: "piano", accVol: 0.6, nota: "Beethoven (1810)" });
  song("marcha-funebre", "Marcha fúnebre", "⚰️", 56,
    "Bb3:1 Bb3:.75 Bb3:.25 Bb3:1 Db4:.75 C4:.25 C4:.75 Bb3:.25 Bb3:.75 A3:.25 Bb3:2",
    "organ", { acc: "[Bb2,F3]:2 [Bb2,F3]:2 [Bb2,F3]:2 [Bb2,F3]:2", accInst: "organ", accVol: 0.8, wet: 0.35, tail: 1.5, nota: "Chopin, Sonata n.º 2 (1839)" });
  song("aqui-viene-la-novia", "Marcha nupcial (aquí viene la novia)", "💍", 72,
    "G3:1 C4:.75 C4:.25 C4:2 G3:1 D4:.75 B3:.25 C4:2 G3:1 C4:.75 F4:.25 F4:1.5 E4:.5 D4:.75 C4:.25 B3:.75 C4:.25 D4:2",
    "organ", { acc: "[C3,E3]:4 [G2,F3]:3 [C3,E3]:1 [F2,A3]:4 [G2,F3]:4", accInst: "organ", accVol: 0.6, wet: 0.35, nota: "Wagner, Lohengrin (1850)" });
  song("korobeiniki", "Korobéiniki (canción rusa)", "🧱", 150,
    "E5:1 B4:.5 C5:.5 D5:1 C5:.5 B4:.5 A4:1 A4:.5 C5:.5 E5:1 D5:.5 C5:.5 B4:1.5 C5:.5 D5:1 E5:1 C5:1 A4:1 A4:2",
    "chip", { acc: "E3:.5 E4:.5 E3:.5 E4:.5 E3:.5 E4:.5 E3:.5 E4:.5 A2:.5 A3:.5 A2:.5 A3:.5 A2:.5 A3:.5 A2:.5 A3:.5 G#2:.5 G#3:.5 G#2:.5 G#3:.5 E3:.5 E4:.5 E3:.5 E4:.5 A2:.5 A3:.5 A2:.5 A3:.5 A2:2", accInst: "tri", accVol: 0.8, wet: 0.08, nota: "Canción popular rusa (1861)" });
  song("cucaracha", "La cucaracha", "🪳", 190,
    "C4:.5 C4:.5 C4:.5 F4:1.5 A4:1.5 R:1 C4:.5 C4:.5 C4:.5 F4:1.5 A4:1.5 R:1 F4:1 F4:.5 E4:.5 E4:.5 D4:.5 D4:.5 C4:2.5",
    "brass", { acc: "F2:1 [A3,C4]:1 C3:1 [A3,C4]:1 F2:1 [A3,C4]:1 C3:1 [A3,C4]:1 F2:1 [A3,C4]:1 C3:1 [A3,C4]:1 C3:1 [Bb3,C4]:1 G2:1 [Bb3,C4]:1 F2:2", accInst: "pluck", accVol: 0.7, nota: "Corrido popular mexicano" });
  song("entertainer", "The Entertainer (ragtime)", "🎩", 100,
    "D5:.25 D#5:.25 E5:.25 C6:.5 E5:.25 C6:.5 E5:.25 C6:1.5 R:.25 C6:.25 D6:.25 D#6:.25 E6:.25 C6:.25 D6:.25 E6:.5 B5:.25 D6:.5 C6:1.5",
    "piano", { acc: "R:.75 C3:.5 [E3,G3,C4]:.5 G2:.5 [E3,G3,C4]:.5 C3:.5 [E3,G3,C4]:.5 G2:.5 [E3,G3,C4]:.5 G2:.5 [F3,G3,B3]:.5 C3:1", accInst: "piano", accVol: 0.5, wet: 0.12, nota: "Scott Joplin (1902)" });
  song("tocata", "Tocata y fuga (Bach)", "🦇", 60,
    "A5:.125 G5:.125 A5:1.5 G5:.125 F5:.125 E5:.125 D5:.125 C#5:.5 D5:1.5 R:.5 A4:.125 G4:.125 A4:1.5 E4:.5 F4:.5 C#4:.5 D4:2.5",
    "organ", { acc: "R:4.75 D3:4.5", accInst: "organ", accVol: 0.9, wet: 0.45, tail: 2, nota: "J. S. Bach, BWV 565" });
  song("zaratustra", "Así habló Zaratustra (amanecer)", "🌅", 50,
    "C4:1.5 G4:1.5 C5:1.5 E5:.4 Eb5:3",
    "brass", { acc: "C2:1.5 C2:1.5 C2:1.5 R:.4 C2:.25 G1:.25 C2:.25 G1:.25 C2:.25 G1:.25 C2:.25 G1:.25 C2:1", accInst: "timpani", accVol: 1, wet: 0.4, tail: 1.5, nota: "Richard Strauss (1896)" });
  song("habanera", "Habanera (Carmen)", "🌹", 100,
    "D5:.75 C#5:.25 C5:.5 C5:.5 B4:.75 Bb4:.25 A4:.5 A4:.5 Ab4:.5 G4:.5 F4:.5 E4:.5 F4:.5 E4:1.5",
    "strings", { acc: "D3:.75 D3:.25 D3:.5 D3:.5 D3:.75 D3:.25 D3:.5 D3:.5 A2:.75 A2:.25 A2:.5 A2:.5 D3:2", accInst: "bass", nota: "Bizet, Carmen (1875)" });
  song("rey-montana", "En la gruta del rey de la montaña", "⛰️", 150,
    "B3:.5 C#4:.5 D4:.5 E4:.5 F#4:.5 D4:.5 F#4:1 F4:.5 C#4:.5 F4:1 E4:.5 C4:.5 E4:1 B3:.5 C#4:.5 D4:.5 E4:.5 F#4:.5 D4:.5 F#4:.5 B4:.5 A4:.5 F#4:.5 D4:.5 F#4:.5 A4:2",
    "pluck", { acc: "B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:1 B1:2", accInst: "bass", accVol: 0.7, wet: 0.15, nota: "Grieg, Peer Gynt (1875)" });
  song("moscardon", "El vuelo del moscardón", "🐝", 140,
    "E6:.25 Eb6:.25 D6:.25 Db6:.25 C6:.25 Db6:.25 C6:.25 B5:.25 Bb5:.25 A5:.25 Ab5:.25 G5:.25 Gb5:.25 F5:.25 E5:.25 Eb5:.25 E5:.25 Eb5:.25 D5:.25 Db5:.25 C5:.25 Db5:.25 C5:.25 B4:.25 Bb4:.25 A4:.25 Bb4:.25 B4:.25 C5:.25 Db5:.25 D5:.25 Eb5:.25 E5:2",
    "strings", { acc: "A2:2 A2:2 A2:2 A2:2 A2:2", accInst: "bass", accVol: 0.5, wet: 0.12, nota: "Rimski-Kórsakov (1900)" });
  song("estrellita", "Estrellita, ¿dónde estás?", "⭐", 110,
    "C5:1 C5:1 G5:1 G5:1 A5:1 A5:1 G5:2 F5:1 F5:1 E5:1 E5:1 D5:1 D5:1 C5:2",
    "musicbox", { acc: "C3:2 E3:2 F3:2 E3:2 D3:2 C3:2 G2:2 C3:2", accInst: "bass", accVol: 0.5, nota: "Melodía tradicional francesa (s. XVIII)" });
  song("dies-irae", "Dies irae (terror)", "👻", 66,
    "F4:1 E4:1 F4:1 D4:1 E4:1 C4:1 D4:1 D4:2",
    "choir", { acc: "[D3,A3]:4 [D3,A3]:5", accInst: "organ", accVol: 0.7, wet: 0.5, tail: 2, nota: "Canto gregoriano (s. XIII)" });
  song("cancan", "Cancán", "💃", 220,
    "D5:1 D5:1 E5:1 G5:1 F#5:1 E5:1 A5:1 A5:1 A5:1 B5:1 F#5:1 G5:1 E5:1 E5:1 E5:1 G5:1 F#5:1 E5:1 D5:1 D6:1 C#6:1 B5:1 A5:1 G5:1 F#5:1 D5:1 E5:1 F#5:1 D5:2",
    "brass", { acc: "D3:1 A3:1 D3:1 A3:1 D3:1 A3:1 D3:1 A3:1 D3:1 A3:1 D3:1 A3:1 A2:1 E3:1 A2:1 E3:1 A2:1 E3:1 D3:1 A3:1 D3:1 A3:1 A2:1 E3:1 A2:1 E3:1 D3:2", accInst: "bass", nota: "Offenbach, Orfeo en los infiernos (1858)" });
  song("guillermo-tell", "Obertura de Guillermo Tell (galope)", "🐎", 150,
    "E4:.5 E4:.25 E4:.25 E4:.5 E4:.25 E4:.25 E4:.5 E4:.25 E4:.25 A4:.5 B4:.5 C#5:1 E4:.5 E4:.25 E4:.25 E4:.5 E4:.25 E4:.25 E4:.5 A4:.25 C#5:.25 B4:.5 G#4:.5 E4:1",
    "brass", { acc: "A2:.5 E3:.5 A2:.5 E3:.5 A2:.5 E3:.5 A2:.5 E3:.5 A2:.5 E3:.5 A2:.5 E3:.5 E2:.5 B2:.5 E2:.5 B2:.5 E2:1", accInst: "bass", nota: "Rossini (1829)" });
  song("toque-silencio", "Toque de silencio", "🎖️", 66,
    "G4:.75 G4:.25 C5:2 G4:.75 C5:.25 E5:2 G4:.5 C5:.5 E5:1 G4:.5 C5:.5 E5:1 G4:.5 C5:.5 E5:2",
    "brass", { wet: 0.4, tail: 1.5, nota: "Toque militar tradicional (1862)" });
  song("afeitado", "Afeitado y corte… ¡dos centavos!", "💈", 140,
    "C5:1 G4:.5 G4:.5 A4:1 G4:1 R:1 B4:1 C5:1",
    "piano", { acc: "C3:1 R:1 F3:1 C3:1 R:1 G2:1 C3:1", accInst: "bass", accVol: 0.6, wet: 0.1, nota: "Remate tradicional (1899)" });
  song("lago-cisnes", "El lago de los cisnes", "🦢", 76,
    "F#5:3 B4:.5 C#5:.5 D5:.5 E5:.5 F#5:1.5 D5:.5 F#5:1.5 D5:.5 F#5:1.5 B4:.5 D5:.5 B4:.5 G4:.5 D5:.5 B4:3",
    "strings", { acc: "[B2,F#3]:4 [G2,D3]:4 [B2,F#3]:4 [E2,B2]:2 [B2,F#3]:3", accInst: "strings", accVol: 0.6, wet: 0.35, nota: "Chaikovski (1876)" });
  song("marcha-turca", "Marcha turca", "🎪", 140,
    "B4:.5 A4:.5 G#4:.5 A4:.5 C5:2 D5:.5 C5:.5 B4:.5 C5:.5 E5:2 F5:.5 E5:.5 D#5:.5 E5:.5 B5:.5 A5:.5 G#5:.5 A5:.5 B5:.5 A5:.5 G#5:.5 A5:.5 C6:2",
    "piano", { acc: "R:2 A2:.5 [C3,E3]:.5 [C3,E3]:.5 [C3,E3]:.5 A2:.5 [C3,E3]:.5 [C3,E3]:.5 [C3,E3]:.5 A2:.5 [C3,E3]:.5 [C3,E3]:.5 [C3,E3]:.5 A2:.5 [C3,E3]:.5 [C3,E3]:.5 [C3,E3]:.5 A2:2", accInst: "piano", accVol: 0.45, wet: 0.12, nota: "Mozart, Sonata K. 331 (1783)" });

  // ================================================================ render y WAV
  function wavFile(pcm, name) {
    const n = pcm.length, buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); str(8, "WAVE");
    str(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, "data"); dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new File([buf], name, { type: "audio/wav" });
  }

  const rendered = new Map();
  async function renderPcm(s) {
    const ctx = new OfflineAudioContext(1, Math.round(s.dur * SR), SR);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.knee.value = 10; comp.attack.value = 0.003; comp.release.value = 0.15;
    comp.connect(ctx.destination);
    s.build(ctx, comp);
    const pcm = (await ctx.startRendering()).getChannelData(0);
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
    const k = peak > 0 ? 0.89 / peak : 1; // normalizar a -1 dBFS
    const f = Math.min(pcm.length >> 1, Math.round(0.01 * SR));
    for (let i = 0; i < pcm.length; i++) pcm[i] *= k;
    for (let i = 0; i < f; i++) pcm[pcm.length - 1 - i] *= i / f; // sin clic al final
    return { pcm, peak };
  }
  function render(id) {
    const s = S.find((x) => x.id === id);
    if (!s) return Promise.reject(new Error("Sonido desconocido: " + id));
    if (!rendered.has(id)) {
      const p = renderPcm(s).then(({ pcm }) => wavFile(pcm, "sonido-" + id + ".wav"));
      p.catch(() => rendered.delete(id));
      rendered.set(id, p);
    }
    return rendered.get(id);
  }

  const api = {
    categorias: CATS.map(([id, nombre]) => ({ id, nombre })),
    lista: S.map(({ cat, id, nombre, emoji, dur, nota }) => ({ cat, id, nombre, emoji, dur, nota: nota || "" })),
    render,
    _renderPcm: (id) => renderPcm(S.find((x) => x.id === id)),
  };
  (typeof window !== "undefined" ? window : globalThis).Biblioteca = api;
})();
