package uz.finora.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * FINORA: saytni ilova ichida ochadi.
 * - Yuklanish chizig'i va internet bo'lmaganda "Qayta urinish" ekrani.
 * - FINORA saytidan tashqari havolalar (tel:, mailto:, Telegram, boshqa saytlar) tegishli ilovada ochiladi.
 * - Saytdagi fayl tanlash (input type=file) va fayl yuklab olish (CSV hisobot) ishlaydi.
 */
public class MainActivity extends Activity {

    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int BG = 0xFF0D1113;
    private static final int GREEN = 0xFF8CE8CA;

    private WebView web;
    private ProgressBar progress;
    private LinearLayout errorView;
    private FrameLayout splash;
    private long splashStart;
    private boolean splashGone;
    private ValueCallback<Uri[]> fileCallback;
    private String siteHost;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        siteHost = Uri.parse(BuildConfig.SITE_URL).getHost();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);

        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        root.addView(progress, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP));

        errorView = buildErrorView();
        root.addView(errorView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        splash = buildSplash();
        root.addView(splash, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        splashStart = System.currentTimeMillis();
        // Sahifa juda uzoq yuklansa ham ochilish ekrani 8 soniyadan keyin yopiladi.
        root.postDelayed(this::hideSplash, 8000);

        setContentView(root);

        // Sahifa yonidagi skrol chizig'i ko'rinmasin (aylantirish ishlayveradi).
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " FinoraApp/" + BuildConfig.VERSION_NAME);

        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new FinoraClient());
        web.setWebChromeClient(new FinoraChrome());
        web.addJavascriptInterface(new Bridge(), "FinoraAndroid");
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
                downloadUrl(url, userAgent, contentDisposition, mimeType));

        if (savedInstanceState != null && web.restoreState(savedInstanceState) != null) {
            splash.setVisibility(View.GONE);
            splashGone = true;
            return;
        }
        web.loadUrl(BuildConfig.SITE_URL);
    }

    private boolean isOwnSite(Uri uri) {
        String host = uri.getHost();
        return host != null && host.equalsIgnoreCase(siteHost);
    }

    /** Saytdagi JavaScript chaqiradigan funksiyalar. Faqat FINORA sayti ochiq bo'lganda ishlaydi. */
    private class Bridge {
        @JavascriptInterface
        public void saveFile(String name, String mime, String content) {
            runOnUiThread(() -> {
                String url = web.getUrl();
                if (url == null || !isOwnSite(Uri.parse(url))) return;
                String safe = name == null ? "finora.txt" : name.replaceAll("[^A-Za-z0-9._-]", "_");
                try {
                    String where = writeToDownloads(safe, mime == null ? "text/plain" : mime,
                            content == null ? new byte[0] : content.getBytes(StandardCharsets.UTF_8));
                    Toast.makeText(MainActivity.this, "Saqlandi: " + where, Toast.LENGTH_LONG).show();
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Faylni saqlab bo'lmadi", Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    /** Faylni "Yuklanmalar" (Download) papkasiga yozadi. Ruxsat so'ralmaydi. */
    private String writeToDownloads(String name, String mime, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new IllegalStateException("insert failed");
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                out.write(data);
            }
            return "Yuklanmalar/" + name;
        }
        // Android 7–9: ilovaning o'z papkasi (ruxsat talab qilinmaydi).
        File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = getFilesDir();
        File f = new File(dir, name);
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(data);
        }
        return f.getAbsolutePath();
    }

    /** Oddiy http(s) havoladagi fayllarni tizim yuklab olish menejeri orqali yuklaydi. */
    private void downloadUrl(String url, String userAgent, String contentDisposition, String mimeType) {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) {
            Toast.makeText(this, "Bu faylni yuklab bo'lmadi", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setMimeType(mimeType);
            r.addRequestHeader("User-Agent", userAgent);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
            Toast.makeText(this, "Yuklab olinmoqda: " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            openExternally(Uri.parse(url));
        }
    }

    private LinearLayout buildErrorView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(32), dp(32), dp(32), dp(32));
        box.setBackgroundColor(BG);
        box.setVisibility(View.GONE);

        TextView title = new TextView(this);
        title.setText("Ulanib bo'lmadi");
        title.setTextSize(22);
        title.setTextColor(Color.WHITE);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView msg = new TextView(this);
        msg.setText("Internet aloqasini tekshiring va qayta urinib ko'ring.");
        msg.setTextSize(16);
        msg.setTextColor(0xFFA5ADB1);
        msg.setGravity(Gravity.CENTER);
        msg.setPadding(0, dp(12), 0, dp(24));
        box.addView(msg);

        Button retry = new Button(this);
        retry.setText("Qayta urinish");
        retry.setTextColor(0xFF10201C);
        retry.setBackgroundColor(GREEN);
        retry.setPadding(dp(24), dp(12), dp(24), dp(12));
        retry.setOnClickListener(v -> {
            errorView.setVisibility(View.GONE);
            String url = web.getUrl();
            if (url == null || url.startsWith("about:") || url.startsWith("data:")) {
                web.loadUrl(BuildConfig.SITE_URL);
            } else {
                web.reload();
            }
        });
        box.addView(retry);
        return box;
    }

    /** Ochilish ekrani: FINORA logotipi, nomi va shiori. Tizim ekranidagi logotip bilan bir joyda turadi. */
    private FrameLayout buildSplash() {
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(BG);
        box.setClickable(true);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.splash_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        box.addView(logo, new FrameLayout.LayoutParams(dp(140), dp(140), Gravity.CENTER));

        LinearLayout text = new LinearLayout(this);
        text.setOrientation(LinearLayout.VERTICAL);
        text.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView name = new TextView(this);
        name.setText("FINORA");
        name.setTextColor(0xFFF4F6F6);
        name.setTextSize(28);
        name.setLetterSpacing(0.12f);
        name.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        name.setGravity(Gravity.CENTER);
        text.addView(name);

        TextView sub = new TextView(this);
        sub.setText("Shaxsiy moliya boshqaruvi");
        sub.setTextColor(0xFFA5ADB1);
        sub.setTextSize(14);
        sub.setGravity(Gravity.CENTER);
        sub.setPadding(0, dp(4), 0, 0);
        text.addView(sub);

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL | Gravity.CENTER_VERTICAL);
        lp.topMargin = dp(250);
        box.addView(text, lp);

        ProgressBar spin = new ProgressBar(this);
        spin.setIndeterminate(true);
        if (Build.VERSION.SDK_INT >= 21) {
            spin.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(GREEN));
        }
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(dp(28), dp(28),
                Gravity.CENTER_HORIZONTAL | Gravity.BOTTOM);
        sp.bottomMargin = dp(64);
        box.addView(spin, sp);

        text.setAlpha(0f);
        text.animate().alpha(1f).setDuration(450).setStartDelay(150).start();
        return box;
    }

    /** Sahifa tayyor bo'lgach ochilish ekrani silliq yo'qoladi (kamida ~1 soniya ko'rinadi). */
    private void hideSplash() {
        if (splashGone || splash == null) return;
        long wait = 1100 - (System.currentTimeMillis() - splashStart);
        if (wait > 0) { splash.postDelayed(this::hideSplash, wait); return; }
        splashGone = true;
        splash.animate().alpha(0f).setDuration(350)
                .withEndAction(() -> splash.setVisibility(View.GONE)).start();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private boolean openExternally(Uri uri) {
        try {
            Intent i = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            i.setComponent(null);
            startActivity(i);
        } catch (ActivityNotFoundException | java.net.URISyntaxException ignored) {
            Toast.makeText(this, "Bu havolani ochadigan ilova topilmadi", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private class FinoraClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (("https".equals(scheme) || "http".equals(scheme)) && isOwnSite(uri)) {
                return false; // FINORA sahifalari ilova ichida ochiladi
            }
            return openExternally(uri); // boshqa saytlar, tel:, mailto:, tg: va h.k.
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            progress.setVisibility(View.VISIBLE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            progress.setVisibility(View.GONE);
            if (url != null && !url.startsWith("about:")) hideSplash();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                view.loadUrl("about:blank");
                errorView.setVisibility(View.VISIBLE);
                hideSplash();
            }
        }
    }

    private class FinoraChrome extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progress.setProgress(newProgress);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
            }
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    public void onBackPressed() {
        if (errorView.getVisibility() == View.VISIBLE) {
            super.onBackPressed();
        } else if (web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
        }
        super.onDestroy();
    }
}
