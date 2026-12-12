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

  // ------------------------------------------------------------ idioma e íconos (esta pantalla vive en otro documento: WhatsApp Web)
  const LANG = window.SCS_LANG === "en" ? "en" : "es";
  const TX = {
    es: {
      titulo: "Stickers con Sonido", cerrar: "Volver a la app", conectando: "Conectando con WhatsApp…",
      vinc_t: "Vincula tu WhatsApp", vinc_d: "Una sola vez. Así la app puede enviar tus stickers con sonido.",
      num_lbl: "Número de este WhatsApp", cc: "Código de país", frecuentes: "Frecuentes", todos: "Todos los países", num_ph: "Tu número", num_aria: "Número",
      obtener: "Obtener código", pidiendo: "Pidiendo código…", err_num: "Escribe tu número completo.",
      err_cod: "No se pudo pedir el código: {e}. Toca «Reiniciar conexión» o prueba en unos segundos.",
      reiniciar: "Reiniciar conexión", verweb: "Ver WhatsApp Web (avanzado)",
      cod_t: "Escribe este código en WhatsApp", copiar: "Copiar código", abrirwa: "Abrir WhatsApp",
      p1: "En WhatsApp toca ⋮ › Dispositivos vinculados › Vincular dispositivo.", p2: "Toca «Vincular con el número de teléfono» (abajo).",
      p3: "Escribe el código. También puedes tocar la notificación que te llega.", p4: "Vuelve aquí: se conecta solo.",
      cod_venc: "El código vence en unos minutos. Si falla, pide otro.", otro: "Pedir otro código",
      conect_t: "WhatsApp conectado", conect_d: "Ya puedes enviar stickers con sonido desde la app.",
      buscar: "Buscar chat o grupo…", a_quien: "¿A quién se lo envías?", con_sonido: "Con sonido · {s} s",
      yo_t: "Enviarme a mí (chat «Tú»)", yo_d: "Para marcarlo como favorito en tu teléfono", yo_av: "Tú", grupo: "Grupo", nochat: "No hay chats con ese nombre.",
      a_chat: "a {c}", a_ti: "tu chat", enviando: "Enviando…", env_ok: "¡Enviado con sonido!", env_sin: "Enviado, pero sin sonido",
      sin_nota: "WhatsApp quitó el audio. Toca «Copiar registro» y pásaselo a Claude.", otro_chat: "Enviar a otro chat", copiar_reg: "Copiar registro",
      err_t: "No se pudo enviar", reintentar: "Reintentar", ti: "ti (chat «Tú»)",
      paso1: "Preparando…", paso2: "Subiendo el sonido…", paso3: "Enviando el sticker…", paso4: "Esperando confirmación…",
    },
    en: {
      titulo: "Stickers with Sound", cerrar: "Back to the app", conectando: "Connecting to WhatsApp…",
      vinc_t: "Link your WhatsApp", vinc_d: "Just once. This lets the app send your stickers with sound.",
      num_lbl: "Number of this WhatsApp", cc: "Country code", frecuentes: "Frequent", todos: "All countries", num_ph: "Your number", num_aria: "Number",
      obtener: "Get code", pidiendo: "Requesting code…", err_num: "Enter your full number.",
      err_cod: "Could not get the code: {e}. Tap “Restart connection” or try again in a few seconds.",
      reiniciar: "Restart connection", verweb: "View WhatsApp Web (advanced)",
      cod_t: "Type this code in WhatsApp", copiar: "Copy code", abrirwa: "Open WhatsApp",
      p1: "In WhatsApp tap ⋮ › Linked devices › Link a device.", p2: "Tap “Link with phone number instead” (below).",
      p3: "Type the code. You can also tap the notification you receive.", p4: "Come back here: it connects by itself.",
      cod_venc: "The code expires in a few minutes. If it fails, request another.", otro: "Request another code",
      conect_t: "WhatsApp connected", conect_d: "You can now send stickers with sound from the app.",
      buscar: "Search chat or group…", a_quien: "Who do you send it to?", con_sonido: "With sound · {s} s",
      yo_t: "Send it to myself (“You” chat)", yo_d: "To mark it as a favorite on your phone", yo_av: "You", grupo: "Group", nochat: "No chats match that name.",
      a_chat: "to {c}", a_ti: "your chat", enviando: "Sending…", env_ok: "Sent with sound!", env_sin: "Sent, but without sound",
      sin_nota: "WhatsApp removed the audio. Tap “Copy log” and pass it on to Claude.", otro_chat: "Send to another chat", copiar_reg: "Copy log",
      err_t: "Could not send it", reintentar: "Try again", ti: "yourself (“You” chat)",
      paso1: "Getting ready…", paso2: "Uploading the sound…", paso3: "Sending the sticker…", paso4: "Waiting for confirmation…",
    },
  };
  const tt = (k, v) => { let s = (TX[LANG] && TX[LANG][k]) || TX.es[k] || k; if (v) for (const [a, b] of Object.entries(v)) s = s.split("{" + a + "}").join(b); return s; };
  const ICO_VB = "0 0 24 24";
  const ICO = /*ICONOS*/{"close":"M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z","link":"M17 7h-4v2h4c1.65 0 3 1.35 3 3s-1.35 3-3 3h-4v2h4c2.76 0 5-2.24 5-5s-2.24-5-5-5m-6 8H7c-1.65 0-3-1.35-3-3s1.35-3 3-3h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4zm-3-4h8v2H8z","content_copy":"M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2m0 16H8V7h11z","open_in_new":"M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3z","refresh":"M17.65 6.35A7.96 7.96 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z","check_circle":"M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2m0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8m4.59-12.42L10 14.17l-2.59-2.58L6 13l4 4 8-8z","volume_up":"M3 9v6h4l5 5V4L7 9zm7-.17v6.34L7.83 13H5v-2h2.83zM16.5 12A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77","error":"M11 15h2v2h-2zm0-8h2v6h-2zm.99-5C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2M12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8","person":"M12 6c1.1 0 2 .9 2 2s-.9 2-2 2-2-.9-2-2 .9-2 2-2m0 10c2.7 0 5.8 1.29 6 2H6c.23-.72 3.31-2 6-2m0-12C9.79 4 8 5.79 8 8s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4m0 10c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4","send":"m4.01 6.03 7.51 3.22-7.52-1zm7.5 8.72L4 17.97v-2.22zM2.01 3 2 10l15 2-15 2 .01 7L23 12z","arrow_back":"M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20z"}/*FIN*/; // se completa al compilar: ver tools/iconos.mjs
  const ico = (n) => {
    const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
    s.setAttribute("viewBox", ICO_VB); s.setAttribute("class", "ic"); p.setAttribute("d", ICO[n] || ""); s.appendChild(p); return s;
  };
  const btn = (ic, txt, cls, fn) => { const b = el("button", { class: "btn " + (cls || "") }, ic ? ico(ic) : null, el("span", null, txt)); if (fn) b.onclick = fn; return b; };
  const big = (ic, cls) => el("div", { class: "big " + (cls || "") }, ico(ic));

  // ------------------------------------------------------------ estado
  const S = { vista: "cargando", codigo: "", error: "", pend: null, chats: [], filtro: "", envio: null, oculto: false, numero: "", pais: "", paisIso: "" };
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
      *{box-sizing:border-box;font-family:Poppins,system-ui,Roboto,"Segoe UI",sans-serif;-webkit-tap-highlight-color:transparent}
      .app{--v:#00a884;--bg:#fdf8f7;--card:#fff;--fg:#1b1f1e;--mu:#5d6c68;--li:#cde3dc;--cl:#e2f5ef;--sg:#b9e9dd;--er:#c62828;--wa:#b26a00;
        position:fixed;inset:0;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;font-size:15px}
      @media (prefers-color-scheme:dark){.app{--bg:#0e1514;--card:#15201e;--fg:#e8eeed;--mu:#9bb0ab;--li:#27403a;--cl:#12372e;--sg:#1d3d35;--er:#ff8a8a;--wa:#ffd279}}
      .ic{width:24px;height:24px;fill:currentColor;flex:none}
      .top{display:flex;align-items:center;gap:10px;padding:calc(env(safe-area-inset-top) + 16px) 18px 18px;background:var(--v);color:#fff;border-radius:0 0 26px 26px;box-shadow:0 2px 10px rgba(0,0,0,.12)}
      .top b{flex:1;font-size:20px;font-weight:700}
      .top button{background:none;border:0;color:#fff;width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:-6px -8px -6px 0}
      .top button:active{background:rgba(255,255,255,.2)}
      .body{flex:1;overflow:auto;padding:14px 16px 30px;max-width:680px;width:100%;margin:0 auto}
      h2{font-size:20px;font-weight:700;margin:6px 0 6px;color:var(--v)}.muted{color:var(--mu);font-size:13px;line-height:1.5}
      .card{background:var(--card);border:1px solid var(--v);border-radius:20px;padding:16px;margin:14px 0}
      .row{display:flex;gap:8px;align-items:center}
      input{background:var(--bg);border:1px solid var(--li);border-radius:14px;color:var(--fg);font-size:17px;padding:13px;width:100%;outline:none}
      input:focus{border-color:var(--v);box-shadow:0 0 0 2px var(--cl)}
      .cc{width:118px;flex:none;align-self:stretch;position:relative;background:var(--bg);border:1px solid var(--li);border-radius:14px;color:var(--fg);font-size:17px;display:flex;align-items:center;justify-content:center;gap:4px}.cc::after{content:"";border:5px solid transparent;border-top-color:var(--mu);margin:6px 0 0 4px}.cc:focus-within{border-color:var(--v);box-shadow:0 0 0 2px var(--cl)}.cc-sel{position:absolute;inset:0;opacity:0;width:100%;height:100%;font-size:16px;cursor:pointer}
      .btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;border:1.5px solid var(--v);border-radius:999px;min-height:50px;padding:10px 16px;font-size:15.5px;font-weight:500;background:var(--v);color:#fff;margin-top:12px}
      .btn.sec{background:transparent;color:var(--v)}.btn.link{background:none;border-color:transparent;color:var(--v);min-height:42px;margin-top:4px;font-size:14px}.btn:disabled{opacity:.5}
      .codigo{display:flex;gap:6px;justify-content:center;margin:16px 0 6px;flex-wrap:nowrap}
      .codigo span{width:34px;height:48px;border-radius:12px;background:var(--cl);border:1px solid var(--li);display:flex;align-items:center;justify-content:center;font-size:23px;font-weight:700;color:var(--fg)}
      .codigo i{width:10px;align-self:center;height:3px;background:var(--mu);border-radius:2px}
      ol{padding-left:20px;margin:8px 0}li{margin:7px 0;line-height:1.45}
      .spin{width:46px;height:46px;border:4px solid var(--sg);border-top-color:var(--v);border-radius:50%;animation:g 1s linear infinite;margin:40px auto 14px}
      @keyframes g{to{transform:rotate(360deg)}}
      .center{text-align:center}.ok{color:var(--v)}.warn{color:var(--wa)}.err{color:var(--er)}
      .big{width:84px;height:84px;border-radius:50%;background:var(--cl);color:var(--v);display:flex;align-items:center;justify-content:center;margin:20px auto 10px}.big .ic{width:44px;height:44px}
      .big.err{background:rgba(198,40,40,.12);color:var(--er)}.big.warn{background:rgba(178,106,0,.14);color:var(--wa)}
      .chat{display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid var(--li)}
      .av{width:44px;height:44px;border-radius:50%;background:var(--cl);display:flex;align-items:center;justify-content:center;font-weight:700;flex:none;color:var(--v)}
      .av.yo{background:var(--v);color:#fff}.chat .n{flex:1;min-width:0}.chat .n b{display:block;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .chat .n small{color:var(--mu)}
      .prev{display:flex;gap:12px;align-items:center}.prev img{width:84px;height:84px;object-fit:contain;background:var(--cl);border-radius:16px}
    `;
    const top = el("div", { class: "top" }, el("b", { id: "tt" }, tt("titulo")), el("button", { id: "x", title: tt("cerrar"), "aria-label": tt("cerrar") }, ico("close")));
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
  // ------------------------------------------------------------ países (código ISO + prefijo telefónico)
  // El nombre se toma del propio sistema (Intl.DisplayNames) en el idioma de la app.
  const PAISES = ["AF93","AL355","DZ213","AS1","AD376","AO244","AI1","AG1","AR54","AM374","AW297","AU61","AT43","AZ994","BS1","BH973","BD880","BB1","BY375","BE32","BZ501","BJ229","BM1","BT975","BO591","BA387","BW267","BR55","VG1","BN673","BG359","BF226","BI257","KH855","CM237","CA1","CV238","KY1","CF236","TD235","CL56","CN86","CO57","KM269","CG242","CD243","CK682","CR506","CI225","HR385","CU53","CW599","CY357","CZ420","DK45","DJ253","DM1","DO1","EC593","EG20","SV503","GQ240","ER291","EE372","SZ268","ET251","FK500","FO298","FJ679","FI358","FR33","GF594","PF689","GA241","GM220","GE995","DE49","GH233","GI350","GR30","GL299","GD1","GP590","GU1","GT502","GG44","GN224","GW245","GY592","HT509","HN504","HK852","HU36","IS354","IN91","ID62","IR98","IQ964","IE353","IM44","IL972","IT39","JM1","JP81","JE44","JO962","KZ7","KE254","KI686","XK383","KW965","KG996","LA856","LV371","LB961","LS266","LR231","LY218","LI423","LT370","LU352","MO853","MG261","MW265","MY60","MV960","ML223","MT356","MH692","MQ596","MR222","MU230","YT262","MX52","FM691","MD373","MC377","MN976","ME382","MS1","MA212","MZ258","MM95","NA264","NR674","NP977","NL31","NC687","NZ64","NI505","NE227","NG234","NU683","KP850","MK389","MP1","NO47","OM968","PK92","PW680","PS970","PA507","PG675","PY595","PE51","PH63","PL48","PT351","PR1","QA974","RE262","RO40","RU7","RW250","KN1","LC1","PM508","VC1","WS685","SM378","ST239","SA966","SN221","RS381","SC248","SL232","SG65","SX1","SK421","SI386","SB677","SO252","ZA27","KR82","SS211","ES34","LK94","SD249","SR597","SE46","CH41","SY963","TW886","TJ992","TZ255","TH66","TL670","TG228","TO676","TT1","TN216","TR90","TM993","TC1","TV688","UG256","UA380","AE971","GB44","US1","UY598","VI1","UZ998","VU678","VA379","VE58","VN84","WF681","YE967","ZM260","ZW263"].map((x) => ({ iso: x.slice(0, 2), cc: x.slice(2) }));
  const FRECUENTES = ["PE", "MX", "CO", "AR", "CL", "EC", "BO", "VE", "ES", "US"];
  let nombresPais = null;
  function nombrePais(iso) {
    try { nombresPais = nombresPais || new Intl.DisplayNames([LANG], { type: "region" }); return nombresPais.of(iso) || iso; }
    catch (_) { return iso; }
  }
  const bandera = (iso) => String.fromCodePoint(...[...iso].map((c) => 0x1f1a5 + c.charCodeAt(0)));
  function paisInicial() {
    try { const g = localStorage.getItem("scs_pais"); if (g && PAISES.some((p) => p.iso === g)) return g; } catch (_) {}
    const reg = ((navigator.language || "").split("-")[1] || "").toUpperCase();
    return PAISES.some((p) => p.iso === reg) ? reg : "PE";
  }
  // Prefijos donde el 0 inicial sí forma parte del número internacional.
  const CON_CERO = ["39", "225", "378", "379"];

  const ir = (v) => { S.vista = v; pintar(); };

  const VISTAS = {
    cargando: () => [el("div", { class: "spin" }), el("div", { class: "center muted" }, tt("conectando"))],

    vincular: () => {
      if (!S.paisIso) S.paisIso = paisInicial();
      const actual = () => PAISES.find((p) => p.iso === S.paisIso) || PAISES.find((p) => p.iso === "PE");
      const ver = el("span", { class: "cc-ver" });
      const sel = el("select", { class: "cc-sel", "aria-label": tt("cc") });
      const opcion = (p) => el("option", { value: p.iso }, `${bandera(p.iso)} ${nombrePais(p.iso)} (+${p.cc})`);
      const frec = FRECUENTES.map((i) => PAISES.find((p) => p.iso === i)).filter(Boolean);
      const resto = PAISES.slice().sort((a, b) => nombrePais(a.iso).localeCompare(nombrePais(b.iso), LANG));
      sel.append(el("optgroup", { label: tt("frecuentes") }, frec.map(opcion)), el("optgroup", { label: tt("todos") }, resto.map(opcion)));
      const mostrar = () => { const p = actual(); ver.textContent = `${bandera(p.iso)} +${p.cc}`; sel.value = p.iso; };
      sel.onchange = () => { S.paisIso = sel.value; try { localStorage.setItem("scs_pais", S.paisIso); } catch (_) {} mostrar(); };
      mostrar();
      const cc = el("div", { class: "cc" }, ver, sel);
      const num = el("input", { inputmode: "tel", placeholder: tt("num_ph"), value: S.numero, "aria-label": tt("num_aria") });
      const go = btn("link", tt("obtener"), "");
      const err = S.error ? el("div", { class: "err muted", style: "margin-top:10px" }, S.error) : null;
      go.onclick = async () => {
        S.pais = actual().cc; S.numero = num.value;
        let nac = num.value.replace(/\D/g, "");
        if (nac.startsWith(S.pais) && nac.length > S.pais.length + 6) nac = nac.slice(S.pais.length); // pegó el número con prefijo
        if (!CON_CERO.includes(S.pais)) nac = nac.replace(/^0+/, "");                         // 0 de larga distancia nacional
        const tel = S.pais + nac;
        if (nac.length < 4 || tel.length < 8) { S.error = tt("err_num"); return pintar(); }
        S.error = ""; go.disabled = true; go.replaceChildren(el("span", null, tt("pidiendo")));
        try { S.codigo = await pedirCodigo(tel); ir("codigo"); }
        catch (e) { log("error", "vincular:codigo", e); S.error = tt("err_cod", { e: e.message || e }); pintar(); }
      };
      return [
        big("link"),
        el("h2", { class: "center" }, tt("vinc_t")),
        el("div", { class: "muted center" }, tt("vinc_d")),
        el("div", { class: "card" }, el("div", { class: "muted", style: "margin-bottom:8px" }, tt("num_lbl")), el("div", { class: "row" }, cc, num), go, err),
        btn("refresh", tt("reiniciar"), "link", recargar),
        btn("open_in_new", tt("verweb"), "link", verWeb),
      ];
    },

    codigo: () => {
      const c = (S.codigo || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
      const cajas = el("div", { class: "codigo" }, ...c.split("").flatMap((ch, i) => (i === 4 ? [el("i"), el("span", null, ch)] : [el("span", null, ch)])));
      return [
        el("h2", { class: "center" }, tt("cod_t")),
        cajas,
        btn("content_copy", tt("copiar"), "sec", () => { N("copiar", c.slice(0, 4) + "-" + c.slice(4)); }),
        btn("open_in_new", tt("abrirwa"), "", () => N("abrirWhatsApp")),
        el("div", { class: "card" }, el("ol", null, el("li", null, tt("p1")), el("li", null, tt("p2")), el("li", null, tt("p3")), el("li", null, tt("p4")))),
        el("div", { class: "muted center" }, tt("cod_venc")),
        btn("refresh", tt("otro"), "link", () => { S.codigo = ""; ir("vincular"); }),
      ];
    },

    conectado: () => [
      big("check_circle"),
      el("h2", { class: "center" }, tt("conect_t")),
      el("div", { class: "muted center" }, tt("conect_d")),
      btn("arrow_back", tt("cerrar"), "", () => cerrar()),
      btn("open_in_new", tt("verweb"), "link", verWeb),
    ],

    chats: () => {
      const p = S.pend;
      const q = el("input", { placeholder: tt("buscar"), value: S.filtro });
      const lista = el("div");
      const dibujar = () => {
        const f = norm(q.value.trim());
        lista.replaceChildren();
        const yo = el("div", { class: "chat", onclick: () => enviar(null) }, el("div", { class: "av yo" }, ico("person")), el("div", { class: "n" }, el("b", null, tt("yo_t")), el("small", null, tt("yo_d"))));
        if (!f) lista.append(yo);
        const ch = S.chats.filter((c) => !f || norm(c.nombre).includes(f)).slice(0, 80);
        for (const c of ch) lista.append(el("div", { class: "chat", onclick: () => enviar(c) }, el("div", { class: "av" }, (c.nombre.trim()[0] || "?").toUpperCase()), el("div", { class: "n" }, el("b", null, c.nombre), el("small", null, c.grupo ? tt("grupo") : ""))));
        if (f && !ch.length) lista.append(el("div", { class: "muted center", style: "padding:20px" }, tt("nochat")));
      };
      q.oninput = () => { S.filtro = q.value; dibujar(); };
      dibujar();
      return [
        el("div", { class: "prev" }, el("img", { src: p.url }), el("div", null, el("b", null, tt("a_quien")), el("div", { class: "muted" }, tt("con_sonido", { s: p.info.segundosAudio || 1 })))),
        el("div", { style: "margin:14px 0 6px" }, q), lista,
      ];
    },

    enviando: () => [el("div", { class: "spin" }), el("div", { class: "center" }, S.envio && S.envio.paso || tt("enviando")), el("div", { class: "muted center" }, S.envio && S.envio.chat ? tt("a_chat", { c: S.envio.chat }) : "")],

    enviado: () => {
      const e = S.envio || {};
      return [
        big(e.conAudio ? "volume_up" : "error", e.conAudio ? "" : "warn"),
        el("h2", { class: "center " + (e.conAudio ? "ok" : "warn") }, e.conAudio ? tt("env_ok") : tt("env_sin")),
        el("div", { class: "muted center" }, tt("a_chat", { c: e.chat || tt("a_ti") })),
        e.conAudio ? null : el("div", { class: "muted center", style: "margin-top:8px" }, tt("sin_nota")),
        btn("send", tt("otro_chat"), "", () => ir("chats")),
        btn("arrow_back", tt("cerrar"), "sec", () => { N("terminado", true, ""); cerrar(); }),
        e.conAudio ? null : btn("content_copy", tt("copiar_reg"), "sec", () => N("registro")),
      ];
    },

    error: () => [
      big("error", "err"),
      el("h2", { class: "center err" }, tt("err_t")),
      el("div", { class: "muted center" }, S.error),
      btn("refresh", tt("reintentar"), "", () => ir(S.pend ? "chats" : "conectado")),
      btn("content_copy", tt("copiar_reg"), "sec", () => N("registro")),
      btn("arrow_back", tt("cerrar"), "sec", () => cerrar()),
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
    S.envio = { chat: item ? item.nombre : tt("ti"), paso: tt("paso1") };
    ir("enviando");
    const paso = (t) => { S.envio.paso = t; if (S.vista === "enviando") pintar(); };
    try {
      W.hookWALogger();
      if (!W.forceSoundStickers()) log("warn", "publicar:gating", "sin forzar");
      const chat = item ? item.c : await W.getSelfChat();
      paso(tt("paso2"));
      const sa = await W.uploadAudio(p.ogg, p.info.segundosAudio || 1, chat);
      paso(tt("paso3"));
      const msg = await W.sendSticker(chat, p.webp, p.info, sa);
      paso(tt("paso4"));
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
