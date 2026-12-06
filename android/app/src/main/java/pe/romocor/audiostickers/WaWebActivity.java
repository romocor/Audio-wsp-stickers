package pe.romocor.audiostickers;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * WhatsApp Web dentro de la app, con el motor de "Stickers con sonido" inyectado.
 * Se vincula con el código de 8 caracteres (Vincular con número de teléfono), sin QR.
 */
public class WaWebActivity extends AppCompatActivity {

    private static final String URL = "https://web.whatsapp.com/";
    private static final String[] SCRIPTS = {"logger", "convert", "biblioteca", "sounds", "wa", "ui", "main", "apk"};
    private static final int REQ_MIC = 41;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    private String bundle;

    private final ActivityResultLauncher<Intent> filePicker = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), result -> {
                if (fileCallback == null) return;
                Uri[] uris = WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData());
                if (uris == null && result.getData() != null && result.getData().getClipData() != null) {
                    int n = result.getData().getClipData().getItemCount();
                    uris = new Uri[n];
                    for (int i = 0; i < n; i++) uris[i] = result.getData().getClipData().getItemAt(i).getUri();
                }
                fileCallback.onReceiveValue(uris);
                fileCallback = null;
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        bundle = leerScripts();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#111b21"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Botones flotantes: abrir el panel de stickers y volver a la app.
        LinearLayout barra = new LinearLayout(this);
        barra.setOrientation(LinearLayout.VERTICAL);
        barra.addView(boton("🔊 Sticker", "#00a884", v -> js("window.WAAS&&WAAS.togglePanel?WAAS.togglePanel():alert('Espera a que WhatsApp termine de cargar')")));
        barra.addView(boton("📋", "#54656f", v -> copiarRegistro()));
        barra.addView(boton("↻", "#54656f", v -> web.reload()));
        barra.addView(boton("✕", "#54656f", v -> finish()));
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.BOTTOM);
        int m = dp(14);
        lp.setMargins(m, m, m, dp(90));
        root.addView(barra, lp);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(uaEscritorio(s.getUserAgentString()));
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        // Antes de que cargue la página: que WhatsApp vea un Chrome de escritorio.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web,
                    "try{Object.defineProperty(navigator,'userAgentData',{get:()=>undefined,configurable:true});" +
                    "Object.defineProperty(navigator,'platform',{get:()=>'Linux x86_64',configurable:true});" +
                    "Object.defineProperty(navigator,'maxTouchPoints',{get:()=>0,configurable:true});}catch(e){}",
                    Collections.singleton("https://web.whatsapp.com"));
        }

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("web.whatsapp.com".equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null && url.startsWith(URL)) inyectar();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent i = params.createIntent();
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    String[] tipos = params.getAcceptTypes();
                    if (tipos != null && tipos.length > 0 && !(tipos.length == 1 && tipos[0].isEmpty())) {
                        i.setType("*/*");
                        i.putExtra(Intent.EXTRA_MIME_TYPES, mimes(tipos));
                    }
                    filePicker.launch(i);
                } catch (Exception e) {
                    fileCallback = null;
                    Toast.makeText(WaWebActivity.this, "No se pudo abrir la galería", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean audio = false;
                    for (String r : request.getResources()) if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true;
                    if (!audio) { request.deny(); return; }
                    if (ContextCompat.checkSelfPermission(WaWebActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                    } else {
                        pendingPermission = request;
                        ActivityCompat.requestPermissions(WaWebActivity.this, new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                    }
                });
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // Si el panel de stickers está abierto, se cierra; si no, se vuelve a la app.
                web.evaluateJavascript("(function(){var r=document.getElementById('waas-root');var o=r&&r.shadowRoot&&r.shadowRoot.querySelector('.overlay');" +
                        "if(o&&o.style.display!=='none'){WAAS.togglePanel();return 1}return 0})()", res -> {
                    if (!"1".equals(res)) finish();
                });
            }
        });

        // Mantener la conexión viva aunque la app pase a segundo plano (p. ej. al vincular).
        try {
            if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 42);
            ContextCompat.startForegroundService(this, new Intent(this, ConexionService.class));
        } catch (Exception ignored) { }

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(URL);
    }

    private void copiarRegistro() {
        web.evaluateJavascript("(function(){try{return JSON.stringify({version:(window.WAAS&&WAAS.VERSION)||null,ua:navigator.userAgent,entradas:(window.WAAS&&WAAS.entries||[]).slice(-500)})}catch(e){return 'error: '+e}})()", res -> {
            String txt = res;
            try { txt = new org.json.JSONArray("[" + res + "]").getString(0); } catch (Exception ignored) { }
            android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            cm.setPrimaryClip(android.content.ClipData.newPlainText("registro stickers", txt));
            Toast.makeText(this, "Registro copiado (" + txt.length() / 1024 + " KB). Pégalo en el chat con Claude.", Toast.LENGTH_LONG).show();
        });
    }

    private void inyectar() {
        js("(function(){if(window.WAAS&&window.WAAS._started)return;" + bundle + "\n})();");
    }

    private void js(String code) {
        web.evaluateJavascript(code, null);
    }

    private String leerScripts() {
        StringBuilder sb = new StringBuilder();
        for (String n : SCRIPTS) {
            String path = "biblioteca".equals(n) ? "public/js/biblioteca.js" : "public/wa/" + n + ".js";
            try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open(path), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) sb.append(line).append('\n');
                sb.append(";\n");
            } catch (Exception e) {
                sb.append("console.error('falta ").append(path).append("');\n");
            }
        }
        return sb.toString();
    }

    private static String uaEscritorio(String ua) {
        String ver = "131.0.0.0";
        Matcher mm = Pattern.compile("Chrome/(\\d+)").matcher(ua);
        if (mm.find()) ver = mm.group(1) + ".0.0.0";
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + ver + " Safari/537.36";
    }

    private static String[] mimes(String[] accept) {
        java.util.ArrayList<String> out = new java.util.ArrayList<>();
        for (String a : accept) for (String p : a.split(",")) {
            p = p.trim();
            if (p.isEmpty()) continue;
            if (p.startsWith(".")) {
                String mt = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(p.substring(1).toLowerCase());
                if (mt != null) out.add(mt);
            } else out.add(p);
        }
        if (out.isEmpty()) out.add("*/*");
        return out.toArray(new String[0]);
    }

    private Button boton(String txt, String color, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(txt);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(15);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(color));
        bg.setCornerRadius(dp(24));
        b.setBackground(bg);
        b.setElevation(dp(6));
        b.setPadding(dp(16), 0, dp(16), 0);
        b.setOnClickListener(l);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48));
        p.setMargins(0, dp(6), 0, 0);
        p.gravity = Gravity.END;
        b.setLayoutParams(p);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == REQ_MIC && pendingPermission != null) {
            if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED)
                pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
            else pendingPermission.deny();
            pendingPermission = null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        stopService(new Intent(this, ConexionService.class));
        super.onDestroy();
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
