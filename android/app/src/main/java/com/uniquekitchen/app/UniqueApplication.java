package com.uniquekitchen.app;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;

/**
 * Process-wide setup.
 *
 * Only one thing needs doing before any screen exists: the notification
 * channel. From Android 8 a notification posted to a channel that was never
 * created is dropped by the system without an error, and the first order
 * update is the worst possible time to discover that.
 */
public class UniqueApplication extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        createOrderChannel();
    }

    /**
     * One channel, for order progress.
     *
     * Deliberately not several. A customer who turns off "Unique" notifications
     * because of marketing noise also turns off "your order is out for
     * delivery", so this app does not have a marketing channel to begin with;
     * if one is ever added it must be a separate channel so that the two can be
     * declined independently.
     */
    private void createOrderChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationChannel channel = new NotificationChannel(
                getString(R.string.fcm_channel_orders),
                getString(R.string.fcm_channel_orders_name),
                // IMPORTANCE_DEFAULT: it makes a sound and appears in the
                // shade, but does not interrupt full-screen. A payment
                // confirmation is important, not urgent.
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription(getString(R.string.fcm_channel_orders_description));
        channel.setShowBadge(true);

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.createNotificationChannel(channel);
    }
}
