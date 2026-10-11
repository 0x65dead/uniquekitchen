package com.uniquekitchen.app;

/**
 * Turning an incoming link into a path on our own origin.
 *
 * Kept separate from MainActivity, and kept free of `android.net.Uri`, for one
 * reason: this is the security boundary of the deep-link feature, and a
 * boundary that cannot be unit-tested without an emulator does not get tested.
 * Every rule below has a case in DeepLinksTest.
 *
 * The contract is narrow on purpose. A caller — a notification, another app, a
 * link in an email — may say *where in the shop* to go. It may never say *which
 * shop*. The host is therefore discarded rather than trusted: this WebView
 * holds a live session cookie, and a link that could choose its own origin
 * would be a way to hand that session to someone else's page.
 */
final class DeepLinks {

    private DeepLinks() {}

    /**
     * @param scheme the incoming scheme, e.g. "https" or "unique"
     * @param host   the authority, which for `unique://account/orders` is the
     *               first path segment and for an App Link is our own domain
     * @param path   the path component, possibly empty
     * @param query  the encoded query, or null
     * @return an absolute path beginning with "/", safe to append to the
     *         configured origin; never null
     */
    static String toPath(String scheme, String host, String path, String query) {
        String resolved = path == null ? "" : path;

        if (isPrivateScheme(scheme) && notEmpty(host)) {
            // `unique://account/orders` parses "account" as the authority and
            // "/orders" as the path; rejoin them.
            resolved = "/" + host + resolved;
        } else if (resolved.isEmpty()) {
            // `unique://cart` has no path at all, only an authority. An
            // https link with no path is the storefront home.
            resolved = notEmpty(host) && isPrivateScheme(scheme) ? "/" + host : "/";
        }

        if (!resolved.startsWith("/")) resolved = "/" + resolved;

        // A protocol-relative path such as "//evil.example/x" is a URL, not a
        // path: appended to an origin the browser reads the host as evil's.
        // Collapse the leading slashes.
        while (resolved.startsWith("//")) resolved = resolved.substring(1);

        // A backslash is treated as a separator by some parsers and not others,
        // which is the whole trick behind "/\\evil.example".
        if (resolved.startsWith("/\\")) resolved = "/";

        return notEmpty(query) ? resolved + "?" + query : resolved;
    }

    private static boolean isPrivateScheme(String scheme) {
        return "unique".equalsIgnoreCase(scheme);
    }

    private static boolean notEmpty(String value) {
        return value != null && !value.isEmpty();
    }
}
