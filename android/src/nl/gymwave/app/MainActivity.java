package nl.gymwave.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * GymWave als Android-app: de web-app (index.html) in een WebView.
 *
 * De pagina komt altijd van dezelfde (nep)herkomst, https://appassets.androidplatform.net,
 * zodat je gegevens in localStorage blijven staan, of de pagina nu uit de APK komt of uit
 * een later gedownloade update. Bij het openen kijkt de app of GitHub Pages een andere
 * versie heeft; die wordt bewaard en gebruikt.
 */
public class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://" + APP_HOST + "/index.html";
    private static final String UPDATE_URL = "https://constantdynamics.github.io/Gymmen/index.html";
    private static final Pattern VERSION = Pattern.compile("const APP_VERSION = \"([^\"]*)\";");
    private static final int FILE_CHOOSER = 1;
    // een update die binnenkomt vlak na het openen, gebruiken we meteen; later pas bij de volgende start
    private static final long RELOAD_WINDOW_MS = 8000;

    private WebView web;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private final AtomicInteger ttsPending = new AtomicInteger();
    private ValueCallback<Uri[]> fileCallback;
    private long startedAt;
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        startedAt = SystemClock.elapsedRealtime();
        dropUpdateOlderThanApk();

        web = new WebView(this);
        web.setBackgroundColor(0xFF08040D);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // piepjes van de rusttimer
        s.setAllowFileAccess(false);
        s.setTextZoom(100); // de app is op 360 px ontworpen; systeemlettergrootte niet opblazen
        web.addJavascriptInterface(new Bridge(), "GymWaveNative");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!APP_HOST.equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.equals("/") || path.equals("/index.html")) {
                    return new WebResourceResponse("text/html", "utf-8", 200, "OK",
                            Collections.singletonMap("Cache-Control", "no-store"),
                            new ByteArrayInputStream(activePage()));
                }
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                        Collections.<String, String>emptyMap(), new ByteArrayInputStream(new byte[0]));
            }

            // demo-video's, YouTube en andere links gaan naar de browser of de juiste app
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (APP_HOST.equals(u.getHost())) return false;
                openExternally(u);
                return true;
            }
        });

        // bestand kiezen: data importeren, foto's
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        tts = new TextToSpeech(this, status -> {
            if (status != TextToSpeech.SUCCESS) return;
            tts.setLanguage(new Locale("nl", "NL"));
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { }
                @Override public void onDone(String id) { ttsPending.updateAndGet(n -> Math.max(0, n - 1)); }
                @Override public void onError(String id) { ttsPending.updateAndGet(n -> Math.max(0, n - 1)); }
            });
            ttsReady = true;
        });

        web.loadUrl(APP_URL); // je gegevens staan in localStorage, dus altijd gewoon de pagina openen
        checkForUpdate();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.gymwaveBack && window.gymwaveBack()) ? '1' : '0'", result -> {
            if (!"\"1\"".equals(result)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != FILE_CHOOSER || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileCallback = null;
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        super.onDestroy();
    }

    private void openExternally(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Geen app gevonden om deze link te openen", Toast.LENGTH_SHORT).show();
        }
    }

    /* ---------- de pagina en updates ---------- */

    private File updateFile() { return new File(new File(getFilesDir(), "web"), "index.html"); }

    /** Bytes van de pagina die nu geldt: de gedownloade update, anders die uit de APK. */
    private byte[] activePage() {
        File f = updateFile();
        try (InputStream in = f.exists() ? new FileInputStream(f) : getAssets().open("web/index.html")) {
            return readAll(in);
        } catch (IOException e) {
            return "<h1>GymWave kon niet laden</h1>".getBytes(StandardCharsets.UTF_8);
        }
    }

    /** Na het installeren van een nieuwere APK is een eerder gedownloade update verouderd. */
    private void dropUpdateOlderThanApk() {
        try {
            long installed = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
            File f = updateFile();
            if (f.exists() && f.lastModified() < installed) f.delete();
        } catch (Exception ignored) { }
    }

    private static String versionOf(byte[] page) {
        Matcher m = VERSION.matcher(new String(page, StandardCharsets.UTF_8));
        return m.find() ? m.group(1) : null;
    }

    private void checkForUpdate() {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(UPDATE_URL + "?t=" + System.currentTimeMillis()).openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(20000);
                c.setRequestProperty("Cache-Control", "no-cache");
                if (c.getResponseCode() != 200) return;
                byte[] online;
                try (InputStream in = c.getInputStream()) { online = readAll(in); }
                String text = new String(online, StandardCharsets.UTF_8);
                String onlineVersion = versionOf(online);
                // alleen een echte GymWave-pagina bewaren, nooit een foutpagina
                if (onlineVersion == null || online.length < 100000 || !text.contains("GymWave")) return;
                if (onlineVersion.equals(versionOf(activePage()))) return;
                File f = updateFile();
                f.getParentFile().mkdirs();
                File tmp = new File(f.getParentFile(), "index.html.tmp");
                try (OutputStream out = new FileOutputStream(tmp)) { out.write(online); }
                if (!tmp.renameTo(f)) return;
                ui.post(() -> {
                    if (SystemClock.elapsedRealtime() - startedAt < RELOAD_WINDOW_MS) {
                        web.reload();
                    } else {
                        Toast.makeText(this, "Nieuwe versie van GymWave klaar: zie je bij de volgende start", Toast.LENGTH_LONG).show();
                    }
                });
            } catch (Exception ignored) {
                // geen internet of GitHub niet bereikbaar: gewoon de huidige versie houden
            }
        }).start();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    /* ---------- wat de pagina aan de telefoon kan vragen ---------- */

    private class Bridge {
        /** Voorlezen; net als in de browser hooguit één aan het woord en één in de wachtrij. */
        @JavascriptInterface
        public void speak(String text, boolean interrupt, double rate) {
            if (!ttsReady || text == null || text.isEmpty()) return;
            if (!interrupt && ttsPending.get() >= 2) return;
            tts.setSpeechRate((float) rate);
            if (interrupt) ttsPending.set(0);
            ttsPending.incrementAndGet();
            tts.speak(text, interrupt ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null,
                    "gw" + SystemClock.elapsedRealtimeNanos());
        }

        @JavascriptInterface
        public void stopSpeaking() {
            if (ttsReady) tts.stop();
            ttsPending.set(0);
        }

        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            ui.post(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        /** Bewaart een bestand (de back-up) in de map Downloads van de telefoon. */
        @JavascriptInterface
        public boolean saveFile(String name, String mime, String content) {
            ContentResolver r = getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return false;
            try (OutputStream out = r.openOutputStream(uri)) {
                if (out == null) return false;
                out.write(content.getBytes(StandardCharsets.UTF_8));
                return true;
            } catch (IOException e) {
                r.delete(uri, null, null);
                return false;
            }
        }
    }
}
