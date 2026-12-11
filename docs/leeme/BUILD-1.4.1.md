# BUILD-1.4.1

- versionCode 10 · versionName 1.4.1 · firma permanente (secretos STK_KS_*, SHA-256 a2ec75f4…7693066)

## Cambio: stickers fluidos (antes salían a 5-12 fps)
- Los cuadros capturados se guardan comprimidos (WebP 0,92) en vez de bitmaps de 1 MB: se captura
  a la fluidez del video (hasta 30 fps, 10 s) sin agotar memoria.
- Cuadros parciales: cada cuadro del WebP animado guarda solo el rectángulo que cambió; con fondo
  quieto el sticker cabe a 25-30 fps dentro de los 500 KB de WhatsApp.
- Selección automática: en modo paquete prioriza fps y baja la calidad antes que la fluidez
  (penaliza calidad < 0,30). La codificación empieza en la calidad estimada.

## Pruebas (Chrome escritorio, 512 px, ≤ 495 KB)
| Video (6 s) | 1.4.0 | 1.4.1 |
|---|---|---|
| Fondo quieto + objeto en movimiento | 12 fps | 30 fps, calidad 75, 297 KB |
| Barras de color con línea móvil | 12 fps | 25 fps, calidad 25, 436 KB |
| Fractal con ruido (peor caso) | 5 fps | 15 fps, calidad 15, 478 KB |
| Animación 10 s simple | 10 fps | 30 fps, 78 KB |
