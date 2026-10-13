package com.uniquekitchen.app;

import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.text.TextUtils;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.URLUtil;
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
 * The web application is the product. This class supplies the things a WebView
 * does not do on its own and the page cannot ask for, because the hosted bundle
 * does not ship `@capacitor/core`:
 *
 *   * Back navigation that walks page history instead of killing the task.
 *   * Deep links and App Links, including the payment return, resolved onto the
 *     configured origin rather than whatever a link claims.
 *   * An offline screen in place of the WebView's own error page.
 *   * Custom Tabs for the two flows that must leave the WebView, and the PKCE
 *     handoff that brings the Google one's session back in.
 *   * Receipt PDFs, which a WebView will not render and otherwise drops.
 *   * Recovery from a renderer crash, which otherwise takes the process down.
 *
 * Everything else — rendering, routing, auth, cart, checkout, pricing — stays
 * on the server, where it already works.
 */
public class MainActivity extends BridgeActivity {

    /** Where the PKCE verifier waits while the browser has the flow. */
    private static final String AUTH_PREFS = "unique_auth";
    private static final String KEY_VERIFIER = "oauth_verifier";
    private static final String KEY_ASKED_NOTIFICATIONS = "asked_notifications";

    /**
     * A pending deep-link path, captured before the bridge exists.
     *
     * A cold start from a notification or an App Link reaches onCreate before
     * `bridge` is initialised, so the path waits here.
     */
    private String pendingPath = null;

    private ActivityResultLauncher<String> notificationPermission;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        notificationPermission = registerForActivityResult(
                new ActivityResultContracts.RequestPermission(), granted -> {
                    // The answer is the customer's. Nothing is retried, and no
                    // rationale dialog follows a refusal.
                });

        installWebViewClient();
        installDownloads();
        installBackNavigation();
        installShareBridge();
        applySystemBarInsets();

        // A claim first, and only then a path. Android may well have reclaimed
        // this process while the Custom Tab held the flow, in which case the
        // returning token arrives at a cold start rather than onNewIntent —
        // and treating it as a path would load /claim?token=… and 404.
        if (!consumeAuthClaim(getIntent())) {
            pendingPath = pathFromIntent(getIntent());
            if (pendingPath != null) loadPath(pendingPath);
        }
    }

    /* ------------------------------------------------------------- deep links */

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);

        // The sign-in handoff is a deep link, but not a destination: it is a
        // token to spend, and it must never be loaded as a path.
        if (consumeAuthClaim(intent)) return;

        String path = pathFromIntent(intent);
        if (path != null) loadPath(path);
    }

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
        // build time, so the origin cannot be influenced by an intent.
        webView.loadUrl(BuildConfig.STOREFRONT_ORIGIN + path);
    }

    /* ----------------------------------------------------- google sign-in ---- */

    /**
     * Start Google sign-in outside the WebView.
     *
     * Google answers `disallowed_useragent` to OAuth in an embedded WebView, so
     * the flow has to run in a Custom Tab. That browser has its own cookie jar,
     * which means the session it establishes is not the app's — hence the
     * handoff. A verifier is generated and kept here; only its SHA-256 goes to
     * the server, so the token that comes back through `unique://` is useless to
     * any other app that registered the same scheme.
     */
    private void startGoogleSignIn(Uri startUrl) {
        String verifier = MobileAuth.newVerifier();
        authPrefs().edit().putString(KEY_VERIFIER, verifier).apply();

        // Carry the page's own `next` through, so a customer who started from
        // the cart returns to the cart.
        String next = startUrl.getQueryParameter("next");

        Uri.Builder entry = Uri.parse(BuildConfig.STOREFRONT_ORIGIN)
                .buildUpon()
                .path("/api/auth/mobile/google")
                .appendQueryParameter("challenge", MobileAuth.challengeFor(verifier));
        if (!TextUtils.isEmpty(next)) entry.appendQueryParameter("next", next);

        openExternally(entry.build());
    }

    /**
     * Spend a returning handoff token inside the WebView.
     *
     * The claim is loaded as a normal navigation, which is the whole trick: the
     * `Set-Cookie` the server answers with lands in the WebView's jar, so the
     * app is signed in rather than the browser.
     *
     * @return true when the intent was a claim and has been handled
     */
    private boolean consumeAuthClaim(Intent intent) {
        if (intent == null || intent.getData() == null) return false;
        Uri data = intent.getData();
        if (!"unique".equalsIgnoreCase(data.getScheme())) return false;
        if (!"auth".equalsIgnoreCase(data.getHost())) return false;
        if (!"/claim".equals(data.getPath())) return false;

        String token = data.getQueryParameter("token");
        String verifier = authPrefs().getString(KEY_VERIFIER, null);
        // One use only: whether or not the claim succeeds, this verifier is
        // spent, so a replayed deep link cannot retry it.
        authPrefs().edit().remove(KEY_VERIFIER).apply();

        if (TextUtils.isEmpty(token) || TextUtils.isEmpty(verifier)) {
            // No verifier means this app did not start the flow. Refusing is
            // the point of the binding.
            loadPath("/signin?google=failed");
            return true;
        }

        Uri claim = Uri.parse(BuildConfig.STOREFRONT_ORIGIN)
                .buildUpon()
                .path("/api/auth/mobile/claim")
                .appendQueryParameter("token", token)
                .appendQueryParameter("verifier", verifier)
                .build();

        WebView webView = webView();
        if (webView == null) {
            pendingPath = "/signin";
            return true;
        }
        webView.loadUrl(claim.toString());
        return true;
    }

    private SharedPreferences authPrefs() {
        // App-private storage. The verifier lives here for at most the length
        // of one consent screen and is removed on use; it is not a credential
        // on its own, and the matching token never touches disk.
        return getSharedPreferences(AUTH_PREFS, Context.MODE_PRIVATE);
    }

    /* ----------------------------------------------------- offline + external */

    private void installWebViewClient() {
        WebView webView = webView();
        if (webView == null) return;

        webView.setWebViewClient(new BridgeWebViewClient(getBridge()) {

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();

                if (isStorefront(url)) {
                    // The one storefront URL that must not open in the WebView.
                    if ("/api/auth/google/start".equals(url.getPath())) {
                        startGoogleSignIn(url);
                        return true;
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }

                // dLocal's hosted payment page and Google's consent screen. A
                // Custom Tab keeps the customer in our task and shares the
                // system browser's cookie jar, which is why Google accepts it.
                openExternally(url);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectShareShim(view, url);
                onStorefrontPage(url);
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
                    showOfflineScreen(view);
                } else {
                    super.onReceivedError(view, request, error);
                }
            }

            /**
             * Survive a renderer crash.
             *
             * Capacitor's own handler returns false unless a WebViewListener
             * says otherwise, and false means Android kills the process — the
             * app vanishes mid-checkout with no message. Returning true keeps
             * the process, but the dead WebView can never be used again, so the
             * activity is recreated to get a fresh one.
             */
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                super.onRenderProcessGone(view, detail);
                recreate();
                return true;
            }
        });
    }

    private void showOfflineScreen(WebView view) {
        // The fragment is what selects the offline copy; the shell styles it
        // with :target, so no script has to run on a page we may have failed to
        // reach in the first place.
        view.loadUrl("file:///android_asset/public/index.html#offline");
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

    /* -------------------------------------------------------------- downloads */

    /**
     * Receipt PDFs.
     *
     * `/orders/<number>/receipt` answers `application/pdf`, which a WebView will
     * not render and, with no DownloadListener, silently discards — the customer
     * taps "download receipt" and nothing at all happens.
     *
     * The request is handed to the system DownloadManager with the WebView's
     * cookies attached, because the receipt is private and the endpoint
     * authorises it against the session. The file goes to the app's own
     * Downloads directory, which needs no storage permission on any supported
     * version.
     */
    private void installDownloads() {
        WebView webView = webView();
        if (webView == null) return;

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> {
            if (!URLUtil.isHttpsUrl(url) || !isStorefront(Uri.parse(url))) {
                // Only our own origin, over TLS. A download prompt for anything
                // else is a page we should not have been on.
                return;
            }

            try {
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) request.addRequestHeader("Cookie", cookie);
                request.addRequestHeader("User-Agent", userAgent);
                request.setMimeType(mimeType);

                String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                request.setTitle(name);
                request.setDescription(getString(R.string.download_description));
                request.setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                // App-scoped external files: visible to the customer through the
                // system Downloads UI, and removed when the app is uninstalled.
                request.setDestinationInExternalFilesDir(
                        this, Environment.DIRECTORY_DOWNLOADS, name);

                DownloadManager manager = getSystemService(DownloadManager.class);
                if (manager == null) throw new IllegalStateException("no DownloadManager");
                manager.enqueue(request);
                Toast.makeText(this, R.string.download_started, Toast.LENGTH_SHORT).show();
            } catch (RuntimeException failed) {
                // A failed download must say so. Silence here is the bug this
                // listener exists to fix.
                Toast.makeText(this, R.string.download_failed, Toast.LENGTH_LONG).show();
            }
        });
    }

    /* -------------------------------------------------------- signed-in hooks */

    /**
     * Things that should happen once a customer is signed in, and not before.
     *
     * `/account` is only reachable with a session, so arriving there is the
     * app's signal. Asking for notification permission at first launch — before
     * there is an order to be notified about — is how the dialog gets refused
     * permanently, and Android grants no third attempt.
     */
    private void onStorefrontPage(String url) {
        if (url == null) return;
        Uri parsed = Uri.parse(url);
        if (!isStorefront(parsed)) return;
        String path = parsed.getPath();
        if (path == null || !path.startsWith("/account")) return;

        requestNotificationPermissionOnce();
        DeviceRegistration.registerIfPossible(this);
    }

    private void requestNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (ContextCompat.checkSelfPermission(this, "android.permission.POST_NOTIFICATIONS")
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        if (authPrefs().getBoolean(KEY_ASKED_NOTIFICATIONS, false)) return;
        authPrefs().edit().putBoolean(KEY_ASKED_NOTIFICATIONS, true).apply();
        notificationPermission.launch("android.permission.POST_NOTIFICATIONS");
    }

    /* -------------------------------------------------------- back navigation */

    /**
     * Back walks the page history, and only leaves the app at the start of it.
     *
     * An OnBackPressedCallback rather than an onBackPressed override, which is
     * deprecated from API 33 and is not called under predictive back.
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

    /* ------------------------------------------------------------------ share */

    /**
     * A native share sheet, reached through `navigator.share`.
     *
     * Android's WebView does not implement it. Rather than add a platform
     * branch to the web code, the interface is added here and shimmed onto the
     * page, so the same markup drives the browser's share sheet on the web and
     * Android's in the app.
     *
     * The interface is as small as it can be: two methods, neither of which
     * reads anything. It is also only reachable from our own origin, because
     * `allowNavigation` in capacitor.config.ts keeps every other host out of
     * this WebView entirely.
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
     * would otherwise render its header beneath the clock. Insets are applied as
     * padding on the WebView; the window background behind them is the brand
     * canvas, so the bars read as part of the page in both themes.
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

    /**
     * Commit the cookie store before this process can be killed.
     *
     * The session cookie is persistent, but the WebView holds it in memory and
     * writes it out lazily. An app backgrounded into a Custom Tab — which is
     * exactly what Google sign-in and the payment flow both do — is a strong
     * candidate for being reclaimed, and without this the customer can come
     * back signed out of a session the server still considers live.
     */
    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    private WebView webView() {
        return getBridge() == null ? null : getBridge().getWebView();
    }
}
