# BUILD-1.3.1

- versionCode 8 · versionName 1.3.1 · commit cd3e805 · CI run 48268009198 (success)
- Firma: clave temporal de CI (SHA-256 698bf80f…d1d811) → desinstalar la versión anterior antes de instalar.
  Para dejar de desinstalar: configurar los secretos STK_KS_B64 / STK_KS_PASS / STK_KS_ALIAS.

## Cambios
- Vuelve el diseño claro de 1.2 (tarjetas 1-4); "Mis stickers" se abre como pantalla aparte.
- Envío con sonido: WhatsApp Web vuelve a cargar convert.js (corrige "Cannot read properties of undefined (reading 'sha256b64')").
- Paquete a WhatsApp: autor obligatorio; verificador previo (autor, 3-30 stickers, 512×512, ≤500 KB, animado,
  ≤10 s, cuadros ≥8 ms, ícono 96×96 ≤50 KB); el proveedor pone nombre/autor por defecto si llegan vacíos.

## Pendiente de verificar en el teléfono
- Que WhatsApp acepte el paquete (antes: handleStickerPackPreviewResult/failed con "Sin autor").
- Envío con sonido por WhatsApp Web.
