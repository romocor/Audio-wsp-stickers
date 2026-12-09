// Pantalla propia (solo APK) encima de WhatsApp Web: vincular con código, elegir chat y enviar
// el sticker con sonido. WhatsApp Web queda oculto debajo; solo se usan sus módulos internos.
(() => {
  const WAAS = window.WAAS;
  if (!WAAS || !WAAS.wa || window.SCS) return;
  const W = WAAS.wa;
  const log = (lvl, ev, d) => WAAS.log(lvl, ev, d);
  const nativo = window.StickersApp || null;
  const N = (m, ...a) => { try { return nativo && nativo[m] ? nativo[m](...a) : undefined; } catch (e) { return undefined; } };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ------------------------------------------------------------ estado
  const S = { vista: "cargando", codigo: "", error: "", pend: null, chats: [], filtro: "", envio: null, oculto: false, numero: "", pais: "51" };
  let host, root, body;

  // ------------------------------------------------------------ montaje
  function montar() {
    if (host && document.documentElement.contains(host)) return;
    host = document.createElement("div");
    host.id = "scs-root";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483646;";
    root = host.attachShadow({ mode: "open" });
    const st = document.createElement("style");
    st.textContent = `
      :host{all:initial}
      *{box-sizing:border-box;font-family:system-ui,Roboto,"Segoe UI",sans-serif;-webkit-tap-highlight-color:transparent}
      .app{position:fixed;inset:0;background:#0b141a;color:#e9edef;display:flex;flex-direction:column;font-size:16px}
      .top{display:flex;align-items:center;gap:10px;padding:14px 14px;background:#1f2c34}
      .top b{flex:1;font-size:18px}.top button{background:none;border:0;color:#e9edef;font-size:22px;width:40px;height:40px;border-radius:20px}
      .body{flex:1;overflow:auto;padding:18px 16px 30px}
      h2{font-size:22px;margin:6px 0 6px}.muted{color:#8696a0;font-size:14px;line-height:1.45}
      .card{background:#1f2c34;border-radius:16px;padding:16px;margin:14px 0}
      .row{display:flex;gap:8px;align-items:center}
      input{background:#2a3942;border:0;border-radius:12px;color:#e9edef;font-size:18px;padding:14px;width:100%;outline:none}
      input:focus{box-shadow:0 0 0 2px #00a884}
      .cc{width:92px;flex:none;text-align:center}
      .btn{display:block;width:100%;border:0;border-radius:26px;padding:15px;font-size:16px;font-weight:700;background:#00a884;color:#0b141a;margin-top:12px}
      .btn.sec{background:#2a3942;color:#e9edef}.btn:disabled{opacity:.5}
      .codigo{display:flex;gap:6px;justify-content:center;margin:16px 0 6px;flex-wrap:nowrap}
      .codigo span{width:34px;height:48px;border-radius:10px;background:#2a3942;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:800;color:#fff}
      .codigo i{width:10px;align-self:center;height:3px;background:#8696a0}
      ol{padding-left:20px;margin:8px 0}li{margin:7px 0;line-height:1.4}
      .spin{width:46px;height:46px;border:4px solid #2a3942;border-top-color:#00a884;border-radius:50%;animation:g 1s linear infinite;margin:40px auto 14px}
      @keyframes g{to{transform:rotate(360deg)}}
      .center{text-align:center}.ok{color:#25d366}.warn{color:#ffd279}.err{color:#ff8a8a}
      .chat{display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid #222e35}
      .av{width:44px;height:44px;border-radius:50%;background:#2a3942;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none;color:#d1d7db}
      .av.yo{background:#00a884;color:#0b141a}.chat .n{flex:1;min-width:0}.chat .n b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .chat .n small{color:#8696a0}
      .prev{display:flex;gap:12px;align-items:center}.prev img{width:84px;height:84px;object-fit:contain;background:#2a3942;border-radius:12px}
      .link{background:none;border:0;color:#53bdeb;font-size:14px;margin-top:18px;padding:6px}
      .big{font-size:56px;text-align:center;margin:20px 0 4px}
    `;
    const top = el("div", { class: "top" }, el("b", { id: "tt" }, "Stickers con Sonido"), el("button", { id: "x", title: "Volver a la app" }, "✕"));
    const app = el("div", { class: "app" }, top, el("div", { class: "body", id: "b" }));
    root.append(st, app);
    body = root.getElementById("b");
    root.getElementById("x").onclick = () => cerrar();
    (document.body || document.documentElement).appendChild(host);
    pintar();
  }

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") e.className = v; else if (k.startsWith("on")) e[k] = v; else if (k === "value") e.value = v; else e.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }

  // ------------------------------------------------------------ vistas
  function pintar() {
    if (!body) return;
    host.style.display = S.oculto ? "none" : "";
    body.replaceChildren();
    const V = VISTAS[S.vista] || VISTAS.cargando;
    body.append(...[].concat(V()).filter(Boolean));
  }
  const ir = (v) => { S.vista = v; pintar(); };

  const VISTAS = {
    cargando: () => [el("div", { class: "spin" }), el("div", { class: "center muted" }, "Conectando con WhatsApp…")],

    vincular: () => {
      const cc = el("input", { class: "cc", inputmode: "numeric", value: "+" + S.pais, "aria-label": "Código de país" });
      const num = el("input", { inputmode: "tel", placeholder: "Tu número (ej. 987 654 321)", value: S.numero, "aria-label": "Número" });
      const go = el("button", { class: "btn" }, "Obtener código");
      const err = S.error ? el("div", { class: "err muted", style: "margin-top:10px" }, S.error) : null;
      go.onclick = async () => {
        S.pais = cc.value.replace(/\D/g, "") || "51"; S.numero = num.value;
        const tel = S.pais + num.value.replace(/\D/g, "");
        if (tel.length < 9) { S.error = "Escribe tu número completo."; return pintar(); }
        S.error = ""; go.disabled = true; go.textContent = "Pidiendo código…";
        try { S.codigo = await pedirCodigo(tel); ir("codigo"); }
        catch (e) { log("error", "vincular:codigo", e); S.error = "No se pudo pedir el código: " + (e.message || e) + ". Toca ↻ abajo o prueba en unos segundos."; pintar(); }
      };
      return [
        el("div", { class: "big" }, "🔗"),
        el("h2", { class: "center" }, "Vincula tu WhatsApp"),
        el("div", { class: "muted center" }, "Una sola vez. Así la app puede enviar tus stickers con sonido."),
        el("div", { class: "card" }, el("div", { class: "muted", style: "margin-bottom:8px" }, "Número de este WhatsApp"), el("div", { class: "row" }, cc, num), go, err),
        el("button", { class: "link", onclick: recargar }, "↻ Reiniciar conexión"),
        el("button", { class: "link", onclick: verWeb }, "Ver WhatsApp Web (avanzado)"),
      ];
    },

    codigo: () => {
      const c = (S.codigo || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
      const cajas = el("div", { class: "codigo" }, ...c.split("").flatMap((ch, i) => (i === 4 ? [el("i"), el("span", null, ch)] : [el("span", null, ch)])));
      return [
        el("h2", { class: "center" }, "Escribe este código en WhatsApp"),
        cajas,
        el("button", { class: "btn sec", onclick: () => { N("copiar", c.slice(0, 4) + "-" + c.slice(4)); } }, "📋 Copiar código"),
        el("button", { class: "btn", onclick: () => N("abrirWhatsApp") }, "Abrir WhatsApp"),
        el("div", { class: "card" }, el("ol", null,
          el("li", null, "En WhatsApp toca ⋮ › Dispositivos vinculados › Vincular dispositivo."),
          el("li", null, "Toca «Vincular con el número de teléfono» (abajo)."),
          el("li", null, "Escribe el código. También puedes tocar la notificación que te llega."),
          el("li", null, "Vuelve aquí: se conecta solo."))),
        el("div", { class: "muted center" }, "El código vence en unos minutos. Si falla, pide otro."),
        el("button", { class: "link", onclick: () => { S.codigo = ""; ir("vincular"); } }, "Pedir otro código"),
      ];
    },

    conectado: () => [
      el("div", { class: "big" }, "✅"),
      el("h2", { class: "center" }, "WhatsApp conectado"),
      el("div", { class: "muted center" }, "Ya puedes enviar stickers con sonido desde la app."),
      el("button", { class: "btn", onclick: () => cerrar() }, "Volver a la app"),
      el("button", { class: "link", onclick: verWeb }, "Ver WhatsApp Web (avanzado)"),
    ],

    chats: () => {
      const p = S.pend;
      const q = el("input", { placeholder: "Buscar chat o grupo…", value: S.filtro });
      const lista = el("div");
      const dibujar = () => {
        const f = norm(q.value.trim());
        lista.replaceChildren();
        const yo = el("div", { class: "chat", onclick: () => enviar(null) }, el("div", { class: "av yo" }, "Tú"), el("div", { class: "n" }, el("b", null, "Enviarme a mí (chat «Tú»)"), el("small", null, "Para guardarlo con ⭐ en tu teléfono")));
        if (!f) lista.append(yo);
        const ch = S.chats.filter((c) => !f || norm(c.nombre).includes(f)).slice(0, 80);
        for (const c of ch) lista.append(el("div", { class: "chat", onclick: () => enviar(c) }, el("div", { class: "av" }, (c.nombre.trim()[0] || "?").toUpperCase()), el("div", { class: "n" }, el("b", null, c.nombre), el("small", null, c.grupo ? "Grupo" : ""))));
        if (f && !ch.length) lista.append(el("div", { class: "muted center", style: "padding:20px" }, "No hay chats con ese nombre."));
      };
      q.oninput = () => { S.filtro = q.value; dibujar(); };
      dibujar();
      return [
        el("div", { class: "prev" }, el("img", { src: p.url }), el("div", null, el("b", null, "¿A quién se lo envías?"), el("div", { class: "muted" }, `🔊 Con sonido · ${p.info.segundosAudio || 1} s`))),
        el("div", { style: "margin:14px 0 6px" }, q), lista,
      ];
    },

    enviando: () => [el("div", { class: "spin" }), el("div", { class: "center" }, S.envio && S.envio.paso || "Enviando…"), el("div", { class: "muted center" }, S.envio && S.envio.chat ? "a " + S.envio.chat : "")],

    enviado: () => {
      const e = S.envio || {};
      return [
        el("div", { class: "big" }, e.conAudio ? "🔊" : "⚠️"),
        el("h2", { class: "center " + (e.conAudio ? "ok" : "warn") }, e.conAudio ? "¡Enviado con sonido!" : "Enviado, pero sin sonido"),
        el("div", { class: "muted center" }, "a " + (e.chat || "tu chat")),
        e.conAudio ? null : el("div", { class: "muted center", style: "margin-top:8px" }, "WhatsApp quitó el audio. Toca 📋 Copiar registro y pásaselo a Claude."),
        el("button", { class: "btn", onclick: () => ir("chats") }, "Enviar a otro chat"),
        el("button", { class: "btn sec", onclick: () => { N("terminado", true, ""); cerrar(); } }, "Volver a la app"),
        e.conAudio ? null : el("button", { class: "btn sec", onclick: () => N("registro") }, "📋 Copiar registro"),
      ];
    },

    error: () => [
      el("div", { class: "big" }, "❌"),
      el("h2", { class: "center err" }, "No se pudo enviar"),
      el("div", { class: "muted center" }, S.error),
      el("button", { class: "btn", onclick: () => ir(S.pend ? "chats" : "conectado") }, "Reintentar"),
      el("button", { class: "btn sec", onclick: () => N("registro") }, "📋 Copiar registro"),
      el("button", { class: "btn sec", onclick: () => cerrar() }, "Volver a la app"),
    ],
  };

  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  // ------------------------------------------------------------ WhatsApp: sesión y código
  function yo() {
    try {
      const M = W.ns("WAWebUserPrefsMeUser");
      return (M.getMaybeMePnUser && M.getMaybeMePnUser()) || (M.getMaybeMeLidUser && M.getMaybeMeLidUser()) || null;
    } catch (e) { return null; }
  }
  function sesionLista() {
    try { return !!yo() && !!W.ns("WAWebChatCollection").ChatCollection; } catch (e) { return false; }
  }

  async function pedirCodigo(tel) {
    log("info", "vincular:pedir", { digitos: tel.length });
    try {
      const A = await W.load("WAWebAltDeviceLinkingApi", 8000);
      if (A.setPairingType) A.setPairingType("ALT_DEVICE_LINKING");
      if (A.initializeAltDeviceLinking) await A.initializeAltDeviceLinking();
      const r = await A.startAltLinkingFlow(tel, true);
      const code = typeof r === "string" ? r : r && (r.code || r.pairingCode || r.linkCode);
      if (code && String(code).replace(/[^A-Z0-9]/gi, "").length >= 8) { log("info", "vincular:codigo", "api"); return String(code); }
      throw new Error("respuesta sin código");
    } catch (e) {
      log("warn", "vincular:api-fallo", e);
      return await codigoPorPantalla(tel);
    }
  }

  // Respaldo: usa la propia pantalla de WhatsApp Web (oculta) para pedir el código.
  async function codigoPorPantalla(tel) {
    const clicTexto = (re) => {
      const els = [...document.querySelectorAll('span[role="button"], div[role="button"], button, a, span')];
      const t = els.find((x) => re.test((x.textContent || "").trim()) && x.offsetParent !== null);
      if (t) { t.click(); return true; } return false;
    };
    for (let i = 0; i < 20 && !clicTexto(/n[uú]mero de tel[eé]fono|phone number/i); i++) await sleep(500);
    let input = null;
    for (let i = 0; i < 20 && !input; i++) { input = document.querySelector('input[aria-label*="tel" i], input[type="text"], input[type="tel"]'); if (!input) await sleep(500); }
    if (!input) throw new Error("WhatsApp Web no mostró el campo del número");
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    input.focus(); set.call(input, "+" + tel); input.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(400);
    clicTexto(/^(siguiente|next)$/i);
    for (let i = 0; i < 40; i++) {
      const c = document.querySelector("[data-link-code]");
      if (c) return c.getAttribute("data-link-code").replace(/,/g, "");
      await sleep(500);
    }
    throw new Error("WhatsApp Web no devolvió el código");
  }

  // ------------------------------------------------------------ chats y envío
  function cargarChats() {
    try {
      const CC = W.ns("WAWebChatCollection").ChatCollection;
      const arr = (CC.getModelsArray && CC.getModelsArray()) || CC._models || CC.models || [];
      S.chats = arr.filter((c) => c && c.id && !(c.isNewsletter || String(c.id.server || "").includes("newsletter") || String(c.id.server || "") === "broadcast"))
        .sort((a, b) => (b.t || 0) - (a.t || 0))
        .map((c) => ({ c, nombre: String(c.formattedTitle || (c.contact && (c.contact.name || c.contact.pushname)) || c.name || (c.id && c.id.user) || "Chat"), grupo: !!(c.isGroup || (c.id && c.id.server === "g.us")) }));
    } catch (e) { log("warn", "chats:error", e); S.chats = []; }
  }

  async function enviar(item) {
    const p = S.pend;
    if (!p) return;
    S.envio = { chat: item ? item.nombre : "ti (chat «Tú»)", paso: "Preparando…" };
    ir("enviando");
    const paso = (t) => { S.envio.paso = t; if (S.vista === "enviando") pintar(); };
    try {
      W.hookWALogger();
      if (!W.forceSoundStickers()) log("warn", "publicar:gating", "sin forzar");
      const chat = item ? item.c : await W.getSelfChat();
      paso("Subiendo el sonido…");
      const sa = await W.uploadAudio(p.ogg, p.info.segundosAudio || 1, chat);
      paso("Enviando el sticker…");
      const msg = await W.sendSticker(chat, p.webp, p.info, sa);
      paso("Esperando confirmación…");
      await W.waitForAck(msg).catch(() => {});
      S.envio.conAudio = !!(msg && (msg.stickerAudio || (msg.attributes && msg.attributes.stickerAudio)));
      ir("enviado");
    } catch (e) {
      log("error", "enviar:error", e);
      S.error = e.message || String(e);
      ir("error");
    }
  }

  // ------------------------------------------------------------ navegación
  function cerrar() { N("cerrar"); }
  function recargar() { location.reload(); }
  function verWeb() { S.oculto = true; pintar(); N("mostrarVolver"); }

  // ------------------------------------------------------------ ciclo
  let sinSesionDesde = 0;
  async function vigilar() {
    for (;;) {
      montar();
      if (S.oculto) { await sleep(1000); continue; }
      const listo = W.hasLoader() && sesionLista();
      if (listo) {
        sinSesionDesde = 0;
        if (S.vista === "cargando" || S.vista === "vincular" || S.vista === "codigo") {
          log("info", "sesion:lista", null);
          await sleep(1500);
          if (S.pend) { cargarChats(); ir("chats"); } else ir("conectado");
        }
      } else if (W.hasLoader()) {
        if (!sinSesionDesde) sinSesionDesde = Date.now();
        if (S.vista === "cargando" && Date.now() - sinSesionDesde > 4000) ir("vincular");
      }
      await sleep(1000);
    }
  }

  // API para la parte nativa
  window.SCS = {
    pendiente({ webp, ogg, info }) {
      const b = (s, t) => new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type: t });
      if (S.pend && S.pend.url) URL.revokeObjectURL(S.pend.url);
      const w = b(webp, "image/webp");
      S.pend = { webp: w, ogg: b(ogg, "audio/ogg; codecs=opus"), info, url: URL.createObjectURL(w) };
      log("info", "pendiente", { webp: w.size, segundos: info.segundosAudio });
      if (sesionLista()) { cargarChats(); ir("chats"); }
    },
    mostrar() { S.oculto = false; pintar(); },
    atras() {
      if (S.oculto) { S.oculto = false; pintar(); return 1; }
      if (S.vista === "codigo") { ir("vincular"); return 1; }
      if (S.vista === "enviado" || S.vista === "error") { ir(S.pend ? "chats" : "conectado"); return 1; }
      return 0;
    },
  };
  vigilar();
})();
