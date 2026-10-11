package com.uniquekitchen.app;

import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Inbound push, and token rotation.
 *
 * Nothing here runs until a real Firebase project exists: without
 * `app/google-services.json` the Google Services Gradle plugin is not applied,
 * Firebase never initialises, and this service is never constructed. That is
 * the intended state of the feature today — the integration is complete and
 * inert, rather than absent or faked. docs/ANDROID.md lists exactly what has
 * to be configured to turn it on, including the backend endpoint that stores
 * the token, which does not exist yet.
 *
 * The payload contract is deliberately thin: a title, a body, and a path on
 * the storefront to open. The server decides the words, because the server is
 * the only thing that knows an order actually changed state. This class never
 * invents a notification from a data-only message.
 */
public class UniqueMessagingService extends FirebaseMessagingService {

    private static final String TAG = "UniqueMessaging";

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        // Tokens rotate on reinstall, restore and app-data clear. The server
        // must be told, or notifications go to a device that no longer exists.
        // Registration is the authenticated half of this feature and is
        // pending: see DeviceRegistration.
        DeviceRegistration.onTokenRefreshed(getApplicationContext(), token);
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        super.onMessageReceived(message);

        Map<String, String> data = message.getData();
        String title = firstNonEmpty(
                message.getNotification() != null ? message.getNotification().getTitle() : null,
                data.get("title"));
        String body = firstNonEmpty(
                message.getNotification() != null ? message.getNotification().getBody() : null,
                data.get("body"));

        // A message with nothing to say is a bug on the sending side, not
        // something to paper over with placeholder copy.
        if (title == null || body == null) {
            Log.w(TAG, "Dropped a push with no title or body");
            return;
        }

        // Only a path is accepted, never a full URL: a push that could name its
        // own origin would be a way to send a customer to an attacker's page
        // from inside our own notification.
        String path = data.get("path");
        Intent open = new Intent(this, MainActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (path != null && path.startsWith("/")) {
            open.setData(Uri.parse("unique://" + path));
        }

        PendingIntent pending = PendingIntent.getActivity(
                this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder notification =
                new NotificationCompat.Builder(this, getString(R.string.fcm_channel_orders))
                        .setSmallIcon(R.drawable.ic_notification)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                        .setContentIntent(pending)
                        .setAutoCancel(true);

        try {
            NotificationManagerCompat.from(this).notify(
                    // Collapse updates about the same order onto one entry
                    // rather than stacking four rows for one delivery.
                    path != null ? path.hashCode() : 0,
                    notification.build());
        } catch (SecurityException denied) {
            // POST_NOTIFICATIONS was refused. Nothing to do, and nothing worth
            // logging about the customer's choice.
            Log.i(TAG, "Notification permission not granted");
        }
    }

    private static String firstNonEmpty(String a, String b) {
        if (a != null && !a.trim().isEmpty()) return a;
        if (b != null && !b.trim().isEmpty()) return b;
        return null;
    }
}
