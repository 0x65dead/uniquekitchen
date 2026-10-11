package com.uniquekitchen.app;

import android.content.Context;
import android.util.Log;
import android.webkit.CookieManager;

import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;

/**
 * Handing the FCM token to the server.
 *
 * The request is authenticated with the session cookie the WebView holds,
 * because a push token is only useful once it is tied to a person: the server
 * has to know whose order to notify about. It is sent to
 * `POST /api/mobile/devices`, which upserts on the token so that a handset
 * changing hands moves the registration instead of adding a second one.
 *
 * Nothing here runs without a Firebase project. `FirebaseApp.getApps()` is
 * empty when `google-services.json` is absent, since the Google Services Gradle
 * plugin is not applied and nothing initialises — so this returns quietly
 * rather than throwing, and the feature is inert instead of broken.
 */
final class DeviceRegistration {

    private static final String TAG = "UniqueDevice";

    private DeviceRegistration() {}

    /**
     * Register this device, if there is anything to register with.
     *
     * Called when the app reaches a signed-in page, so that the cookie exists
     * and the token has somebody to belong to. Safe to call repeatedly: the
     * server upsert is idempotent and rate-limited.
     */
    static void registerIfPossible(Context context) {
        if (FirebaseApp.getApps(context).isEmpty()) {
            // Expected until a Firebase project is configured. Logged once at
            // debug level rather than warned about on every account visit.
            Log.d(TAG, "Firebase is not configured; skipping push registration");
            return;
        }

        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null) {
                Log.w(TAG, "Could not obtain an FCM token");
                return;
            }
            post(task.getResult());
        });
    }

    /** Called by the messaging service when a token rotates. */
    static void onTokenRefreshed(Context context, String token) {
        if (FirebaseApp.getApps(context).isEmpty()) return;
        post(token);
    }

    /**
     * POST the token, off the main thread.
     *
     * A single-use executor rather than a pool: this happens at most a few
     * times per install, and a failure is not retried here. The token is
     * re-sent on the next visit to a signed-in page, which is a better retry
     * than a backoff loop holding a token in memory.
     */
    private static void post(String token) {
        Executors.newSingleThreadExecutor().execute(() -> {
            HttpURLConnection connection = null;
            try {
                URL endpoint = new URL(BuildConfig.STOREFRONT_ORIGIN + "/api/mobile/devices");
                connection = (HttpURLConnection) endpoint.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(15_000);
                connection.setReadTimeout(15_000);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);

                // The session cookie. Without it the endpoint answers 401, which
                // is correct: an unauthenticated registration could never be
                // addressed to anyone.
                String cookie = CookieManager.getInstance().getCookie(BuildConfig.STOREFRONT_ORIGIN);
                if (cookie == null) {
                    Log.d(TAG, "No session cookie yet; registration deferred");
                    return;
                }
                connection.setRequestProperty("Cookie", cookie);

                String body = "{\"token\":\"" + token.replace("\"", "")
                        + "\",\"platform\":\"android\",\"appVersion\":\""
                        + BuildConfig.VERSION_NAME.replace("\"", "") + "\"}";
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }

                int status = connection.getResponseCode();
                // The status, never the token: a push token is a capability,
                // and logcat is readable by anyone with the handset plugged in.
                if (status == 200) {
                    Log.i(TAG, "Push registration accepted");
                } else {
                    Log.w(TAG, "Push registration rejected with status " + status);
                }
            } catch (Exception failure) {
                // The class name only. A message could carry the URL and, with
                // it, anything the server appended to it.
                Log.w(TAG, "Push registration failed: " + failure.getClass().getSimpleName());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }
}
