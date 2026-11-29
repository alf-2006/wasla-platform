package com.wasla.app;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {
    private static final int MAX_DECODED_BYTES = 25 * 1024 * 1024; // 25 MB
    private static final int MAX_BASE64_CHARS = 35_000_000;
    private static final long SHARE_CACHE_TTL_MS = 24L * 60L * 60L * 1000L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new WaslaNativeFilesBridge(webView), "WaslaNativeFiles");
            webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                if (isSafeExternalHttpUrl(url)) {
                    openUrlExternally(url);
                }
            });
        }
    }

    private static boolean isSafeExternalHttpUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty() || trimmed.length() > 4096) return false;
        Uri uri = Uri.parse(trimmed);
        String scheme = uri.getScheme();
        if (scheme == null) return false;
        String lower = scheme.toLowerCase(Locale.US);
        return ("https".equals(lower) || "http".equals(lower)) && uri.getHost() != null && !uri.getHost().isEmpty();
    }

    private static String sanitizeFileName(String raw) {
        String base = raw == null ? "" : raw.trim();
        int slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
        if (slash >= 0) {
            base = base.substring(slash + 1);
        }
        String cleaned = base
                .replaceAll("[\\p{Cntrl}<>:\"/\\\\|?*]", "_")
                .replaceAll("\\.{2,}", ".")
                .replaceAll("^\\.+", "")
                .trim();
        if (cleaned.isEmpty()) {
            cleaned = "wasla-export";
        }
        return cleaned.length() > 120 ? cleaned.substring(0, 120) : cleaned;
    }

    private static String sanitizeMimeType(String raw) {
        if (raw == null) return "application/octet-stream";
        String trimmed = raw.trim().toLowerCase(Locale.US);
        if (trimmed.isEmpty() || !trimmed.matches("^[a-z0-9.+-]+/[a-z0-9.+-]+$")) {
            return "application/octet-stream";
        }
        return trimmed;
    }

    private void openUrlExternally(String url) {
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception ignored) {
                Toast.makeText(this, "تعذر فتح الرابط على الجهاز.", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private final class WaslaNativeFilesBridge {
        private final WebView webView;

        WaslaNativeFilesBridge(WebView webView) {
            this.webView = webView;
        }

        private boolean isTrustedOrigin() {
            AtomicBoolean trusted = new AtomicBoolean(false);
            CountDownLatch latch = new CountDownLatch(1);
            runOnUiThread(() -> {
                try {
                    String currentUrl = webView.getUrl();
                    if (currentUrl != null) {
                        // مقارنة الـ host بالكامل مش startsWith: رابط زي
                        // https://localhost.evil.com كان بيعدّي قبل كده.
                        Uri parsed = Uri.parse(currentUrl);
                        String scheme = parsed.getScheme() == null ? "" : parsed.getScheme().toLowerCase(Locale.US);
                        String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase(Locale.US);
                        boolean localHost = "localhost".equals(host) || "127.0.0.1".equals(host);
                        boolean schemeOk = "https".equals(scheme) || "http".equals(scheme) || "capacitor".equals(scheme);
                        trusted.set(localHost && schemeOk);
                    }
                } finally {
                    latch.countDown();
                }
            });
            try {
                latch.await(2, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
            return trusted.get();
        }

        private boolean saveToDownloads(byte[] data, String fileName, String mimeType) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Wasla");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return false;
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            resolver.delete(uri, null, null);
                            return false;
                        }
                        out.write(data);
                        out.flush();
                    } catch (Exception writeErr) {
                        resolver.delete(uri, null, null);
                        return false;
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    return true;
                } else {
                    File downloadsDir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (downloadsDir != null && (downloadsDir.exists() || downloadsDir.mkdirs())) {
                        File outFile = new File(downloadsDir, fileName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(data);
                            fos.flush();
                        }
                        return true;
                    }
                    return false;
                }
            } catch (Exception ignored) {
                // Sharing from cache still succeeds even if Downloads insert fails on an OEM ROM
                return false;
            }
        }

        private void pruneStaleShareCache(File dir) {
            File[] existing = dir.listFiles();
            if (existing == null) return;
            long cutoff = System.currentTimeMillis() - SHARE_CACHE_TTL_MS;
            for (File f : existing) {
                if (f.isFile() && f.lastModified() < cutoff) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        }

        @JavascriptInterface
        public String saveAndShareBase64(String rawFileName, String rawMimeType, String base64Data, boolean alsoShare) {
            if (!isTrustedOrigin()) {
                return "error:untrusted_origin";
            }
            if (base64Data == null || base64Data.isEmpty() || base64Data.length() > MAX_BASE64_CHARS) {
                return "error:invalid_payload";
            }

            String safeName = sanitizeFileName(rawFileName);
            String mimeType = sanitizeMimeType(rawMimeType);

            final byte[] bytes;
            try {
                bytes = Base64.decode(base64Data, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return "error:invalid_base64";
            }
            if (bytes == null || bytes.length == 0 || bytes.length > MAX_DECODED_BYTES) {
                return "error:payload_too_large";
            }

            boolean savedToDownloads = saveToDownloads(bytes, safeName, mimeType);

            if (!alsoShare) {
                if (!savedToDownloads) {
                    return "error:save_failed";
                }
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "تم حفظ الملف في التنزيلات: " + safeName,
                        Toast.LENGTH_LONG
                ).show());
                return "saved";
            }

            try {
                File shareDir = new File(getCacheDir(), "shared_exports");
                if (!shareDir.exists() && !shareDir.mkdirs()) {
                    return savedToDownloads ? "saved" : "error:cache_unavailable";
                }
                pruneStaleShareCache(shareDir);

                File shareFile = new File(shareDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(shareFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                Uri contentUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        shareFile
                );

                runOnUiThread(() -> {
                    try {
                        Intent shareIntent = new Intent(Intent.ACTION_SEND);
                        shareIntent.setType(mimeType);
                        shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                        shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                        shareIntent.setClipData(ClipData.newRawUri(safeName, contentUri));
                        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                        Intent chooser = Intent.createChooser(shareIntent, safeName);
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(chooser);
                    } catch (Exception e) {
                        if (savedToDownloads) {
                            Toast.makeText(
                                    MainActivity.this,
                                    "تم حفظ الملف في التنزيلات: " + safeName,
                                    Toast.LENGTH_LONG
                            ).show();
                        }
                    }
                });
                return "shared";
            } catch (Exception e) {
                return savedToDownloads ? "saved" : "error:share_failed";
            }
        }

        @JavascriptInterface
        public boolean openExternalUrl(String rawUrl) {
            if (!isSafeExternalHttpUrl(rawUrl) || !isTrustedOrigin()) {
                return false;
            }
            openUrlExternally(rawUrl.trim());
            return true;
        }
    }
}
