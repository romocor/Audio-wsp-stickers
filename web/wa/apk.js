// Solo en la APK: avisa al terminar si el sticker salió con sonido.
(() => {
  const W = window.WAAS;
  if (!W || !W.onLog || W._apkHooks) return;
  W._apkHooks = true;
  W.onLog((e) => {
    if (e.event === "envio:resultado") {
      const d = e.data || {};
      const msg = !d.ok ? "❌ WhatsApp no envió el sticker (" + d.resultado + "). Toca 📋 y pásale el registro a Claude."
        : d.msgTieneStickerAudio ? "✅ Sticker enviado CON sonido a tu chat «Tú». En el celular márcalo con ⭐ para guardarlo."
        : "⚠️ El sticker salió pero WhatsApp le quitó el sonido. Toca 📋 (copiar registro) y pégaselo a Claude.";
      setTimeout(() => alert(msg), 400);
    }
    if (e.event === "gating:forzar" && e.data && e.data.activo === false) setTimeout(() => alert("⚠️ No se pudo activar los stickers con sonido en esta versión de WhatsApp Web. Toca 📋 y pásale el registro a Claude."), 400);
  });
})();
