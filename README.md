# Stickers con Sonido (APK)

App Android para crear stickers de WhatsApp **con sonido**:

- **Crear** en dos pasos: **1 · Elegir** (video, foto o GIF y el sonido) y **2 · Editar** (encuadre de 512 × 512, tamaño
  estándar de sticker: arrastra para mover, pellizca para zoom, *Rellenar* / *Ajustar*; recorte de hasta 10 s, ajustes del
  sonido y texto encima). La **vista previa** y el botón **Crear sticker** están juntos en la barra de abajo del paso 2.
- **Sonidos**: 126 sonidos sintetizados en la app (libres de derechos; melodías de dominio público), tu propio
  audio, grabación con el micrófono o el audio original del video.
- **Mis stickers** (barra de navegación): paquetes con nombre y autor. *Añadir a WhatsApp* los publica con la API oficial
  de paquetes (3–30 stickers, 512 × 512, ≤ 500 KB; WhatsApp no admite sonido en paquetes). *Enviar con sonido* los envía
  con su audio por WhatsApp Web, con una pantalla propia (clara, con íconos Material) para vincular por código y elegir el chat.
- **Ajustes** (la tuerca): idioma (español / English), ayuda y acerca de, firmado «Creada por broro».
- Pantalla de carga al iniciar, diseño basado en Figma (NeuroSpace › StickerSound) con tipografía Poppins.

## Íconos
La interfaz usa íconos Material (contorno, 24 px) en SVG propio, sin cargar fuentes de internet: `web/js/iconos.js` y el
sprite de `web/index.html`. Para cambiarlos a los oficiales de **Material Symbols** (hace falta internet):
`npm i --no-save @material-symbols/svg-400 && node tools/iconos.mjs`.
Los emojis que se ven son datos (los de los sonidos y los que acompañan a cada sticker en WhatsApp).

Código propio salvo Capacitor (MIT) y mp4-muxer (MIT). El proveedor de paquetes (`StickersProvider.java`) está
escrito desde cero siguiendo la especificación pública de WhatsApp.

## Compilar y descargar el APK
GitHub Actions (`.github/workflows/apk.yml`) compila y **firma** el APK en cada push a `main` y lo publica en
**Releases** (`v<VERSION_NAME>`), que no usa la cuota de artefactos. En *Actions* queda además una copia por 3 días.
Los registros de cada compilación quedan en la rama `ci-salida`.

**Firma estable (para instalar una versión encima de otra).** En el repo: *Settings › Secrets and variables › Actions*,
crea estos secretos:

| Secreto | Valor |
|---|---|
| `STK_KS_B64` | `stickers.jks` en base64 (PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("stickers.jks")) \| Set-Clipboard`) |
| `STK_KS_PASS` | contraseña del keystore |
| `STK_KS_ALIAS` | (opcional) alias; por defecto `stickers` |

Sin esos secretos el workflow firma con una llave temporal: el APK se instala, pero para actualizar hay que desinstalar
la versión anterior. El keystore **no va al repositorio**.
Para una versión nueva sube `VERSION_CODE` y `VERSION_NAME` en el workflow.

App no oficial, sin relación con WhatsApp ni Meta. mp4-muxer © Vanilagy (MIT). Poppins © Indian Type Foundry (SIL OFL 1.1).
