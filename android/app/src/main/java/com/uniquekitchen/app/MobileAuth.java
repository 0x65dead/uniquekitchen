package com.uniquekitchen.app;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;

/**
 * The app's half of the Google sign-in handoff.
 *
 * Google refuses OAuth in an embedded WebView, so consent runs in a Custom Tab
 * — the system browser, with its own cookie jar. The session it creates is
 * therefore not the app's. The server mints a one-time handoff token to bridge
 * that gap, and this class supplies the binding that makes the token safe to
 * carry over a private URI scheme, which any other installed app could also
 * register.
 *
 * It is PKCE, for PKCE's reason. A random `verifier` stays on the device; only
 * `SHA-256(verifier)` is sent when the flow starts. A hostile app that
 * intercepts the returning token cannot produce the verifier, so the token
 * alone buys nothing.
 *
 * Pure Java on purpose: no `android.*` import, so every rule here is covered by
 * MobileAuthTest on the JVM instead of needing a device.
 */
final class MobileAuth {

    private MobileAuth() {}

    private static final SecureRandom RANDOM = new SecureRandom();

    /** 256 bits. The verifier never leaves the device, but it still has to be unguessable. */
    static String newVerifier() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return base64Url(bytes);
    }

    /** base64url(SHA-256(verifier)) — 43 characters, which is what the server validates. */
    static String challengeFor(String verifier) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return base64Url(digest.digest(verifier.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            // SHA-256 is required of every Java platform.
            throw new IllegalStateException(impossible);
        }
    }

    /**
     * base64url, unpadded.
     *
     * Hand-written rather than java.util.Base64, which needs API 26 while this
     * app supports 24, and rather than android.util.Base64, which would drag
     * the framework into a unit test. A dozen lines is cheaper than either, and
     * MobileAuthTest pins it against a known SHA-256 so it cannot silently
     * disagree with the server's `digest('base64url')`.
     */
    static String base64Url(byte[] input) {
        final char[] alphabet =
                "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".toCharArray();
        StringBuilder out = new StringBuilder((input.length + 2) / 3 * 4);
        for (int i = 0; i < input.length; i += 3) {
            int remaining = input.length - i;
            int chunk = (input[i] & 0xff) << 16;
            if (remaining > 1) chunk |= (input[i + 1] & 0xff) << 8;
            if (remaining > 2) chunk |= (input[i + 2] & 0xff);

            out.append(alphabet[(chunk >>> 18) & 0x3f]);
            out.append(alphabet[(chunk >>> 12) & 0x3f]);
            // Unpadded, so a one- or two-byte tail emits two or three characters.
            if (remaining > 1) out.append(alphabet[(chunk >>> 6) & 0x3f]);
            if (remaining > 2) out.append(alphabet[chunk & 0x3f]);
        }
        return out.toString();
    }
}
