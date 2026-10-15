package com.uniquekitchen.app.core.network.dto

import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.CheckoutBlock
import com.uniquekitchen.app.core.model.FulfilmentState
import com.uniquekitchen.app.core.model.PaymentState
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The wire-to-domain mapping, where every nullable field becomes a decision.
 *
 * These are not shape tests. Each one is a case where getting the mapping
 * wrong shows a customer something untrue: an invented stock figure, a
 * timeline with no position, a payment reported as finished because the app
 * could not read the answer.
 */
class MappersTest {

    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    /* ------------------------------------------------------- availability */

    @Test
    fun `untracked stock is available with no ceiling, not zero`() {
        val product = summary(inStock = true, availableQuantity = null).toModel()

        // Null means "available, with no ceiling we were told about". A UI that
        // read this as 0 would render "0 left" on a product it can sell.
        assertEquals(Availability.InStock(remaining = null), product.availability)
        assertTrue(product.availability.canAddToCart)
    }

    @Test
    fun `a tracked low figure survives as a number the UI may state`() {
        val product = summary(inStock = true, availableQuantity = 2).toModel()
        assertEquals(Availability.InStock(remaining = 2), product.availability)
    }

    @Test
    fun `a tracked zero with inStock true is still not offered as a ceiling`() {
        // The server should not send this pair, but if it does, "0 left" is
        // worse than saying nothing about the ceiling.
        val product = summary(inStock = true, availableQuantity = 0).toModel()
        assertEquals(Availability.InStock(remaining = null), product.availability)
    }

    @Test
    fun `out of stock cannot be added to a cart`() {
        val product = summary(inStock = false, availableQuantity = 0).toModel()
        assertEquals(Availability.OutOfStock, product.availability)
        assertFalse(product.availability.canAddToCart)
    }

    /**
     * Quote-only wins over everything, including `inStock`.
     *
     * A made-to-order kitchen is not "out of stock" and not "in stock" — it is
     * not sold this way at all, and offering a retry or a notify on it answers
     * a question nobody asked.
     */
    @Test
    fun `requiresQuote beats the stock flags`() {
        val inStockQuote = summary(inStock = true, availableQuantity = 5, requiresQuote = true)
        assertEquals(Availability.QuoteOnly, inStockQuote.toModel().availability)

        val outOfStockQuote = summary(inStock = false, availableQuantity = 0, requiresQuote = true)
        assertEquals(Availability.QuoteOnly, outOfStockQuote.toModel().availability)
    }

    /* --------------------------------------------------- quick add rules */

    @Test
    fun `no quick add without a server-resolved variant`() {
        val unresolved = summary(inStock = true, availableQuantity = null)
            .copy(quickAddVariantId = null, variantCount = 3)
            .toModel()
        assertFalse(unresolved.canQuickAdd)
    }

    @Test
    fun `no quick add on something out of stock even with a variant id`() {
        val soldOut = summary(inStock = false, availableQuantity = 0)
            .copy(quickAddVariantId = "v-1")
            .toModel()
        assertFalse(soldOut.canQuickAdd)
    }

    /* ---------------------------------------------- anti-dark-pattern */

    /**
     * `soldCount` and `dealEndsAt` do not reach the domain.
     *
     * The server sends no `soldCount` at all and `dealEndsAt` as an instant.
     * Neither survives the mapping, so no screen can render a counter or a
     * countdown even by accident — deleting the field is a stronger rule than
     * remembering not to use it.
     */
    @Test
    fun `a deal instant on the wire does not reach the domain`() {
        val withDeal = summary(inStock = true, availableQuantity = null)
            .copy(dealEndsAt = "2026-10-19T23:59:59.000Z")
        val product = withDeal.toModel()

        // There is no field to assert against: the type has none. This asserts
        // the mapping still works and that nothing was silently smuggled into
        // a name that could be rendered.
        assertEquals("Lagos Oak Island", product.name)
        assertEquals(
            emptyList<String>(),
            Product::class.java.declaredFields.map { it.name }
                .filter { it.contains("sold", true) || it.contains("deal", true) },
        )
    }

    /* ----------------------------------------------------------- tracking */

    /**
     * The timeline, in the shape `trackingProgress` actually sends.
     *
     * The server sends `{steps:[{state,label,done,current}], offLadder}`. An
     * earlier revision of the DTO guessed at `reached`/`currentIndex`/
     * `terminal`, none of which the server has ever sent: every step parsed as
     * not-reached and the timeline rendered blank on a shipped order. This is
     * the regression test for that.
     */
    @Test
    fun `tracking parses the server's own field names`() {
        val wire = """
            {
              "steps": [
                {"state":"CONFIRMED","label":"Order confirmed","done":true,"current":false},
                {"state":"PROCESSING","label":"Being prepared","done":false,"current":true},
                {"state":"SHIPPED","label":"Shipped","done":false,"current":false}
              ],
              "offLadder": false
            }
        """.trimIndent()

        val tracking = json.decodeFromString<TrackingDto>(wire).toModel()

        assertEquals(3, tracking.steps.size)
        assertTrue(tracking.steps[0].done)
        assertTrue(tracking.steps[1].current)
        assertFalse(tracking.steps[2].done)
        assertFalse(tracking.steps[2].current)
        assertEquals(1, tracking.currentIndex)
        assertFalse(tracking.offLadder)
        assertEquals(FulfilmentState.Processing, tracking.steps[1].state)
    }

    @Test
    fun `a cancelled order is off the ladder and gets no position`() {
        val wire = """
            {"steps":[{"state":"CONFIRMED","label":"Order confirmed","done":false,"current":false}],
             "offLadder":true}
        """.trimIndent()

        val tracking = json.decodeFromString<TrackingDto>(wire).toModel()

        assertTrue(tracking.offLadder)
        assertEquals(-1, tracking.currentIndex)
    }

    @Test
    fun `a step with no label is dropped rather than rendered blank`() {
        val wire = """{"steps":[{"state":"CONFIRMED","done":true},{"label":"  "}],"offLadder":false}"""
        assertEquals(0, json.decodeFromString<TrackingDto>(wire).toModel().steps.size)
    }

    /* ------------------------------------------------------------- states */

    /**
     * An unknown state is never "finished".
     *
     * A server that learns a new payment state must not turn this app into one
     * that reports a payment as settled because it could not read the answer.
     */
    @Test
    fun `an unknown payment state is Unknown and has not settled`() {
        val state = PaymentState.fromWire("SOME_NEW_STATE")
        assertEquals(PaymentState.Unknown, state)
        assertFalse(state.moneyArrived)
        assertFalse(state.canRetryPayment)
    }

    @Test
    fun `an unknown fulfilment state is Unknown and not off the ladder`() {
        val state = FulfilmentState.fromWire("TELEPORTED")
        assertEquals(FulfilmentState.Unknown, state)
        assertFalse(state.offLadder)
    }

    @Test
    fun `settled is read from the server's field and never derived`() {
        // The server says PROCESSING and settled=false. An app that derived
        // `settled` from the state would agree here — so the interesting case
        // is the contradiction: settled=true must win, because only the server
        // has asked the provider.
        val wire = """{"paymentState":"PROCESSING","settled":true,"methods":[]}"""
        val status = json.decodeFromString<PaymentStatusResponse>(wire).toModel()
        assertTrue(status.settled)
        assertEquals(PaymentState.Processing, status.state)
    }

    @Test
    fun `a payment return that says nothing leaves settled false`() {
        val wire = """{"paymentState":"PENDING","methods":[]}"""
        val status = json.decodeFromString<PaymentStatusResponse>(wire).toModel()
        assertFalse(status.settled)
    }

    /* ------------------------------------------------------------ checkout */

    @Test
    fun `an unrecognised block reason does not let the order through`() {
        assertEquals(CheckoutBlock.Unavailable, CheckoutBlock.fromWire("SOMETHING_NEW"))
        assertNull(CheckoutBlock.fromWire(null))
        assertNull(CheckoutBlock.fromWire(""))
        assertEquals(CheckoutBlock.SoldOut, CheckoutBlock.fromWire("SOLD_OUT"))
    }

    /**
     * The delivery trap, in one test.
     *
     * `deliveryConfigured = false` with `deliveryKobo = 0` is the server saying
     * "no zone covers this state". A UI that read the figure without the flag
     * would print "Delivery ₦0" and promise free delivery nobody agreed to.
     * This asserts both fields survive so the UI can tell them apart.
     */
    @Test
    fun `an unconfigured delivery keeps its flag alongside its zero`() {
        val wire = """
            {"cart":{"lines":[],"itemCount":0,"subtotalKobo":4500000},
             "summary":{"subtotalKobo":4500000,"deliveryKobo":0,"totalKobo":4500000,
                        "deliveryConfigured":false},
             "blocked":null}
        """.trimIndent()

        val quote = json.decodeFromString<CheckoutQuoteResponse>(wire).toModel()

        assertFalse(quote.summary.deliveryConfigured)
        assertEquals(0L, quote.summary.deliveryKobo)
        assertNull(quote.summary.deliveryZoneName)
    }

    /* ---------------------------------------------------------- addresses */

    /**
     * A blank optional is sent as absent, not as "".
     *
     * `addressSchema` accepts an omitted `area` or the empty string, and the
     * app's JSON omits nulls — so sending null is what "the customer left it
     * empty" has to mean. A whitespace-only value would otherwise be stored.
     */
    @Test
    fun `blank optional address lines are sent as absent`() {
        val dto = com.uniquekitchen.app.core.model.Address(
            fullName = " Adaeze Okafor ",
            phone = " 08031234567 ",
            street = " 12 Bourdillon Road ",
            area = "   ",
            city = " Lagos ",
            state = "Lagos",
            postalCode = "",
        ).toDto()

        assertNull(dto.area)
        assertNull(dto.postalCode)
        assertEquals("Adaeze Okafor", dto.fullName)
        assertEquals("12 Bourdillon Road", dto.street)
        assertEquals("NG", dto.country)
    }

    /* ---------------------------------------------------------------- misc */

    @Test
    fun `a product with no gallery still gets its primary image`() {
        val wire = """
            {"product":{"id":"p-1","sku":"S","name":"Lagos Oak Island","slug":"lagos-oak-island",
              "categoryId":"c","categoryName":"Islands","categorySlug":"islands",
              "priceKobo":4500000,"inStock":true,
              "image":{"cid":"bafyprimary"},"images":[]},
             "reviews":[],"related":[],"deliveryStates":[]}
        """.trimIndent()

        val detail = json.decodeFromString<ProductDetailResponse>(wire).toModel()

        assertEquals(1, detail.images.size)
        assertEquals("bafyprimary", detail.images.first().cid)
        // Alt text falls back to the product name: "image" tells a screen
        // reader nothing.
        assertEquals("Lagos Oak Island", detail.images.first().alt)
    }

    @Test
    fun `an empty rail is dropped so no screen renders a titled void`() {
        val wire = """
            {"departments":[],
             "rails":[{"key":"featured","title":"Picked for the home","products":[]}],
             "freeDeliveryThresholdKobo":null}
        """.trimIndent()

        assertEquals(0, json.decodeFromString<HomeResponse>(wire).toModel().rails.size)
    }

    @Test
    fun `a page count of zero is normalised so hasMore cannot lie`() {
        val wire = """{"items":[],"total":0,"page":1,"perPage":24,"pageCount":0}"""
        val page = json.decodeFromString<ProductPageResponse>(wire).toModel()
        assertEquals(1, page.pageCount)
        assertFalse(page.hasMore)
    }

    private fun summary(
        inStock: Boolean,
        availableQuantity: Int?,
        requiresQuote: Boolean = false,
    ) = ProductSummaryDto(
        id = "p-1",
        sku = "SKU-1",
        name = "Lagos Oak Island",
        slug = "lagos-oak-island",
        categoryId = "c-1",
        categoryName = "Islands",
        categorySlug = "islands",
        priceKobo = 4_500_000,
        inStock = inStock,
        availableQuantity = availableQuantity,
        requiresQuote = requiresQuote,
        quickAddVariantId = "v-1",
    )
}

private typealias Product = com.uniquekitchen.app.core.model.Product
