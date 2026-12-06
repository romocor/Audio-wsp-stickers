# Stickers con Sonido (APK)

App Android para crear stickers de WhatsApp con sonido: eliges un **video, foto o GIF**, le pones
**música** (tuya, grabada o de la biblioteca de 126 sonidos libres) y la app genera un **video MP4
cuadrado** con ese audio. Luego, en WhatsApp: Stickers → Crear → elegir el video → 🔊 mantener audio original.

- Todo se procesa en el teléfono (WebCodecs + mp4-muxer); nada se sube a internet.
- Biblioteca: `web/js/biblioteca.js`, 126 sonidos sintetizados en la app (efectos, voces, animales,
  videojuegos, alertas, fanfarrias) y melodías de dominio público tocadas nota por nota. Libres de derechos.
- Nativo: `android/.../ArchivosPlugin.java` guarda en la galería (MediaStore) y comparte (FileProvider).

## Compilar
GitHub Actions (`.github/workflows/apk.yml`) compila el APK **sin firmar** en cada push a `main`
y lo publica en la rama `ci-salida` (junto con `apksigner.jar` y los logs). La firma se hace aparte:

```bash
export STK_KS_PASS=...   # nunca en un archivo versionado
java -jar apksigner.jar sign --ks stickers.jks --ks-key-alias stickers \
  --ks-pass env:STK_KS_PASS --key-pass env:STK_KS_PASS \
  --out stickers-con-sonido-X.Y.Z.apk stickers-con-sonido-X.Y.Z-sin-firmar.apk
```

El keystore (`stickers.jks`) **no va al repositorio**; sin él no se puede instalar una versión encima de otra.
Para una versión nueva sube `VERSION_CODE` y `VERSION_NAME` en el workflow.

App no oficial, sin relación con WhatsApp ni Meta. mp4-muxer © Vanilagy (MIT).
