# Stickers con Sonido (APK)

App Android para crear stickers de WhatsApp con sonido: eliges un **video, foto o GIF**, le pones
**música** (tuya, grabada o de la biblioteca de 126 sonidos libres) y la app genera un **video MP4
cuadrado** con ese audio. Luego, en WhatsApp: Stickers → Crear → elegir el video → 🔊 mantener audio original.

- Todo se procesa en el teléfono (WebCodecs + mp4-muxer); nada se sube a internet.
- Biblioteca: `web/js/biblioteca.js`, 126 sonidos sintetizados en la app (efectos, voces, animales,
  videojuegos, alertas, fanfarrias) y melodías de dominio público tocadas nota por nota. Libres de derechos.
- Nativo: `android/.../ArchivosPlugin.java` guarda en la galería (MediaStore) y comparte (FileProvider).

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

App no oficial, sin relación con WhatsApp ni Meta. mp4-muxer © Vanilagy (MIT).
