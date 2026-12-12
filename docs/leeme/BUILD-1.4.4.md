# BUILD-1.4.4

- versionCode 13 · versionName 1.4.4 · firma permanente (secretos STK_KS_*)

## Problemas (video del 11/12)
- Un tramo de 8 s con movimiento fallaba: «No cabe en 495 KB ni con la calidad mínima (518 KB)».
- Crear un sticker tardaba mucho: la lectura de cuadros saltaba cuadro por cuadro (cada salto
  decodifica desde el último cuadro clave) → ~40 s solo en leer 8 s de video.

## Cambios
- Lectura rápida con WebCodecs: lector MP4 propio (moov/trak/stbl, rotación, lista de edición;
  H.264 y HEVC) + VideoDecoder solo del tramo. Respaldo: reproducción a 1x, luego saltos.
- Codificación del paquete que nunca falla: si no cabe, corrige la estimación con el peso real
  y prueba la siguiente opción (menos calidad y, si hace falta, menos fps) hasta 5 fps.
- Corte temprano: a partir del 20 % se proyecta el peso; si no va a caber se corta y se reintenta.
- 4 cuadros se comprimen en paralelo; en reintentos se reutilizan las zonas que cambian.
- Si sobra espacio, un intento más con mejor calidad.

## Pruebas (Chrome escritorio, mismo equipo)
| Video | 1.4.3 | 1.4.4 |
|---|---|---|
| 8 s con movimiento en toda la imagen | 48 s | 7 s (20 fps) |
| 6 s fondo quieto + objeto | 18 s | 5 s (30 fps) |
| 6 s con ruido (peor caso) | 44 s | 6 s (12 fps) |
| Video girado (celular vertical) | — | igual orientación que el reproductor |
