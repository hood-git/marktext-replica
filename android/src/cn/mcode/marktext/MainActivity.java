package cn.mcode.marktext;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Offline Android shell for the shared MarkText replica client.
 * The editor itself lives in assets/www and is the same code used by the desktop Mini App.
 */
public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;
    private static final int REQ_EXPORT = 1002;
    private static final String STATE_FILE = "marktext-state.json";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private String pendingExportContent;
    private UpdateManager updateManager;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setTextZoom(100);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return true;
                String scheme = uri.getScheme();
                if ("file".equals(scheme) || "about".equals(scheme)) return false;
                if ("http".equals(scheme) || "https".equals(scheme)
                        || "mailto".equals(scheme) || "tel".equals(scheme)) {
                    openExternalUrl(uri.toString());
                }
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivityForResult(intent, REQ_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "没有可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        updateManager = new UpdateManager(this, webView);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    private void openExternalUrl(String url) {
        try {
            Uri uri = Uri.parse(url);
            String scheme = uri.getScheme();
            if (!("http".equals(scheme) || "https".equals(scheme)
                    || "mailto".equals(scheme) || "tel".equals(scheme))) {
                return;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(this, "无法打开链接", Toast.LENGTH_SHORT).show();
        }
    }

    private String readStateFile() {
        File file = new File(getFilesDir(), STATE_FILE);
        if (!file.exists()) return "";
        try (FileInputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = in.read(buffer)) > 0) out.write(buffer, 0, count);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }

    private synchronized void writeStateFile(String json) {
        File dir = getFilesDir();
        File target = new File(dir, STATE_FILE);
        File tmp = new File(dir, STATE_FILE + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
            out.flush();
            out.getFD().sync();
        } catch (Exception e) {
            throw new IllegalStateException("state_write_failed", e);
        }
        if (!tmp.renameTo(target)) {
            if (target.exists() && !target.delete()) {
                throw new IllegalStateException("state_replace_failed");
            }
            if (!tmp.renameTo(target)) {
                throw new IllegalStateException("state_rename_failed");
            }
        }
    }

    private OutputStream openExportStream(Uri uri) throws Exception {
        try {
            return getContentResolver().openOutputStream(uri, "wt");
        } catch (Exception first) {
            return getContentResolver().openOutputStream(uri, "w");
        }
    }

    // Stage one PDF in private cache. A user-selected SAF destination keeps
    // saving available on API 26+ without shared storage permissions.
    private static final int REQ_PDF = 1003;
    private File pdf;
    private OutputStream pdfOut;
    private boolean choosingPdf;

    private synchronized void discardPdf() {
        if (pdfOut != null) try { pdfOut.close(); } catch (Exception ignored) {}
        pdfOut = null;
        if (pdf != null) pdf.delete();
        pdf = null;
        choosingPdf = false;
    }

    private void reportPdf(final String message) {
        runOnUiThread(() -> {
            if (webView == null || isFinishing()) return;
            Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
            webView.evaluateJavascript("window.__mtPdfResult && window.__mtPdfResult("
                    + org.json.JSONObject.quote(message) + ")", null);
        });
    }

    private synchronized String pdfChunk(String action, String value) {
        if (choosingPdf) return "{\"ok\":false,\"error\":\"请先完成上次保存\"}";
        try {
            if ("begin".equals(action)) {
                discardPdf();
                if (value == null || !value.endsWith(".pdf")) throw new IllegalArgumentException();
                pdf = File.createTempFile("mt-export-", ".pdf", getCacheDir());
                pdfOut = new java.io.BufferedOutputStream(new FileOutputStream(pdf), 65536);
            } else if ("abort".equals(action)) {
                discardPdf();
            } else if ("append".equals(action) && pdfOut != null) {
                if (value.length() > 262144) throw new IllegalArgumentException();
                pdfOut.write(android.util.Base64.decode(value, android.util.Base64.NO_WRAP));
            } else if ("finish".equals(action) && pdfOut != null) {
                pdfOut.close();
                pdfOut = null;
                choosingPdf = true;
                String stem = value.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").replaceFirst("\\.pdf$", "");
                while (stem.getBytes(StandardCharsets.UTF_8).length > 220)
                    stem = stem.substring(0, stem.offsetByCodePoints(stem.length(), -1));
                final String filename = stem + ".pdf";
                runOnUiThread(() -> {
                    try {
                        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("application/pdf");
                        intent.putExtra(Intent.EXTRA_TITLE, filename);
                        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                        startActivityForResult(intent, REQ_PDF);
                    } catch (Exception e) {
                        discardPdf();
                        reportPdf("无法打开 PDF 保存位置");
                    }
                });
            } else throw new IllegalArgumentException();
            return "{\"ok\":true}";
        } catch (Exception e) {
            discardPdf();
            return "{\"ok\":false,\"error\":\"PDF 写入失败，请检查存储空间\"}";
        }
    }

    private synchronized void finishPdf(int resultCode, Intent data) {
        if (!choosingPdf || pdf == null) return;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            discardPdf();
            reportPdf("已取消保存 PDF");
            return;
        }
        final Uri destination = data.getData();
        final File ready = pdf;
        pdf = null;
        choosingPdf = false;
        new Thread(() -> {
            try {
                try (FileInputStream in = new FileInputStream(ready);
                     OutputStream out = openExportStream(destination)) {
                    if (out == null) throw new java.io.IOException();
                    byte[] buffer = new byte[65536];
                    for (int n; (n = in.read(buffer)) > 0;) out.write(buffer, 0, n);
                    out.flush();
                }
                reportPdf("PDF 已保存");
            } catch (Exception e) {
                reportPdf("PDF 保存失败，请检查写入权限和存储空间");
            } finally { ready.delete(); }
        }, "SavePdf").start();
    }

    private void startExport(String name, String content, String mime) {
        String safeName = (name == null || name.trim().isEmpty()) ? "MarkText.md" : name.trim();
        String safeMime = (mime == null || mime.trim().isEmpty()) ? "text/plain" : mime.trim();
        pendingExportContent = content == null ? "" : content;
        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(safeMime);
            intent.putExtra(Intent.EXTRA_TITLE, safeName);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(intent, REQ_EXPORT);
        } catch (Exception e) {
            pendingExportContent = null;
            Toast.makeText(this, "无法打开保存位置选择器", Toast.LENGTH_LONG).show();
        }
    }

    private void finishExport(int resultCode, Intent data) {
        String content = pendingExportContent;
        pendingExportContent = null;
        if (resultCode != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        try (OutputStream out = openExportStream(uri)) {
            if (out == null) throw new IllegalStateException("no_output_stream");
            out.write((content == null ? "" : content).getBytes(StandardCharsets.UTF_8));
            out.flush();
            Toast.makeText(this, "已导出文档", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "导出失败，请重试", Toast.LENGTH_LONG).show();
        }
    }

    private void applySystemBars(String hex, boolean darkIcons) {
        int color;
        try {
            color = Color.parseColor(hex);
        } catch (Exception e) {
            color = Color.WHITE;
        }
        Window window = getWindow();
        window.setStatusBarColor(color);
        window.setNavigationBarColor(color);
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (darkIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (darkIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            else flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decor.setSystemUiVisibility(flags);
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE) {
            if (filePathCallback == null) return;
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[] { data.getData() };
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        } else if (requestCode == REQ_PDF) {
            finishPdf(resultCode, data);
        } else if (requestCode == REQ_EXPORT) {
            finishExport(resultCode, data);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){ try { return window.__androidBack ? window.__androidBack() : false; } catch (e) { return false; } })()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (!"true".equals(value)) {
                            finish();
                        }
                    }
                });
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ try { if (window.__onAppPause) window.__onAppPause(); } catch (e) {} })()",
                    null);
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        discardPdf();
        if (updateManager != null) {
            updateManager.shutdown();
            updateManager = null;
        }
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private class Bridge {
        @JavascriptInterface
        public String loadState() {
            return readStateFile();
        }

        @JavascriptInterface
        public void saveState(String json) {
            writeStateFile(json == null ? "" : json);
        }

        @JavascriptInterface
        public String writeDocument(String action, String value) {
            return pdfChunk(action, value);
        }

        @JavascriptInterface
        public void exportFile(String name, String content, String mime) {
            final String n = name;
            final String c = content;
            final String m = mime;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startExport(n, c, m);
                }
            });
        }

        @JavascriptInterface
        public void copyText(String text) {
            final String value = text == null ? "" : text;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        ClipboardManager manager = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (manager != null) {
                            manager.setPrimaryClip(ClipData.newPlainText("MarkText", value));
                        }
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "复制失败", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void openExternal(String url) {
            final String target = url;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    openExternalUrl(target);
                }
            });
        }

        @JavascriptInterface
        public void setStatusBarColor(String hex, boolean darkIcons) {
            final String color = hex;
            final boolean icons = darkIcons;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    applySystemBars(color, icons);
                }
            });
        }

        @JavascriptInterface
        public void checkForUpdate() {
            final UpdateManager manager = updateManager;
            if (manager != null) manager.checkForUpdate();
        }

        @JavascriptInterface
        public void startUpdate() {
            final UpdateManager manager = updateManager;
            if (manager != null) manager.startUpdate();
        }

        @JavascriptInterface
        public String currentVersion() {
            return UpdateManager.CURRENT_VERSION_NAME;
        }

        @JavascriptInterface
        public int currentVersionCode() {
            return UpdateManager.CURRENT_VERSION_CODE;
        }

        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public String appVersion() {
            return UpdateManager.CURRENT_VERSION_NAME;
        }
    }
}
