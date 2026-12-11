# BUILD-1.3 · Stickers con Sonido 1.3.0 (versionCode 7)

- Fecha: 2026-12-09 · commit 717bb3a · run 48264568213 · Releases › v1.3.0
- APK: `StickersConSonido-1.3.0.apk` · SHA-256 `36ec3ec0632633d55fae797064c0f1860aa800da754acb876f9d6feb500762ef`
- Firma: llave temporal de CI (faltan los secretos STK_KS_B64 / STK_KS_PASS) → hay que desinstalar la versión anterior.

## Cambios
- Interfaz nueva: Crear / Sonidos / Mis stickers (tema oscuro).
- Lienzo 512×512: arrastrar, pellizcar, Rellenar/Ajustar, texto arriba/abajo, recorte ≤ 10 s, vista previa con sonido.
- Paquetes con nombre y autor; "Añadir a WhatsApp" por la API oficial (StickersProvider propio). Stickers 512×512,
  ≤ 500 KB, animados (≥ 2 cuadros). Los paquetes no llevan sonido (límite de WhatsApp).
- "Enviar con sonido": pantalla propia sobre WhatsApp Web (vincular por código, elegir chat, resultado).
- Corrección: se libera el video de la vista previa al convertir (MEDIA_ELEMENT_ERROR en Android).

## Probado
- Chrome headless: 3 stickers (video, foto, GIF) con zoom/texto → paquete 3/30; pantalla de conexión con
  WhatsApp Web simulado (código, chats, enviado). Compilación en Actions OK.
- Pendiente en teléfono: vinculación real por código (API interna WAWebAltDeviceLinkingApi, con respaldo por
  pantalla), añadir paquete a WhatsApp, envío con sonido.
