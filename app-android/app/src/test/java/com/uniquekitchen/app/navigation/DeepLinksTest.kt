package com.uniquekitchen.app.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The deep-link contract, including the cases that matter if somebody is
 * deliberately crafting a link.
 *
 * Carried over from the Capacitor build's `DeepLinksTest.java` — every case
 * there has a case here — because the rule survived the change of platform: a
 * caller may say where in the shop to go, never which shop.
 */
class DeepLinksTest {

    @Test
    fun `app link keeps the path`() {
        assertEquals(
            "/p/brass-tap",
            DeepLinks.toPath("https", "shop.example", "/p/brass-tap", null),
        )
    }

    @Test
    fun `app link keeps the query`() {
        assertEquals(
            "/shop?sort=price_asc",
            DeepLinks.toPath("https", "shop.example", "/shop", "sort=price_asc"),
        )
    }

    @Test
    fun `payment return survives intact`() {
        assertEquals(
            "/orders/UK-10102026-3/pay/return",
            DeepLinks.toPath("https", "shop.example", "/orders/UK-10102026-3/pay/return", null),
        )
    }

    @Test
    fun `private scheme rejoins authority and path`() {
        // unique://account/orders -> host "account", path "/orders"
        assertEquals("/account/orders", DeepLinks.toPath("unique", "account", "/orders", null))
    }

    @Test
    fun `private scheme with only an authority`() {
        assertEquals("/cart", DeepLinks.toPath("unique", "cart", "", null))
    }

    @Test
    fun `bare origin goes home`() {
        assertEquals("/", DeepLinks.toPath("https", "shop.example", "", null))
        assertEquals("/", DeepLinks.toPath("https", "shop.example", null, null))
    }

    /**
     * The host is advice, not instruction.
     *
     * Whatever domain a link claims, what comes out is a path. The origin is a
     * build constant and nothing in the app can change it, so a crafted
     * `unique://` link cannot point this app — carrying a live session cookie —
     * at somebody else's host.
     */
    @Test
    fun `a foreign host cannot redirect the app`() {
        assertEquals("/p/thing", DeepLinks.toPath("https", "evil.example", "/p/thing", null))
    }

    @Test
    fun `protocol relative path is collapsed`() {
        // "//evil.example/x" resolved against an origin would become evil's host.
        assertEquals(
            "/evil.example/x",
            DeepLinks.toPath("https", "shop.example", "//evil.example/x", null),
        )
    }

    @Test
    fun `backslash path is refused`() {
        assertEquals("/", DeepLinks.toPath("https", "shop.example", "/\\evil.example", null))
    }

    @Test
    fun `relative path is made absolute`() {
        assertEquals("/shop", DeepLinks.toPath("https", "shop.example", "shop", null))
    }

    /* ----------------------------------------------- resolving to a screen */

    @Test
    fun `product and category paths resolve to their screens`() {
        assertEquals(UkDestination.Product("brass-tap"), DeepLinks.resolve("/p/brass-tap"))
        assertEquals(UkDestination.Category("islands"), DeepLinks.resolve("/c/islands"))
    }

    @Test
    fun `shop carries its search term`() {
        assertEquals(UkDestination.Shop("oak island"), DeepLinks.resolve("/shop?q=oak%20island"))
        assertEquals(UkDestination.Shop(null), DeepLinks.resolve("/shop"))
    }

    @Test
    fun `an order number is upper-cased so one order has one route`() {
        assertEquals(
            UkDestination.Order("UK-10102026-3", fromPaymentReturn = false),
            DeepLinks.resolve("/orders/uk-10102026-3"),
        )
    }

    /**
     * The payment return asks; it does not answer.
     *
     * `fromPaymentReturn` makes the order screen poll
     * `GET /orders/{n}/payment`. It is deliberately **not** a signal that the
     * payment succeeded — a link anybody can craft must not be able to tell
     * this app that money arrived.
     */
    @Test
    fun `a payment return marks itself for verification, not for success`() {
        val destination = DeepLinks.resolve("/orders/UK-10102026-3/pay/return")
        assertEquals(
            UkDestination.Order("UK-10102026-3", fromPaymentReturn = true),
            destination,
        )
    }

    @Test
    fun `the pay page itself is not a return`() {
        assertEquals(
            UkDestination.Order("UK-10102026-3", fromPaymentReturn = false),
            DeepLinks.resolve("/orders/UK-10102026-3/pay"),
        )
    }

    @Test
    fun `account paths resolve to the right screen`() {
        assertEquals(UkDestination.Orders, DeepLinks.resolve("/account/orders"))
        assertEquals(UkDestination.Account, DeepLinks.resolve("/account"))
        assertEquals(UkDestination.SignIn, DeepLinks.resolve("/signin"))
        assertEquals(UkDestination.KitchenDesign, DeepLinks.resolve("/kitchen-design"))
        assertEquals(UkDestination.Cart, DeepLinks.resolve("/cart"))
        assertEquals(UkDestination.Home, DeepLinks.resolve("/"))
    }

    /**
     * An unknown path leaves the app alone.
     *
     * Null rather than home: a link for a feature this build does not have
     * should not throw somebody back to the home screen having lost their
     * place.
     */
    @Test
    fun `an unknown path resolves to nothing`() {
        assertNull(DeepLinks.resolve("/admin/orders"))
        assertNull(DeepLinks.resolve("/blog/2026/kitchens"))
    }

    /**
     * The two halves compose, which is how the app actually uses them.
     *
     * A crafted host plus a real path still lands on our own screen.
     */
    @Test
    fun `a crafted link lands on our own screen`() {
        val path = DeepLinks.toPath("unique", "p", "/brass-tap", null)
        assertEquals(UkDestination.Product("brass-tap"), DeepLinks.resolve(path))
    }

    @Test
    fun `a slug is encoded into the route so it cannot rewrite it`() {
        // A product whose slug contains a slash would otherwise add a path
        // segment and land on a different destination.
        val route = UkDestination.Product("oak/island").route
        assertTrue("route was $route", route.startsWith("product/"))
        assertEquals("product/oak%2Fisland", route)
    }
}
