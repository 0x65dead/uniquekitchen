package com.uniquekitchen.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

/**
 * The native host for the storefront.
 *
 * The web application is the product; this class supplies the four things a
 * WebView does not do on its own and the page cannot ask for, because the
 * hosted bundle does not ship `@capacitor/core`:
 *
 *   * Android back navigation that walks the page history instead of killing
 *     the task on the first press.
 *   * Deep links, including the payment return, resolved onto the configured
 *     origin rather than whatever a link claims.
 *   * An offline screen that replaces the WebView's own error page.
 *   * A Custom Tab for the two flows that must leave the WebView: the dLocal
 *     hosted payment page, and Google OAuth, which refuses embedded WebViews
 *     outright.
 *
 * Everything else — rendering, routing, auth, cart, checkout — stays on the
 * server, where it already works and where the prices are decided.
 */
public class MainActivity extends BridgeActivity {

    /** True once the storefront has painted, so the splash can be released. */
    private boolean storefrontReady = false;

    /**
     * A pending deep-link path, captured before the bridge exists.
     *
     * A cold start from a notification or an App Link arrives at onCreate
     * before `bridge` is initialised, so the path is held here and applied once
     * the WebView is up.
     */
    private String pendingPath = null;

    private ActivityResultLauncher<String> notificationPermission;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        notificationPermission = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(), granted -> {
                    // The answer is the customer's and is not second-guessed.
                    // Nothing is retried and no rationale dialog follows a
                    // refusal.
                });

        installOfflineHandling();
        installBackNavigation();
        installShareBridge();
        applySystemBarInsets();

        // An intent that started a cold launch is read here; onNewIntent covers
        // the warm case.
        pendingPath = pathFromIntent(getIntent());
        if (pendingPath != null) loadPath(pendingPath);
    }

    /* ------------------------------------------------------------- deep links */

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String path = pathFromIntent(intent);
        if (path != null) loadPath(path);
    }

    /**
     * Reduce an incoming intent to a path on our own origin, or null.
     *
     * Both supported schemes are normalised to a path and nothing else. The
     * host in an `https://` App Link is discarded rather than trusted: the
     * intent filter is host-scoped, but a notification or another app can still
     * deliver `unique://` with anything in it, and loading a URL a stranger
     * chose into a WebView that holds a live session cookie is exactly the bug
     * worth refusing to write.
     */
    private String pathFromIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return null;
        Uri data = intent.getData();
        // The rules, and their tests, live in DeepLinks.
        return DeepLinks.toPath(
                data.getScheme(), data.getHost(), data.getPath(), data.getEncodedQuery());
    }

    /** Load a path on the configured storefront origin. */
    private void loadPath(String path) {
        WebView webView = webView();
        if (webView == null) {
            pendingPath = path;
            return;
        }
        // BuildConfig.STOREFRONT_ORIGIN is written from MOBILE_APP_ORIGIN at
        // build time, so the origin cannot be influenced by the intent.
        webView.loadUrl(BuildConfig.STOREFRONT_ORIGIN + path);
    }

    /* -------------------------------------------------------- back navigation */

    /**
     * Back walks the page history, and only leaves the app at the start of it.
     *
     * Registered as an OnBackPressedCallback rather than by overriding
     * onBackPressed, which is deprecated from API 33 and is not called at all
     * under predictive back.
     */
    private void installBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = webView();
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                // Finish rather than navigate: the customer pressed back on the
                // first page they saw, and the expected result is the home
                // screen with the task still warm.
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
    }

    /* ----------------------------------------------------- offline + external */

    /**
     * Replace the WebView's error page, and send external links to a Custom Tab.
     *
     * The client extends Capacitor's own so that the bridge keeps working;
     * every override calls through.
     */
    private void installOfflineHandling() {
        WebView webView = webView();
        if (webView == null) return;

        webView.setWebViewClient(new BridgeWebViewClient(getBridge()) {

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (isStorefront(url)) return super.shouldOverrideUrlLoading(view, request);

                // dLocal's hosted payment page and Google's OAuth consent
                // screen both live here. A Custom Tab keeps the customer in our
                // task, shares the system browser's cookie jar — which is why
                // Google accepts it and rejects a WebView — and hands control
                // back through the App Link on return.
                openExternally(url);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                storefrontReady = true;
                injectShareShim(view, url);
                if (pendingPath != null) {
                    String path = pendingPath;
                    pendingPath = null;
                    loadPath(path);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                // Only a failure of the page itself becomes the offline screen.
                // A product image that times out must not replace a page the
                // customer is already reading.
                if (request.isForMainFrame()) {
                    view.loadUrl("file:///android_asset/public/index.html#offline");
                    view.evaluateJavascript("document.body.classList.add('offline')", null);
                } else {
                    super.onReceivedError(view, request, error);
                }
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                if (isStorefront(Uri.parse(url))) {
                    view.evaluateJavascript("document.body.classList.remove('offline')", null);
                }
            }
        });
    }

    private boolean isStorefront(Uri url) {
        if (url == null || url.getHost() == null) return false;
        Uri origin = Uri.parse(BuildConfig.STOREFRONT_ORIGIN);
        return url.getHost().equalsIgnoreCase(origin.getHost())
                && "https".equalsIgnoreCase(url.getScheme());
    }

    private void openExternally(Uri url) {
        CustomTabColorSchemeParams colors = new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(ContextCompat.getColor(this, R.color.colorPrimary))
                .build();
        CustomTabsIntent tab = new CustomTabsIntent.Builder()
                .setDefaultColorSchemeParams(colors)
                .setShowTitle(true)
                .build();
        try {
            tab.launchUrl(this, url);
        } catch (ActivityNotFoundException noBrowser) {
            Toast.makeText(this, R.string.external_link_error, Toast.LENGTH_LONG).show();
        }
    }

    /* ------------------------------------------------------------------ share */

    /**
     * A native share sheet, reached through `navigator.share`.
     *
     * The storefront is a plain web app and already calls `navigator.share`
     * where sharing makes sense, but the Android WebView does not implement it.
     * Rather than change the web code for one platform, the interface is added
     * here and shimmed on top of the page — so the same markup drives the
     * browser's share sheet on the web and Android's on the app.
     *
     * The interface is the smallest it can be. It exposes two methods, neither
     * of which reads anything: a share sheet and a reload. It is also only ever
     * reachable from our own origin, because `allowNavigation` in
     * capacitor.config.ts keeps every other host out of this WebView entirely.
     */
    private void installShareBridge() {
        WebView webView = webView();
        if (webView == null) return;
        webView.addJavascriptInterface(new NativeBridge(), "UniqueNative");
    }

    private void injectShareShim(WebView view, String url) {
        // Never inject into a page we do not own.
        if (!isStorefront(Uri.parse(url))) return;
        view.evaluateJavascript(
                "(function(){"
                        + "if(!window.UniqueNative)return;"
                        + "if(!navigator.share){navigator.share=function(d){"
                        + "d=d||{};window.UniqueNative.share(d.title||'',d.text||'',d.url||location.href);"
                        + "return Promise.resolve();};}"
                        + "if(!navigator.canShare){navigator.canShare=function(){return true;};}"
                        + "})();",
                null);
    }

    private class NativeBridge {
        @JavascriptInterface
        public void share(String title, String text, String url) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain");
            String body = TextUtils.isEmpty(text) ? url : text + "\n" + url;
            send.putExtra(Intent.EXTRA_TEXT, body);
            if (!TextUtils.isEmpty(title)) send.putExtra(Intent.EXTRA_SUBJECT, title);
            startActivity(Intent.createChooser(send, getString(R.string.share_chooser_title)));
        }

        @JavascriptInterface
        public void reload() {
            runOnUiThread(() -> loadPath("/"));
        }
    }

    /* ------------------------------------------------------------ system bars */

    /**
     * Keep content out from under the status and navigation bars.
     *
     * The app draws edge-to-edge — mandatory from API 35 — so the storefront
     * would otherwise render its header beneath the clock. The insets are
     * applied as padding on the WebView, and the window background behind them
     * is the brand canvas, so the bars read as part of the page in both themes.
     */
    private void applySystemBarInsets() {
        WebView webView = webView();
        if (webView == null) return;

        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            // The keyboard is handled by adjustResize, so ime() is not added
            // here; doing both pads the checkout form twice.
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    /* ------------------------------------------------------------ permissions */

    /**
     * Ask for notification permission, but only once there is a reason to.
     *
     * Called when the storefront reports a signed-in customer. Asking at first
     * launch — before the customer has an order to be notified about — is how
     * the dialog gets dismissed permanently, and Android gives no second
     * chance after two refusals.
     */
    void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS")
                == PackageManager.PERMISSION_GRANTED) return;
        notificationPermission.launch("android.permission.POST_NOTIFICATIONS");
    }

    private WebView webView() {
        return getBridge() == null ? null : getBridge().getWebView();
    }
}
