package pe.romocor.audiostickers;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * Paquetes y stickers guardados en la app: files/stickers/paquetes.json + una carpeta por paquete
 * con <id>.webp (sticker 512×512), <id>.ogg (sonido) y tray.png (ícono 96×96).
 */
public final class StickerStore {
    private StickerStore() { }

    public static synchronized File base(Context c) {
        File d = new File(c.getFilesDir(), "stickers");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    public static synchronized JSONObject leer(Context c) {
        try {
            File f = new File(base(c), "paquetes.json");
            if (f.exists()) return new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
        } catch (Exception ignored) { }
        JSONObject o = new JSONObject();
        try { o.put("paquetes", new JSONArray()); } catch (Exception ignored) { }
        return o;
    }

    public static synchronized void guardar(Context c, JSONObject o) throws Exception {
        File tmp = new File(base(c), "paquetes.json.tmp");
        try (FileOutputStream os = new FileOutputStream(tmp)) { os.write(o.toString().getBytes(StandardCharsets.UTF_8)); }
        File f = new File(base(c), "paquetes.json");
        if (!tmp.renameTo(f)) { f.delete(); if (!tmp.renameTo(f)) throw new Exception("No se pudo guardar el índice"); }
    }

    public static JSONObject paquete(JSONObject o, String id) {
        JSONArray a = o.optJSONArray("paquetes");
        if (a == null) return null;
        for (int i = 0; i < a.length(); i++) {
            JSONObject p = a.optJSONObject(i);
            if (p != null && id.equals(p.optString("id"))) return p;
        }
        return null;
    }

    public static File carpeta(Context c, String packId) {
        File d = new File(base(c), packId.replaceAll("[^A-Za-z0-9_.-]", "_"));
        if (!d.exists()) d.mkdirs();
        return d;
    }

    public static void escribir(File f, byte[] datos) throws Exception {
        try (FileOutputStream os = new FileOutputStream(f)) { os.write(datos); }
    }

    public static void subirVersion(JSONObject p) throws Exception {
        p.put("version", p.optInt("version", 1) + 1);
    }

    public static void borrarCarpeta(File d) {
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) { if (f.isDirectory()) borrarCarpeta(f); else f.delete(); }
        d.delete();
    }
}
