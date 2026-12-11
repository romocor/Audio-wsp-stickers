package pe.romocor.audiostickers;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.JSArray;

import androidx.activity.result.ActivityResult;
import android.database.Cursor;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Guarda los archivos creados en la galería / Música / Descargas (MediaStore)
 * y los comparte con el menú de Android o directo a WhatsApp.
 */
@CapacitorPlugin(name = "Archivos")
public class ArchivosPlugin extends Plugin {

    private static final String CARPETA = "StickersConSonido";
    private static final String[] WHATSAPP = {"com.whatsapp", "com.whatsapp.w4b"};

    @PluginMethod
    public void guardar(PluginCall call) {
        String b64 = call.getString("base64");
        String nombre = call.getString("nombre", "sticker.mp4");
        String mime = call.getString("mime", "video/mp4");
        if (b64 == null) { call.reject("Falta el archivo"); return; }
        try {
            byte[] datos = Base64.decode(b64, Base64.DEFAULT);
            String ruta;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                Uri coleccion;
                String raiz;
                if (mime.startsWith("video/")) {
                    coleccion = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    raiz = Environment.DIRECTORY_MOVIES;
                } else if (mime.startsWith("audio/")) {
                    coleccion = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    raiz = Environment.DIRECTORY_MUSIC;
                } else if (mime.startsWith("image/")) {
                    coleccion = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    raiz = Environment.DIRECTORY_PICTURES;
                } else {
                    coleccion = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    raiz = Environment.DIRECTORY_DOWNLOADS;
                }
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, nombre);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, raiz + "/" + CARPETA);
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri uri = cr.insert(coleccion, v);
                if (uri == null) throw new Exception("Android no creó el archivo");
                try (OutputStream os = cr.openOutputStream(uri)) { os.write(datos); }
                v.clear();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(uri, v, null, null);
                ruta = raiz + "/" + CARPETA + "/" + nombre;
            } else {
                String tipo = mime.startsWith("video/") ? Environment.DIRECTORY_MOVIES
                        : mime.startsWith("audio/") ? Environment.DIRECTORY_MUSIC
                        : mime.startsWith("image/") ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
                File dir = new File(Environment.getExternalStoragePublicDirectory(tipo), CARPETA);
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("No se pudo crear la carpeta " + dir);
                File f = new File(dir, nombre);
                try (FileOutputStream os = new FileOutputStream(f)) { os.write(datos); }
                MediaScannerConnection.scanFile(getContext(), new String[]{f.getAbsolutePath()}, new String[]{mime}, null);
                ruta = tipo + "/" + CARPETA + "/" + nombre;
            }
            JSObject r = new JSObject();
            r.put("ruta", ruta);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("No se pudo guardar: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void compartir(PluginCall call) {
        String b64 = call.getString("base64");
        String nombre = call.getString("nombre", "sticker.mp4");
        String mime = call.getString("mime", "video/mp4");
        boolean aWhatsApp = Boolean.TRUE.equals(call.getBoolean("whatsapp", false));
        if (b64 == null) { call.reject("Falta el archivo"); return; }
        try {
            File dir = new File(getContext().getCacheDir(), "compartir");
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, nombre);
            try (FileOutputStream os = new FileOutputStream(f)) { os.write(Base64.decode(b64, Base64.DEFAULT)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType(mime);
            i.putExtra(Intent.EXTRA_STREAM, uri);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String pkg = aWhatsApp ? paqueteWhatsApp() : null;
            if (pkg != null) {
                i.setPackage(pkg);
                getActivity().startActivity(i);
            } else {
                getActivity().startActivity(Intent.createChooser(i, "Compartir"));
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo compartir: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void abrirWhatsApp(PluginCall call) {
        String pkg = paqueteWhatsApp();
        if (pkg == null) { call.reject("WhatsApp no está instalado"); return; }
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(pkg);
        if (i == null) { call.reject("No se pudo abrir WhatsApp"); return; }
        getActivity().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void abrirWhatsAppWeb(PluginCall call) {
        Intent i = new Intent(getContext(), WaWebActivity.class);
        i.putExtra("idioma", call.getString("idioma", "es"));
        getActivity().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void enviarSticker(PluginCall call) {
        String webp = call.getString("webp"), ogg = call.getString("ogg"), info = call.getString("info", "{}");
        if (webp == null || ogg == null) { call.reject("Falta el sticker o el audio"); return; }
        try {
            File dir = new File(getContext().getCacheDir(), "envio");
            if (!dir.exists()) dir.mkdirs();
            escribir(new File(dir, "sticker.webp"), Base64.decode(webp, Base64.DEFAULT));
            escribir(new File(dir, "sonido.ogg"), Base64.decode(ogg, Base64.DEFAULT));
            escribir(new File(dir, "info.json"), info.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            Intent i = new Intent(getContext(), WaWebActivity.class);
            i.putExtra("enviar", true);
            i.putExtra("idioma", call.getString("idioma", "es"));
            i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo preparar el envío: " + e.getMessage(), e);
        }
    }

    private static void escribir(File f, byte[] d) throws Exception {
        try (FileOutputStream os = new FileOutputStream(f)) { os.write(d); }
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("whatsapp", paqueteWhatsApp());
        r.put("android", Build.VERSION.SDK_INT);
        call.resolve(r);
    }


    // ================================================================ paquetes de stickers
    private JSObject respuesta(JSONObject todo) throws Exception {
        JSObject r = new JSObject();
        r.put("json", todo.toString());
        r.put("base", StickerStore.base(getContext()).getAbsolutePath());
        return r;
    }

    @PluginMethod
    public void paquetes(PluginCall call) {
        try { call.resolve(respuesta(StickerStore.leer(getContext()))); } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void crearPaquete(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            JSONObject p = new JSONObject();
            String id = "p" + System.currentTimeMillis();
            p.put("id", id);
            p.put("nombre", call.getString("nombre", "Mis stickers"));
            p.put("autor", call.getString("autor", ""));
            p.put("version", 1);
            p.put("stickers", new JSONArray());
            todo.getJSONArray("paquetes").put(p);
            StickerStore.carpeta(getContext(), id);
            StickerStore.guardar(getContext(), todo);
            JSObject r = respuesta(todo); r.put("id", id); call.resolve(r);
        } catch (Exception e) { call.reject("No se pudo crear el paquete: " + e.getMessage(), e); }
    }

    @PluginMethod
    public void editarPaquete(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            JSONObject p = StickerStore.paquete(todo, call.getString("id", ""));
            if (p == null) { call.reject("No existe el paquete"); return; }
            if (call.hasOption("nombre")) p.put("nombre", call.getString("nombre"));
            if (call.hasOption("autor")) p.put("autor", call.getString("autor"));
            StickerStore.subirVersion(p);
            StickerStore.guardar(getContext(), todo);
            call.resolve(respuesta(todo));
        } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void borrarPaquete(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            String id = call.getString("id", "");
            JSONArray a = todo.getJSONArray("paquetes"), b = new JSONArray();
            for (int i = 0; i < a.length(); i++) if (!id.equals(a.getJSONObject(i).optString("id"))) b.put(a.getJSONObject(i));
            todo.put("paquetes", b);
            StickerStore.guardar(getContext(), todo);
            StickerStore.borrarCarpeta(StickerStore.carpeta(getContext(), id));
            call.resolve(respuesta(todo));
        } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void guardarSticker(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            JSONObject p = StickerStore.paquete(todo, call.getString("packId", ""));
            if (p == null) { call.reject("No existe el paquete"); return; }
            JSONArray st = p.getJSONArray("stickers");
            if (st.length() >= 30) { call.reject("El paquete ya tiene 30 stickers (máximo de WhatsApp). Crea otro paquete."); return; }
            String id = "s" + System.currentTimeMillis();
            File dir = StickerStore.carpeta(getContext(), p.getString("id"));
            StickerStore.escribir(new File(dir, id + ".webp"), Base64.decode(call.getString("webp", ""), Base64.DEFAULT));
            String ogg = call.getString("ogg");
            if (ogg != null && !ogg.isEmpty()) StickerStore.escribir(new File(dir, id + ".ogg"), Base64.decode(ogg, Base64.DEFAULT));
            JSONObject s = new JSONObject();
            s.put("id", id);
            s.put("nombre", call.getString("nombre", "Sticker con sonido"));
            s.put("emojis", new JSONArray(call.getArray("emojis", new JSArray()).toString()));
            s.put("info", new JSONObject(call.getString("info", "{}")));
            s.put("sonido", ogg != null && !ogg.isEmpty());
            s.put("creado", System.currentTimeMillis());
            st.put(s);
            String tray = call.getString("tray");
            if (tray != null && !tray.isEmpty() && (st.length() == 1 || !new File(dir, "tray.png").exists()))
                StickerStore.escribir(new File(dir, "tray.png"), Base64.decode(tray, Base64.DEFAULT));
            StickerStore.subirVersion(p);
            StickerStore.guardar(getContext(), todo);
            JSObject r = respuesta(todo); r.put("id", id); call.resolve(r);
        } catch (Exception e) { call.reject("No se pudo guardar el sticker: " + e.getMessage(), e); }
    }

    @PluginMethod
    public void borrarSticker(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            JSONObject p = StickerStore.paquete(todo, call.getString("packId", ""));
            if (p == null) { call.reject("No existe el paquete"); return; }
            String sid = call.getString("stickerId", "");
            JSONArray a = p.getJSONArray("stickers"), b = new JSONArray();
            for (int i = 0; i < a.length(); i++) if (!sid.equals(a.getJSONObject(i).optString("id"))) b.put(a.getJSONObject(i));
            p.put("stickers", b);
            File dir = StickerStore.carpeta(getContext(), p.getString("id"));
            new File(dir, sid + ".webp").delete(); new File(dir, sid + ".ogg").delete();
            StickerStore.subirVersion(p);
            StickerStore.guardar(getContext(), todo);
            call.resolve(respuesta(todo));
        } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void moverSticker(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            JSONObject de = StickerStore.paquete(todo, call.getString("desde", "")), a = StickerStore.paquete(todo, call.getString("hacia", ""));
            if (de == null || a == null) { call.reject("No existe el paquete"); return; }
            if (a.getJSONArray("stickers").length() >= 30) { call.reject("El paquete destino ya tiene 30 stickers"); return; }
            String sid = call.getString("stickerId", "");
            JSONArray src = de.getJSONArray("stickers"), rest = new JSONArray();
            JSONObject mov = null;
            for (int i = 0; i < src.length(); i++) { JSONObject s = src.getJSONObject(i); if (sid.equals(s.optString("id"))) mov = s; else rest.put(s); }
            if (mov == null) { call.reject("No existe el sticker"); return; }
            File d1 = StickerStore.carpeta(getContext(), de.getString("id")), d2 = StickerStore.carpeta(getContext(), a.getString("id"));
            for (String ext : new String[]{".webp", ".ogg"}) { File f = new File(d1, sid + ext); if (f.exists()) f.renameTo(new File(d2, sid + ext)); }
            if (!new File(d2, "tray.png").exists() && new File(d1, "tray.png").exists())
                java.nio.file.Files.copy(new File(d1, "tray.png").toPath(), new File(d2, "tray.png").toPath());
            de.put("stickers", rest); a.getJSONArray("stickers").put(mov);
            StickerStore.subirVersion(de); StickerStore.subirVersion(a);
            StickerStore.guardar(getContext(), todo);
            call.resolve(respuesta(todo));
        } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void guardarTray(PluginCall call) {
        try {
            JSONObject todo = StickerStore.leer(getContext());
            JSONObject p = StickerStore.paquete(todo, call.getString("packId", ""));
            if (p == null) { call.reject("No existe el paquete"); return; }
            StickerStore.escribir(new File(StickerStore.carpeta(getContext(), p.getString("id")), "tray.png"), Base64.decode(call.getString("png", ""), Base64.DEFAULT));
            StickerStore.subirVersion(p);
            StickerStore.guardar(getContext(), todo);
            call.resolve(respuesta(todo));
        } catch (Exception e) { call.reject(e.getMessage(), e); }
    }

    @PluginMethod
    public void agregarAWhatsApp(PluginCall call) {
        try {
            JSONObject p = StickerStore.paquete(StickerStore.leer(getContext()), call.getString("packId", ""));
            if (p == null) { call.reject("No existe el paquete"); return; }
            int n = p.getJSONArray("stickers").length();
            if (n < 3) { call.reject("WhatsApp pide al menos 3 stickers por paquete (tienes " + n + ")."); return; }
            if (paqueteWhatsApp() == null) { call.reject("WhatsApp no está instalado"); return; }
            Intent i = new Intent("com.whatsapp.intent.action.ENABLE_STICKER_PACK");
            i.putExtra("sticker_pack_id", p.getString("id"));
            i.putExtra("sticker_pack_authority", getContext().getPackageName() + ".stickers");
            i.putExtra("sticker_pack_name", p.optString("nombre", "Mis stickers"));
            startActivityForResult(call, i, "resultadoAgregar");
        } catch (Exception e) { call.reject("No se pudo abrir WhatsApp: " + e.getMessage(), e); }
    }

    @ActivityCallback
    private void resultadoAgregar(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject r = new JSObject();
        r.put("ok", result.getResultCode() == android.app.Activity.RESULT_OK);
        Intent d = result.getData();
        if (d != null && d.getStringExtra("validation_error") != null) r.put("error", d.getStringExtra("validation_error"));
        call.resolve(r);
    }

    @PluginMethod
    public void estadoPaquete(PluginCall call) {
        JSObject r = new JSObject();
        String id = call.getString("packId", "");
        boolean agregado = false;
        for (String prov : new String[]{"com.whatsapp.provider.sticker_whitelist_check", "com.whatsapp.w4b.provider.sticker_whitelist_check"}) {
            try {
                Uri u = new Uri.Builder().scheme("content").authority(prov).appendPath("is_whitelisted")
                        .appendQueryParameter("authority", getContext().getPackageName() + ".stickers")
                        .appendQueryParameter("identifier", id).build();
                try (Cursor c = getContext().getContentResolver().query(u, null, null, null, null)) {
                    if (c != null && c.moveToFirst()) agregado |= c.getInt(c.getColumnIndexOrThrow("result")) == 1;
                }
            } catch (Exception ignored) { }
        }
        r.put("agregado", agregado);
        call.resolve(r);
    }

    @PluginMethod
    public void enviarGuardado(PluginCall call) {
        try {
            JSONObject p = StickerStore.paquete(StickerStore.leer(getContext()), call.getString("packId", ""));
            if (p == null) { call.reject("No existe el paquete"); return; }
            String sid = call.getString("stickerId", "");
            JSONObject s = null;
            JSONArray a = p.getJSONArray("stickers");
            for (int i = 0; i < a.length(); i++) if (sid.equals(a.getJSONObject(i).optString("id"))) s = a.getJSONObject(i);
            if (s == null) { call.reject("No existe el sticker"); return; }
            File d = StickerStore.carpeta(getContext(), p.getString("id"));
            File ogg = new File(d, sid + ".ogg");
            if (!ogg.exists()) { call.reject("Este sticker no tiene sonido"); return; }
            File dir = new File(getContext().getCacheDir(), "envio");
            if (!dir.exists()) dir.mkdirs();
            java.nio.file.Files.copy(new File(d, sid + ".webp").toPath(), new File(dir, "sticker.webp").toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            java.nio.file.Files.copy(ogg.toPath(), new File(dir, "sonido.ogg").toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            escribir(new File(dir, "info.json"), s.optJSONObject("info") != null ? s.getJSONObject("info").toString().getBytes(java.nio.charset.StandardCharsets.UTF_8) : "{}".getBytes());
            Intent i = new Intent(getContext(), WaWebActivity.class);
            i.putExtra("enviar", true);
            i.putExtra("idioma", call.getString("idioma", "es"));
            i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) { call.reject("No se pudo preparar el envío: " + e.getMessage(), e); }
    }

    private String paqueteWhatsApp() {
        PackageManager pm = getContext().getPackageManager();
        for (String p : WHATSAPP) {
            try { pm.getPackageInfo(p, 0); return p; } catch (PackageManager.NameNotFoundException ignored) { }
        }
        return null;
    }
}
