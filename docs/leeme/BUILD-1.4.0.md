# Versión 1.4.0 — rediseño

- **Barra de navegación** inferior: *Crear* y *Mis stickers*. Los ajustes pasan a la tuerca de la cabecera.
- **Ajustes**: idioma (español / English), ayuda («¿Cómo funciona?» y cómo vincular), acerca de y la firma *Creada por broro*.
- **Crear en dos pasos**: 1 · Elegir (video/foto/GIF + sonido) y 2 · Editar (encuadre, ajustes del sonido, texto).
  *Vista previa* y *Crear sticker* viven juntos en una barra fija del paso 2 (antes la vista previa estaba dentro de Sonido).
- **Pantalla de carga** al iniciar (verde, con el logo y la firma).
- **Pantalla de vinculación de WhatsApp** (`web/wa/conexion.js`): ahora clara como el resto de la app (sigue el modo oscuro del
  sistema), con íconos Material y en el idioma elegido (la app se lo pasa a `WaWebActivity` con el extra `idioma`).
- **Íconos Material** en SVG propio (sin fuentes de internet) y tipografía **Poppins** incluida en `web/fonts/`.
  Los emojis de la interfaz se sustituyeron por íconos; los emojis de los sonidos y de los stickers se mantienen (son datos).
- **Idiomas**: `web/js/i18n.js` (es/en). Los nombres de los 126 sonidos y los mensajes de progreso del motor de conversión
  siguen en español.
- Estilos nuevos en `web/css/tema.css` (cargado después de `app.css`).

Pendiente: los íconos son *Material Icons* (contorno) porque al preparar esta versión no había internet para bajar
*Material Symbols*; `tools/iconos.mjs` los cambia por los oficiales con un comando.
