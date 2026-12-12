# BUILD-1.4.3

- versionCode 12 · versionName 1.4.3 · firma permanente (secretos STK_KS_*)

## Cambio: código de país al vincular WhatsApp
- El campo fijo «+51» pasa a ser un selector con 241 países (bandera, nombre y prefijo).
  Los nombres salen del sistema (Intl.DisplayNames) en el idioma de la app.
- Arriba van los frecuentes (Perú, México, Colombia, Argentina, Chile, Ecuador, Bolivia, Venezuela, España, EE. UU.).
- País inicial: el último elegido o la región del idioma del teléfono (Perú si no se puede saber).
- El número se limpia: quita el prefijo si se pegó con él y el 0 inicial de larga distancia
  (salvo Italia, Costa de Marfil, San Marino y Vaticano, donde el 0 forma parte del número).
