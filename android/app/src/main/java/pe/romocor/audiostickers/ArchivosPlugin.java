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
        getActivity().startActivity(new Intent(getContext(), WaWebActivity.class));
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

    private String paqueteWhatsApp() {
        PackageManager pm = getContext().getPackageManager();
        for (String p : WHATSAPP) {
            try { pm.getPackageInfo(p, 0); return p; } catch (PackageManager.NameNotFoundException ignored) { }
        }
        return null;
    }
}
