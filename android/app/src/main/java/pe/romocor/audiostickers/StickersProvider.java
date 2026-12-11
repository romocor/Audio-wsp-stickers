package pe.romocor.audiostickers;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.UriMatcher;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/**
 * Proveedor de paquetes para WhatsApp (API pública de paquetes de stickers de terceros).
 * Rutas: metadata, metadata/<paquete>, stickers/<paquete>, stickers_asset/<paquete>/<archivo>.
 * WhatsApp solo acepta stickers sin sonido en los paquetes: aquí van los .webp.
 */
public class StickersProvider extends ContentProvider {
    private static final int METADATA = 1, METADATA_UNO = 2, STICKERS = 3, ARCHIVO = 4;
    private UriMatcher matcher;
    private String authority;

    @Override
    public boolean onCreate() {
        Context c = getContext();
        if (c == null) return false;
        authority = c.getPackageName() + ".stickers";
        matcher = new UriMatcher(UriMatcher.NO_MATCH);
        matcher.addURI(authority, "metadata", METADATA);
        matcher.addURI(authority, "metadata/*", METADATA_UNO);
        matcher.addURI(authority, "stickers/*", STICKERS);
        matcher.addURI(authority, "stickers_asset/*/*", ARCHIVO);
        return true;
    }

    private static final String[] COLS_PAQUETE = {
            "sticker_pack_identifier", "sticker_pack_name", "sticker_pack_publisher", "sticker_pack_icon",
            "android_play_store_link", "ios_app_download_link", "sticker_pack_publisher_email",
            "sticker_pack_publisher_website", "sticker_pack_privacy_policy_website",
            "sticker_pack_license_agreement_website", "image_data_version", "whatsapp_will_not_cache_stickers",
            "animated_sticker_pack"};

    private void filaPaquete(MatrixCursor cur, JSONObject p) {
        cur.newRow()
                .add("sticker_pack_identifier", p.optString("id"))
                .add("sticker_pack_name", recortar(texto(p, "nombre", "Mis stickers"), 128))
                .add("sticker_pack_publisher", recortar(texto(p, "autor", "Stickers con Sonido"), 128))
                .add("sticker_pack_icon", "tray.png")
                .add("android_play_store_link", "")
                .add("ios_app_download_link", "")
                .add("sticker_pack_publisher_email", "")
                .add("sticker_pack_publisher_website", "")
                .add("sticker_pack_privacy_policy_website", "")
                .add("sticker_pack_license_agreement_website", "")
                .add("image_data_version", String.valueOf(p.optInt("version", 1)))
                .add("whatsapp_will_not_cache_stickers", 0)
                .add("animated_sticker_pack", 1);
    }

    // WhatsApp rechaza el paquete si el nombre o el autor están vacíos.
    private static String texto(JSONObject p, String k, String porDefecto) {
        String v = p.optString(k, "").trim();
        return v.isEmpty() ? porDefecto : v;
    }

    private static String recortar(String s, int n) { return s.length() > n ? s.substring(0, n) : s; }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sortOrder) {
        Context c = getContext();
        if (c == null) return null;
        JSONObject todo = StickerStore.leer(c);
        JSONArray paquetes = todo.optJSONArray("paquetes");
        if (paquetes == null) paquetes = new JSONArray();
        switch (matcher.match(uri)) {
            case METADATA: {
                MatrixCursor cur = new MatrixCursor(COLS_PAQUETE);
                for (int i = 0; i < paquetes.length(); i++) {
                    JSONObject p = paquetes.optJSONObject(i);
                    if (p != null && p.optJSONArray("stickers") != null && p.optJSONArray("stickers").length() > 0) filaPaquete(cur, p);
                }
                cur.setNotificationUri(c.getContentResolver(), uri);
                return cur;
            }
            case METADATA_UNO: {
                MatrixCursor cur = new MatrixCursor(COLS_PAQUETE);
                JSONObject p = StickerStore.paquete(todo, uri.getLastPathSegment());
                if (p != null) filaPaquete(cur, p);
                return cur;
            }
            case STICKERS: {
                MatrixCursor cur = new MatrixCursor(new String[]{"sticker_file_name", "sticker_emoji", "sticker_accessibility_text"});
                JSONObject p = StickerStore.paquete(todo, uri.getLastPathSegment());
                JSONArray st = p == null ? null : p.optJSONArray("stickers");
                if (st != null) for (int i = 0; i < st.length() && i < 30; i++) {
                    JSONObject s = st.optJSONObject(i);
                    if (s == null) continue;
                    JSONArray em = s.optJSONArray("emojis");
                    StringBuilder sb = new StringBuilder();
                    if (em != null) for (int k = 0; k < em.length() && k < 3; k++) { if (k > 0) sb.append(','); sb.append(em.optString(k)); }
                    if (sb.length() == 0) sb.append("😀");
                    cur.addRow(new Object[]{s.optString("id") + ".webp", sb.toString(), recortar(s.optString("nombre", "Sticker con sonido"), 255)});
                }
                return cur;
            }
            default:
                return null;
        }
    }

    @Override
    public AssetFileDescriptor openAssetFile(Uri uri, String mode) throws FileNotFoundException {
        Context c = getContext();
        if (c == null || matcher.match(uri) != ARCHIVO) throw new FileNotFoundException(uri.toString());
        List<String> seg = uri.getPathSegments();
        String pack = seg.get(seg.size() - 2), nombre = seg.get(seg.size() - 1);
        if (nombre.contains("/") || nombre.contains("..")) throw new FileNotFoundException(nombre);
        File f = new File(StickerStore.carpeta(c, pack), nombre);
        if (!f.exists()) throw new FileNotFoundException(f.getName());
        ParcelFileDescriptor pfd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        return new AssetFileDescriptor(pfd, 0, f.length());
    }

    @Override
    public String getType(Uri uri) {
        switch (matcher.match(uri)) {
            case METADATA: return "vnd.android.cursor.dir/vnd." + authority + ".metadata";
            case METADATA_UNO: return "vnd.android.cursor.item/vnd." + authority + ".metadata";
            case STICKERS: return "vnd.android.cursor.dir/vnd." + authority + ".stickers";
            case ARCHIVO: return uri.getLastPathSegment().endsWith(".png") ? "image/png" : "image/webp";
            default: return null;
        }
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
}
