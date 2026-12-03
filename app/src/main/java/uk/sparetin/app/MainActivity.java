package uk.sparetin.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String ASSET_PREFIX = "/assets/";
    private static final String START_URL = "https://" + APP_HOST + ASSET_PREFIX + "index.html";
    private static final int CREATE_BACKUP = 1;
    private static final int OPEN_BACKUP = 2;
    private static final int MAX_BACKUP_BYTES = 4 * 1024 * 1024;
    private static final String CONTENT_POLICY = "default-src 'self'; script-src 'self'; "
            + "style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; "
            + "connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; "
            + "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    private static final Map<String, String> ASSET_HEADERS;

    static {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", CONTENT_POLICY);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Referrer-Policy", "no-referrer");
        headers.put("Cache-Control", "no-store");
        ASSET_HEADERS = Collections.unmodifiableMap(headers);
    }

    private final ExecutorService fileWorker = Executors.newSingleThreadExecutor();
    private FrameLayout root;
    private WebView webView;
    private boolean ready;
    private boolean rendererRetried;
    private int pendingDocument;
    private byte[] pendingBackup;
    private String queuedRestore;
    private String queuedStatus;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.paper));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                WindowInsetsController bars = view.getWindowInsetsController();
                if (bars != null) {
                    int darkIcons = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    bars.setSystemBarsAppearance(darkIcons, darkIcons);
                }
                var safeArea = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                    | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        setContentView(root);
        openLocalContent();
    }

    @SuppressLint("SetJavaScriptEnabled") // Scripts come only from this app's packaged assets.
    private void openLocalContent() {
        if (isDestroyed() || isFinishing()) return;

        root.removeAllViews();
        webView = new WebView(this);
        webView.setBackgroundColor(getColor(R.color.paper));
        webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        CookieManager.getInstance().setAcceptCookie(false);

        webView.addJavascriptInterface(new DeviceBridge(), "SpareTinAndroid");
        webView.setWebViewClient(new LocalContentClient());
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        webView.loadUrl(START_URL);
    }

    private void closeWebView() {
        ready = false;
        if (webView == null) return;

        webView.removeJavascriptInterface("SpareTinAndroid");
        root.removeView(webView);
        webView.destroy();
        webView = null;
    }

    private void showRendererError() {
        LinearLayout message = new LinearLayout(this);
        message.setOrientation(LinearLayout.VERTICAL);
        message.setGravity(Gravity.CENTER);
        int padding = Math.round(24 * getResources().getDisplayMetrics().density);
        message.setPadding(padding, padding, padding, padding);

        TextView title = new TextView(this);
        title.setText(R.string.webview_error);
        title.setTextSize(20);
        title.setGravity(Gravity.CENTER);
        message.addView(title);

        Button retry = new Button(this);
        retry.setText(R.string.try_again);
        retry.setOnClickListener(view -> {
            rendererRetried = false;
            openLocalContent();
        });
        message.addView(retry);
        root.addView(message, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private final class LocalContentClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (!"GET".equals(request.getMethod()) || !isLocal(uri)
                    || path == null || !path.startsWith(ASSET_PREFIX)) {
                return missingAsset();
            }

            String asset = path.substring(ASSET_PREFIX.length());
            if (!asset.matches("[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*")) {
                return missingAsset();
            }
            for (String segment : asset.split("/")) {
                if (segment.equals(".") || segment.equals("..")) {
                    return missingAsset();
                }
            }

            String type = mimeType(asset);
            try {
                InputStream data = getAssets().open(asset);
                String encoding = type.startsWith("text/") || type.equals("application/json")
                        ? "UTF-8" : null;
                return new WebResourceResponse(type, encoding, 200, "OK", ASSET_HEADERS, data);
            } catch (IOException error) {
                return missingAsset();
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!request.isForMainFrame()) {
                return true;
            }
            if (isLocal(uri) && (ASSET_PREFIX + "index.html").equals(uri.getPath())) {
                return false;
            }
            if (request.hasGesture()) {
                openExternal(uri.toString());
            }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (view != webView || !isLocal(Uri.parse(url))) {
                return;
            }
            ready = true;
            if (queuedRestore != null) {
                emit("sparetin:restore", queuedRestore);
                queuedRestore = null;
            }
            if (queuedStatus != null) {
                status(queuedStatus);
                queuedStatus = null;
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != webView) return true;

            closeWebView();
            if (isFinishing() || isDestroyed()) return true;

            if (rendererRetried) {
                showRendererError();
            } else {
                rendererRetried = true;
                root.post(MainActivity.this::openLocalContent);
            }
            return true;
        }
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost())
                && uri.getUserInfo() == null && uri.getPort() == -1;
    }

    private static WebResourceResponse missingAsset() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", Collections.emptyMap(),
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeType(String asset) {
        if (asset.endsWith(".html")) return "text/html";
        if (asset.endsWith(".js") || asset.endsWith(".mjs")) return "text/javascript";
        if (asset.endsWith(".css")) return "text/css";
        if (asset.endsWith(".json")) return "application/json";
        if (asset.endsWith(".webmanifest")) return "application/manifest+json";
        if (asset.endsWith(".woff2")) return "font/woff2";
        if (asset.endsWith(".woff")) return "font/woff";
        if (asset.endsWith(".svg")) return "image/svg+xml";
        if (asset.endsWith(".webp")) return "image/webp";
        if (asset.endsWith(".png")) return "image/png";
        if (asset.endsWith(".jpg") || asset.endsWith(".jpeg")) return "image/jpeg";
        return "application/octet-stream";
    }

    private final class DeviceBridge {
        @JavascriptInterface
        public void printPlan() {
            runOnUiThread(() -> {
                PrintManager printer = getSystemService(PrintManager.class);
                if (printer == null || webView == null) {
                    status("Printing is unavailable on this device.");
                    return;
                }
                String title = "Spare Tin household plan";
                PrintAttributes page = new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
                        .build();
                try {
                    printer.print(title, webView.createPrintDocumentAdapter(title), page);
                } catch (IllegalStateException | SecurityException error) {
                    status("Printing is unavailable right now. Try again from the plan.");
                }
            });
        }

        @JavascriptInterface
        public void saveBackup(String json) {
            byte[] bytes = json == null ? new byte[0] : json.getBytes(StandardCharsets.UTF_8);
            runOnUiThread(() -> {
                if (bytes.length == 0 || bytes.length > MAX_BACKUP_BYTES) {
                    status("The backup is empty or exceeds the 4 MB file limit.");
                    return;
                }
                startDocumentPicker(CREATE_BACKUP, bytes);
            });
        }

        @JavascriptInterface
        public void openBackup() {
            runOnUiThread(() -> startDocumentPicker(OPEN_BACKUP, null));
        }

        @JavascriptInterface
        public void openLink(String url) {
            runOnUiThread(() -> openExternal(url));
        }

        @JavascriptInterface
        public void copyText(String text) {
            runOnUiThread(() -> {
                ClipboardManager clipboard = getSystemService(ClipboardManager.class);
                if (clipboard == null || text == null) {
                    status("The clipboard is unavailable on this device.");
                    return;
                }
                ClipData clip = ClipData.newPlainText("Spare Tin shopping list", text);
                if (Build.VERSION.SDK_INT >= 33) {
                    PersistableBundle extras = new PersistableBundle();
                    extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
                    clip.getDescription().setExtras(extras);
                }
                clipboard.setPrimaryClip(clip);
                status("Copied to the clipboard.");
            });
        }
    }

    private void openExternal(String input) {
        if (input == null) {
            return;
        }
        try {
            URI url = new URI(input);
            if (!"https".equals(url.getScheme()) || url.getHost() == null
                    || url.getRawUserInfo() != null) {
                status("This link needs a valid HTTPS address.");
                return;
            }
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url.toASCIIString()))
                    .addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (URISyntaxException error) {
            status("This link needs a valid HTTPS address.");
        } catch (ActivityNotFoundException | SecurityException error) {
            status("No app could open this link.");
        }
    }

    private void startDocumentPicker(int request, byte[] backup) {
        if (pendingDocument != 0) {
            return;
        }
        boolean saving = request == CREATE_BACKUP;
        Intent picker = new Intent(saving ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                .setType(saving ? "application/json" : "*/*");
        if (saving) {
            picker.putExtra(Intent.EXTRA_TITLE, "spare-tin-backup.json");
        }
        try {
            pendingDocument = request;
            pendingBackup = backup;
            startActivityForResult(picker, request);
        } catch (ActivityNotFoundException | SecurityException error) {
            pendingDocument = 0;
            pendingBackup = null;
            status("The local file picker is unavailable on this device.");
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != CREATE_BACKUP && request != OPEN_BACKUP) {
            return;
        }
        byte[] backup = pendingBackup;
        pendingBackup = null;
        pendingDocument = 0;
        Uri chosen = data == null ? null : data.getData();
        if (result != RESULT_OK || chosen == null) {
            return;
        }
        if (request == CREATE_BACKUP && backup == null) {
            status("The backup was interrupted. Try saving it again.");
            return;
        }
        fileWorker.execute(() -> {
            try {
                if (request == CREATE_BACKUP) {
                    writeBackup(chosen, backup);
                    runOnUiThread(() -> status("Backup saved to your chosen file."));
                } else {
                    String json = readBackup(chosen);
                    runOnUiThread(() -> {
                        if (ready) emit("sparetin:restore", json);
                        else queuedRestore = json;
                    });
                }
            } catch (IOException | SecurityException error) {
                runOnUiThread(() -> status(request == CREATE_BACKUP
                        ? "Could not save the backup file."
                        : "Could not read the backup. Choose a file no larger than 4 MB."));
            }
        });
    }

    private void writeBackup(Uri uri, byte[] data) throws IOException {
        try (OutputStream output = getContentResolver().openOutputStream(uri, "wt")) {
            if (output == null) throw new IOException("No output stream");
            output.write(data);
        }
    }

    private String readBackup(Uri uri) throws IOException {
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            if (input == null) throw new IOException("No input stream");
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (bytes.size() + count > MAX_BACKUP_BYTES) throw new IOException("File too large");
                bytes.write(buffer, 0, count);
            }
            return StandardCharsets.UTF_8.newDecoder().decode(
                    java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString();
        }
    }

    private void status(String message) {
        if (ready) emit("sparetin:native-status", message);
        else queuedStatus = message;
    }

    private void emit(String event, String detail) {
        if (!isDestroyed() && webView != null) {
            webView.evaluateJavascript("window.dispatchEvent(new CustomEvent(" + JSONObject.quote(event)
                    + ", {detail: " + JSONObject.quote(detail) + "}))", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (!ready) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript("window.dispatchEvent(new Event('sparetin:back', {cancelable: true}))",
                allowed -> { if (!"false".equals(allowed) && !isDestroyed()) finish(); });
    }

    @Override
    protected void onDestroy() {
        pendingBackup = null;
        fileWorker.shutdown();
        closeWebView();
        super.onDestroy();
    }
}
