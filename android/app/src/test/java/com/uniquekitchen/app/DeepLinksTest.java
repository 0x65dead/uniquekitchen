package com.uniquekitchen.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/**
 * The deep-link contract, including the cases that matter if someone is
 * deliberately crafting a link.
 */
public class DeepLinksTest {

    @Test
    public void appLinkKeepsThePath() {
        assertEquals("/p/brass-tap",
                DeepLinks.toPath("https", "shop.example", "/p/brass-tap", null));
    }

    @Test
    public void appLinkKeepsTheQuery() {
        assertEquals("/shop?sort=price_asc",
                DeepLinks.toPath("https", "shop.example", "/shop", "sort=price_asc"));
    }

    @Test
    public void paymentReturnSurvivesIntact() {
        assertEquals("/orders/UK-10102026-3/pay/return",
                DeepLinks.toPath("https", "shop.example",
                        "/orders/UK-10102026-3/pay/return", null));
    }

    @Test
    public void privateSchemeRejoinsAuthorityAndPath() {
        // unique://account/orders -> host "account", path "/orders"
        assertEquals("/account/orders",
                DeepLinks.toPath("unique", "account", "/orders", null));
    }

    @Test
    public void privateSchemeWithOnlyAnAuthority() {
        assertEquals("/cart", DeepLinks.toPath("unique", "cart", "", null));
    }

    @Test
    public void bareOriginGoesHome() {
        assertEquals("/", DeepLinks.toPath("https", "shop.example", "", null));
        assertEquals("/", DeepLinks.toPath("https", "shop.example", null, null));
    }

    /**
     * The host is advice, not instruction.
     *
     * Whatever domain a link claims, the result is a path that will be appended
     * to the origin compiled into the build. An attacker who gets
     * `unique://` delivered cannot redirect the WebView off our origin.
     */
    @Test
    public void foreignHostCannotRedirectTheWebView() {
        assertEquals("/p/thing",
                DeepLinks.toPath("https", "evil.example", "/p/thing", null));
    }

    @Test
    public void protocolRelativePathIsCollapsed() {
        // "//evil.example/x" appended to an origin would resolve to evil's host.
        assertEquals("/evil.example/x",
                DeepLinks.toPath("https", "shop.example", "//evil.example/x", null));
    }

    @Test
    public void backslashPathIsRefused() {
        assertEquals("/", DeepLinks.toPath("https", "shop.example", "/\\\\evil.example", null));
    }

    @Test
    public void relativePathIsMadeAbsolute() {
        assertEquals("/shop", DeepLinks.toPath("https", "shop.example", "shop", null));
    }
}
