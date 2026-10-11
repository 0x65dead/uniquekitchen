package com.uniquekitchen.app;

import android.content.Context;
import android.util.Log;

/**
 * Where an FCM token would be handed to the server.
 *
 * This is a seam, not an implementation, and it is honest about that. Storing a
 * push token is an authenticated write: the server has to tie the token to the
 * signed-in customer, which means the request must carry the session cookie the
 * WebView holds, and the endpoint has to be rate-limited and idempotent so that
 * a reinstall loop cannot fill a table.
 *
 * Two things are missing before that can be written, and neither can be
 * invented here:
 *
 *   1. A Firebase project, so that a token exists at all.
 *   2. `POST /api/mobile/devices` on the backend, with a `mobile_devices`
 *      table and a migration. The web application is under active development
 *      by another contributor as of 2026-10-10, so this half is specified in
 *      docs/ANDROID.md rather than added here, to avoid colliding with work in
 *      flight.
 *
 * Until both exist this records the event and returns. It does not queue, retry
 * or persist the token: a token held by a client the server has never heard of
 * is not useful, and writing it to local storage would only create something to
 * leak.
 */
final class DeviceRegistration {

    private static final String TAG = "UniqueDevice";

    private DeviceRegistration() {}

    static void onTokenRefreshed(Context context, String token) {
        // Never the token itself. A push token is a capability: anyone holding
        // it can send a notification that appears to come from this shop, and
        // logcat is readable by anyone with the device plugged in.
        Log.i(TAG, "FCM token available (" + token.length() + " chars); "
                + "registration endpoint not yet implemented — see docs/ANDROID.md");
    }
}
