# BUILD-1.1 · Stickers con Sonido 1.1.0 (versionCode 2)

- Fecha: 2026-12-05 · commit 226d825 · run 47596691267
- APK: `StickersConSonido-1.1.0.apk` · SHA-256 `0541caed448f1010fb2fb54ad703f3d06b0d1357db63b16e9d600c2ab60c3504`
- Firmado con el mismo keystore que BUILD-1.0 (cert SHA-256 `a2ec75f4…7693066`): se instala encima.

## Cambios
- Envío directo: WhatsApp Web dentro de la app (`WaWebActivity`) con el motor de la extensión inyectado.
  Vinculación por código de número de teléfono. Botón flotante 🔊 Sticker. Envía el sticker con
  `stickerAudio` sin depender del botón 🔊 del creador de stickers de WhatsApp.
- Motivo: en la cuenta de Robert el editor de stickers aún no muestra el botón de audio (despliegue gradual).

## Pendiente de probar en teléfono
- Que web.whatsapp.com cargue en el WebView con user agent de escritorio y vincule por código.
- Selector de archivos, micrófono y envío/reenvío del sticker.
