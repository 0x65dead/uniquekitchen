package com.uniquekitchen.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;

import org.junit.Test;

/**
 * The challenge binding, which is the only thing between a token intercepted
 * off a private URI scheme and somebody else's session.
 */
public class MobileAuthTest {

    @Test
    public void challengeIsTheShapeTheServerValidates() {
        // The server accepts /^[A-Za-z0-9_-]{43}$/ and rejects everything else.
        String challenge = MobileAuth.challengeFor(MobileAuth.newVerifier());
        assertEquals(43, challenge.length());
        assertTrue("unexpected characters: " + challenge, challenge.matches("[A-Za-z0-9_-]{43}"));
    }

    @Test
    public void challengeIsDeterministic() {
        // The verifier is stored before the flow and presented after it, across
        // a Custom Tab and possibly a process death. The two must agree.
        assertEquals(
                MobileAuth.challengeFor("fixed-verifier"),
                MobileAuth.challengeFor("fixed-verifier"));
    }

    @Test
    public void differentVerifiersGiveDifferentChallenges() {
        assertNotEquals(MobileAuth.challengeFor("a"), MobileAuth.challengeFor("b"));
    }

    @Test
    public void verifiersAreNotRepeated() {
        assertNotEquals(MobileAuth.newVerifier(), MobileAuth.newVerifier());
        assertEquals(43, MobileAuth.newVerifier().length());
    }

    /**
     * Pinned against a known digest, so that a rewrite of the encoder cannot
     * quietly disagree with the server's
     * `createHash('sha256').update(v).digest('base64url')`.
     */
    @Test
    public void challengeMatchesTheServersEncoding() {
        // SHA-256("abc") = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
        assertEquals(
                "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0",
                MobileAuth.challengeFor("abc"));
    }

    @Test
    public void base64UrlHandlesEveryTailLength() {
        // One, two and three trailing bytes take different branches.
        assertEquals("YQ", MobileAuth.base64Url("a".getBytes(StandardCharsets.UTF_8)));
        assertEquals("YWI", MobileAuth.base64Url("ab".getBytes(StandardCharsets.UTF_8)));
        assertEquals("YWJj", MobileAuth.base64Url("abc".getBytes(StandardCharsets.UTF_8)));
        assertEquals("YWJjZA", MobileAuth.base64Url("abcd".getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    public void base64UrlUsesTheUrlSafeAlphabet() {
        // 0xfb 0xff is "+/" in standard base64; url-safe must give "-_".
        assertEquals("-_8", MobileAuth.base64Url(new byte[] { (byte) 0xfb, (byte) 0xff }));
    }
}
