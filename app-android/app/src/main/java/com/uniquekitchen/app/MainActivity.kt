package com.uniquekitchen.app

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import com.uniquekitchen.app.core.data.AccountRepository
import com.uniquekitchen.app.core.data.CartRepository
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.navigation.DeepLinks
import com.uniquekitchen.app.navigation.UkDestination
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The activity.
 *
 * `singleTask` in the manifest, so a payment return or a notification tap
 * arrives at [onNewIntent] on the instance that is already running rather than
 * starting a second copy with its own back stack and its own cart screen.
 *
 * It does three things and then gets out of the way: it keeps the splash up
 * until `GET /config` has answered (or failed), it turns an incoming link into
 * a destination, and it opens a payment page in a Custom Tab. Everything else
 * is `UkApp`.
 */
@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject
    lateinit var config: ConfigRepository

    @Inject
    lateinit var account: AccountRepository

    @Inject
    lateinit var cart: CartRepository

    /**
     * Where the launch intent pointed, if anywhere.
     *
     * Resolved before the graph is built so the app opens directly on the
     * linked screen instead of showing home and then jumping.
     */
    private var launchDestination: UkDestination? = null

    /** A link that arrived while we were already running. */
    private var pendingDestination by mutableStateOf<UkDestination?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        /*
         * The splash stays while `/config` is in flight.
         *
         * That request decides the image gateway, the states we deliver to and
         * every capability flag, so rendering before it lands means a first
         * frame with no product images and optional controls that pop in. It is
         * bounded: `keepOnScreenCondition` is released on failure too, because a
         * customer with no connection must still reach the app.
         */
        var ready = false
        splash.setKeepOnScreenCondition { !ready }

        launchDestination = intent?.toDestination()

        lifecycleScope.launch {
            config.load()
            ready = true
        }

        lifecycleScope.launch {
            // Resolves guest-or-signed-in and seeds the cart badge in one
            // request. A failure leaves the session Unknown rather than
            // treating a bad connection as a sign-out.
            account.refresh()
        }

        setContent {
            UkApp(
                startDestination = launchDestination,
                pendingDestination = pendingDestination,
                onPendingConsumed = { pendingDestination = null },
                onOpenPaymentPage = ::openPaymentPage,
            )
        }
    }

    /**
     * A link delivered to the running instance.
     *
     * This is the payment return's path, and the notification tap's. The
     * destination is handed to the composition rather than acted on here, so
     * there is one navigator and one back stack.
     */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.toDestination()?.let { pendingDestination = it }
    }

    override fun onResume() {
        super.onResume()
        /*
         * Coming back to the foreground — including back from the payment
         * Custom Tab — re-reads the cart badge. The customer may have
         * completed a payment, and the badge must follow the server rather than
         * whatever it happened to be when we went away.
         */
        lifecycleScope.launch { cart.refresh() }
    }

    /**
     * Turn an intent into a destination, discarding the host.
     *
     * The host is advice, not instruction: [DeepLinks.toPath] strips it, so a
     * crafted `unique://` link cannot choose which shop the app talks to. The
     * origin is a build constant and there is no code path that changes it.
     */
    private fun Intent.toDestination(): UkDestination? {
        if (action != Intent.ACTION_VIEW) return null
        val uri: Uri = data ?: return null
        val path = DeepLinks.toPath(
            scheme = uri.scheme,
            host = uri.host,
            path = uri.path,
            query = uri.encodedQuery,
        )
        return DeepLinks.resolve(path)
    }

    /**
     * Open Paystack's page in a Chrome Custom Tab.
     *
     * A Custom Tab and never a WebView this app owns. Two reasons, and both
     * matter: Paystack's page sets `X-Frame-Options` and cannot be framed, and a
     * third-party payment page must not run inside a component that shares a
     * cookie store with the session. The Custom Tab has the system browser's
     * own storage, its own certificate validation and a visible URL bar the
     * customer can check.
     *
     * The URL comes from `POST /orders/{n}/payment`, which the server
     * re-validates with `paymentRedirectTarget` before returning it. The check
     * here is the second one: an `https` scheme is required, so a provider
     * response that somehow carried `javascript:` or a custom scheme is
     * dropped rather than handed to the system.
     */
    private fun openPaymentPage(url: String) {
        val uri = runCatching { url.toUri() }.getOrNull() ?: return
        if (!uri.scheme.equals("https", ignoreCase = true)) return

        val intent = CustomTabsIntent.Builder()
            .setShowTitle(true)
            .setUrlBarHidingEnabled(false)
            .build()
        runCatching { intent.launchUrl(this, uri) }
    }
}
