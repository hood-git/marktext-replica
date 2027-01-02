package cn.mcode.marktext;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Checks the GitHub-hosted update channel, downloads the APK from base64 parts, verifies SHA-256
 * and launches the system package installer. Installation always requires the user's confirmation.
 */
final class UpdateManager {
    static final String MANIFEST_URL = "https://raw.githubusercontent.com/hood-git/marktext-replica/main/updates/latest.json";
    static final int CURRENT_VERSION_CODE = 5;
    static final String CURRENT_VERSION_NAME = "1.2.2";

    private static final int MAX_MANIFEST_BYTES = 256 * 1024;
    private static final int MAX_PART_BYTES = 4 * 1024 * 1024;
    private static final int MAX_TOTAL_BYTES = 32 * 1024 * 1024;

    private final Activity activity;
    private final WebView webView;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean updateRunning = new AtomicBoolean(false);
    private volatile PendingUpdate pending;
    private volatile boolean destroyed = false;

    private static final class PendingUpdate {
        final String versionName;
        final int versionCode;
        final String sha256;
        final int size;
        final List<String> partUrls;

        PendingUpdate(String versionName, int versionCode, String sha256, int size, List<String> partUrls) {
            this.versionName = versionName;
            this.versionCode = versionCode;
            this.sha256 = sha256;
            this.size = size;
            this.partUrls = partUrls;
        }
    }

    private static final class UpdateException extends Exception {
        UpdateException(String message) {
            super(message);
        }
    }

    UpdateManager(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    void checkForUpdate() {
        if (destroyed) return;
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (destroyed) return;
                try {
                    JSONObject root = fetchManifest();
                    JSONObject android = root.optJSONObject("android");
                    if (android == null) {
                        emitError("更新通道暂未提供安卓版本");
                        return;
                    }
                    int latestCode = android.optInt("versionCode", 0);
                    String latestName = android.optString("versionName", root.optString("version", ""));
                    if (latestCode <= CURRENT_VERSION_CODE) {
                        pending = null;
                        JSONObject ev = new JSONObject();
                        ev.put("state", "uptodate");
                        ev.put("currentVersion", CURRENT_VERSION_NAME);
                        ev.put("latestVersion", latestName);
                        emit(ev);
                        return;
                    }
                    String sha = android.optString("sha256", "").toLowerCase(Locale.US);
                    if (!sha.matches("[0-9a-f]{64}")) {
                        emitError("更新通道数据异常，请稍后重试");
                        return;
                    }
                    JSONArray partsJson = android.optJSONArray("parts");
                    if (partsJson == null || partsJson.length() == 0) {
                        emitError("更新通道数据异常，请稍后重试");
                        return;
                    }
                    URL base = new URL(MANIFEST_URL);
                    List<String> partUrls = new ArrayList<String>();
                    for (int i = 0; i < partsJson.length(); i++) {
                        Object item = partsJson.opt(i);
                        String rel = item instanceof JSONObject ? ((JSONObject) item).optString("path", "") : String.valueOf(item);
                        if (rel == null || rel.isEmpty()) {
                            emitError("更新通道数据异常，请稍后重试");
                            return;
                        }
                        URL partUrl = new URL(base, rel);
                        if (!"https".equalsIgnoreCase(partUrl.getProtocol())) {
                            emitError("更新通道地址不安全，已取消");
                            return;
                        }
                        partUrls.add(partUrl.toString());
                    }
                    pending = new PendingUpdate(latestName, latestCode, sha, android.optInt("size", 0), partUrls);
                    JSONObject ev = new JSONObject();
                    ev.put("state", "available");
                    ev.put("version", latestName);
                    ev.put("versionCode", latestCode);
                    ev.put("size", android.optInt("size", 0));
                    ev.put("currentVersion", CURRENT_VERSION_NAME);
                    JSONArray notesOut = new JSONArray();
                    for (String note : readNotes(root)) notesOut.put(note);
                    ev.put("notes", notesOut);
                    emit(ev);
                } catch (Exception e) {
                    emitError(messageFor(e));
                }
            }
        });
    }

    void startUpdate() {
        if (destroyed) return;
        final PendingUpdate target = pending;
        if (target == null) {
            emitError("请先检查更新，再下载安装");
            return;
        }
        if (target.versionCode <= CURRENT_VERSION_CODE) {
            emitError("当前已是最新版本");
            return;
        }
        if (!updateRunning.compareAndSet(false, true)) {
            return;
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    emitDownloading(0);
                    ByteArrayOutputStream textOut = new ByteArrayOutputStream();
                    int totalBytesRead = 0;
                    int partCount = target.partUrls.size();
                    for (int i = 0; i < partCount; i++) {
                        byte[] chunk = download(target.partUrls.get(i), MAX_PART_BYTES);
                        totalBytesRead += chunk.length;
                        if (totalBytesRead > MAX_TOTAL_BYTES + 2 * 1024 * 1024) {
                            throw new UpdateException("更新包过大，已取消下载");
                        }
                        textOut.write(chunk);
                        int percent = (int) Math.round((i + 1) * 100.0 / partCount);
                        emitDownloading(percent);
                    }
                    String base64 = new String(textOut.toByteArray(), StandardCharsets.US_ASCII).replaceAll("\\s+", "");
                    byte[] apkBytes;
                    try {
                        apkBytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                    } catch (Exception e) {
                        throw new UpdateException("更新包解码失败，请重试");
                    }
                    if (apkBytes.length == 0 || apkBytes.length > MAX_TOTAL_BYTES) {
                        throw new UpdateException("更新包大小异常，已取消");
                    }
                    if (target.size > 0 && apkBytes.length != target.size) {
                        throw new UpdateException("更新包大小校验失败，请重试");
                    }
                    if (!sha256(apkBytes).equalsIgnoreCase(target.sha256)) {
                        throw new UpdateException("更新包校验失败，请重新下载");
                    }
                    File dir = new File(activity.getCacheDir(), "update");
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new UpdateException("无法创建更新缓存目录");
                    }
                    File apkFile = new File(dir, "MarkText-Update-" + target.versionName.replaceAll("[^A-Za-z0-9._-]", "_") + ".apk");
                    File tmp = new File(dir, apkFile.getName() + ".tmp");
                    try (FileOutputStream out = new FileOutputStream(tmp)) {
                        out.write(apkBytes);
                        out.flush();
                        out.getFD().sync();
                    }
                    if (!tmp.renameTo(apkFile)) {
                        if (apkFile.exists()) apkFile.delete();
                        if (!tmp.renameTo(apkFile)) throw new UpdateException("无法写入更新包");
                    }
                    JSONObject installing = new JSONObject();
                    installing.put("state", "installing");
                    emit(installing);
                    final File readyApk = apkFile;
                    activity.runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            launchInstaller(readyApk);
                        }
                    });
                } catch (Exception e) {
                    emitError(messageFor(e));
                } finally {
                    updateRunning.set(false);
                }
            }
        });
    }

    void shutdown() {
        destroyed = true;
        pending = null;
        executor.shutdownNow();
    }

    private JSONObject fetchManifest() throws Exception {
        byte[] raw = download(MANIFEST_URL, MAX_MANIFEST_BYTES);
        String text = new String(raw, StandardCharsets.UTF_8);
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        JSONObject root;
        try {
            root = new JSONObject(text);
        } catch (Exception e) {
            throw new UpdateException("更新通道数据异常，请稍后重试");
        }
        return root;
    }

    private List<String> readNotes(JSONObject root) {
        List<String> out = new ArrayList<String>();
        Object notes = root.opt("notes");
        if (notes instanceof JSONArray) {
            JSONArray arr = (JSONArray) notes;
            for (int i = 0; i < arr.length() && out.size() < 20; i++) {
                String s = arr.optString(i, "").trim();
                if (!s.isEmpty()) out.add(s);
            }
        } else if (notes instanceof String) {
            for (String line : ((String) notes).split("\\r?\\n")) {
                String s = line.trim();
                if (!s.isEmpty() && out.size() < 20) out.add(s);
            }
        }
        return out;
    }

    private byte[] download(String urlString, int maxBytes) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new UpdateException("更新地址不安全，已取消");
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(25000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "MarkText-Android/" + CURRENT_VERSION_NAME);
            conn.setRequestProperty("Cache-Control", "no-cache");
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new UpdateException("更新下载失败（HTTP " + code + "）");
            }
            try (InputStream in = conn.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[16384];
                int count;
                int total = 0;
                while ((count = in.read(buffer)) > 0) {
                    total += count;
                    if (total > maxBytes) throw new UpdateException("更新文件过大，已取消");
                    out.write(buffer, 0, count);
                }
                return out.toByteArray();
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String sha256(byte[] data) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(data);
        StringBuilder sb = new StringBuilder();
        for (byte b : hash) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    private void launchInstaller(File apkFile) {
        if (destroyed) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.getPackageManager().canRequestPackageInstalls()) {
            emitError("请先允许 MarkText 安装未知应用，返回后点击「重试」");
            try {
                Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName()));
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(settings);
            } catch (Exception ignored) {
                // The user can still grant the permission from system settings manually.
            }
            return;
        }
        Uri apkUri = Uri.parse("content://" + activity.getPackageName() + ".updates/" + Uri.encode(apkFile.getName()));
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri("apk", apkUri));
        try {
            activity.startActivity(intent);
            JSONObject ev = new JSONObject();
            try {
                ev.put("state", "launcher");
            } catch (Exception ignored) {
                return;
            }
            emit(ev);
        } catch (ActivityNotFoundException e) {
            emitError("未找到系统安装程序");
        } catch (SecurityException e) {
            emitError("无法调起安装程序，请检查安装权限后重试");
        }
    }

    private static String messageFor(Exception e) {
        if (e instanceof UpdateException) return e.getMessage();
        if (e instanceof UnknownHostException || e instanceof ConnectException || e instanceof SocketTimeoutException) {
            return "无法连接更新服务器，请检查网络后重试";
        }
        return "更新失败，请稍后重试";
    }

    private void emitDownloading(int percent) throws Exception {
        JSONObject ev = new JSONObject();
        ev.put("state", "downloading");
        ev.put("percent", percent);
        emit(ev);
    }

    private void emitError(String message) {
        JSONObject ev = new JSONObject();
        try {
            ev.put("state", "error");
            ev.put("message", message == null ? "更新失败，请稍后重试" : message);
        } catch (Exception ignored) {
            return;
        }
        emit(ev);
    }

    private void emit(final JSONObject ev) {
        if (destroyed) return;
        final String payload = ev.toString();
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (destroyed || webView == null) return;
                webView.evaluateJavascript(
                        "(function(){ try { if (window.__onUpdateEvent) window.__onUpdateEvent(" + JSONObject.quote(payload) + "); } catch (e) {} })()",
                        null);
            }
        });
    }
}
