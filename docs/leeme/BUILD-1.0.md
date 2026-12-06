# BUILD-1.0 · Stickers con Sonido 1.0.0 (versionCode 1)

- Fecha: 2026-12-05
- Commit fuente: 7e7f0b8 · run de Actions 47595378540 (rama `ci-salida`)
- Paquete: `pe.romocor.audiostickers` · minSdk 29 (Android 10) · targetSdk 35 · Capacitor 7.6.11
- APK: `StickersConSonido-1.0.0.apk` · SHA-256 `1c7a0d0e9d01b13dd413d939c6e655174e50984601f19ef54c350af5c7c97041`
- Firma: esquema v3 · certificado `CN=Stickers con Sonido, O=romocor, L=Lima, C=PE`
  · SHA-256 del certificado `a2ec75f4a88a5a4da536afff578891f640546aa90f21dd2615e86d9ec7693066`
- Keystore `stickers.jks` (alias `stickers`) guardado aparte, **fuera del repositorio**; la contraseña solo
  se usa como variable de entorno `STK_KS_PASS`. Las próximas versiones deben firmarse con este mismo keystore.

## Contenido
- Video, foto o GIF + sonido → MP4 512×512 (o proporción original) H.264 + AAC/Opus, hasta 10 s.
- Sonido: biblioteca de 126 sonidos sintetizados (8 categorías), música propia, grabación con micrófono,
  mezcla con el audio original del video, desvanecido al final.
- Guardar en la galería (Películas/StickersConSonido), compartir, guardar solo el audio (Música/StickersConSonido).

## Probado
- Chrome de escritorio (headless): 4 flujos (video+biblioteca, foto+canción, GIF+melodía, video con su audio)
  → MP4 válidos (ffprobe), 143/144 cuadros distintos en video. Biblioteca: 126/126 sonidos sin errores.
- Pendiente: instalación y prueba en un teléfono real (WebCodecs/AAC del WebView, guardar en galería,
  flujo de sticker con sonido de WhatsApp).
