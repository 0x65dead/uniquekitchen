package com.uniquekitchen.app.core.testing

import com.uniquekitchen.app.core.model.Address
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Cart
import com.uniquekitchen.app.core.model.CartLine
import com.uniquekitchen.app.core.model.CatalogueFacets
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.CheckoutSummary
import com.uniquekitchen.app.core.model.FulfilmentState
import com.uniquekitchen.app.core.model.HomeFeed
import com.uniquekitchen.app.core.model.LabelledState
import com.uniquekitchen.app.core.model.Order
import com.uniquekitchen.app.core.model.OrderItem
import com.uniquekitchen.app.core.model.PaymentState
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductDetail
import com.uniquekitchen.app.core.model.ProductRail
import com.uniquekitchen.app.core.model.ProductVariant
import com.uniquekitchen.app.core.model.UkImage

/**
 * Fixtures, for the states the seeded database cannot produce.
 *
 * This is the module `BACKEND_GAP.md §5` makes necessary: the development
 * database has 6 published products, **0 variants, 0 delivery zones and 1
 * review**. So the variant sheet, the sold-out-variant rule, a priced delivery
 * quote and a populated reviews block have no rows anywhere to be verified
 * against. They are verified here instead, and the gap is recorded rather than
 * papered over.
 *
 * Every figure is kobo and every default is the *boring* case, so a test that
 * cares about one field sets one field and the reader can see what it is about.
 */
object Fixtures {

    fun product(
        id: String = "p-1",
        name: String = "Lagos Oak Island",
        slug: String = "lagos-oak-island",
        priceKobo: Long = 45_000_00,
        compareAtKobo: Long? = null,
        availability: Availability = Availability.InStock(remaining = null),
        quickAddVariantId: String? = "v-1",
        variantCount: Int = 0,
        ratingAverage: Double = 0.0,
        ratingCount: Int = 0,
        isNewArrival: Boolean = false,
        isBestseller: Boolean = false,
        imageCid: String? = "bafytestcid",
    ): Product = Product(
        id = id,
        sku = "SKU-$id",
        name = name,
        slug = slug,
        categoryName = "Islands",
        categorySlug = "islands",
        priceKobo = priceKobo,
        compareAtKobo = compareAtKobo,
        availability = availability,
        image = UkImage(cid = imageCid, alt = name),
        ratingAverage = ratingAverage,
        ratingCount = ratingCount,
        variantCount = variantCount,
        quickAddVariantId = quickAddVariantId,
        isNewArrival = isNewArrival,
        isBestseller = isBestseller,
    )

    /** A product that cannot be bought: the sold-out PDP's subject. */
    fun soldOutProduct(id: String = "p-sold-out"): Product = product(
        id = id,
        name = "Abuja Walnut Run",
        slug = "abuja-walnut-run",
        availability = Availability.OutOfStock,
        // Null, not "v-1": the server does not offer a quick add for something
        // it cannot sell, and a fixture that did would hide the bug.
        quickAddVariantId = null,
    )

    /** Made to order: priced, but the path is an enquiry rather than a cart. */
    fun quoteOnlyProduct(id: String = "p-quote"): Product = product(
        id = id,
        name = "Bespoke Fitted Kitchen",
        slug = "bespoke-fitted-kitchen",
        availability = Availability.QuoteOnly,
        quickAddVariantId = null,
    )

    /** Tracked stock, low. The only shape that may say "2 left". */
    fun lowStockProduct(remaining: Int = 2, id: String = "p-low"): Product = product(
        id = id,
        availability = Availability.InStock(remaining = remaining),
    )

    fun variant(
        id: String = "v-1",
        name: String = "Oak, 1800mm",
        priceKobo: Long = 45_000_00,
        availability: Availability = Availability.InStock(remaining = null),
    ): ProductVariant = ProductVariant(
        id = id,
        sku = "SKU-$id",
        name = name,
        priceKobo = priceKobo,
        compareAtKobo = null,
        availability = availability,
    )

    fun category(
        id: String = "c-1",
        name: String = "Islands",
        slug: String = "islands",
        parentId: String? = null,
        productCount: Int = 4,
    ): Category = Category(
        id = id,
        parentId = parentId,
        name = name,
        slug = slug,
        description = null,
        image = UkImage(cid = null, alt = name),
        productCount = productCount,
    )

    fun homeFeed(
        departments: List<Category> = listOf(category()),
        rails: List<ProductRail> = listOf(
            ProductRail(
                key = "featured",
                title = "Picked for the home",
                subtitle = "Chosen by our showroom team",
                categorySlug = null,
                products = listOf(product()),
            ),
        ),
        freeDeliveryThresholdKobo: Long? = null,
    ): HomeFeed = HomeFeed(departments, rails, freeDeliveryThresholdKobo)

    fun productDetail(
        product: Product = product(),
        variants: List<ProductVariant> = emptyList(),
        reviews: List<com.uniquekitchen.app.core.model.Review> = emptyList(),
        deliveryStates: List<String> = emptyList(),
        lowStock: Boolean = false,
    ): ProductDetail = ProductDetail(
        product = product,
        description = "A solid oak island, built in Lagos.",
        specifications = mapOf("Width" to "1800 mm", "Finish" to "Oiled oak"),
        shippingInfo = null,
        returnInfo = null,
        images = listOf(product.image),
        variants = variants,
        lowStock = lowStock,
        reviews = reviews,
        related = emptyList(),
        deliveryStates = deliveryStates,
    )

    val emptyFacets: CatalogueFacets = CatalogueFacets(
        minPriceKobo = 0,
        maxPriceKobo = 0,
        categories = emptyList(),
        tags = emptyList(),
        ratedProducts = 0,
    )

    fun cartLine(
        itemId: String = "i-1",
        quantity: Int = 1,
        unitPriceKobo: Long = 45_000_00,
        maxQuantity: Int? = null,
        available: Boolean = true,
        notice: String? = null,
    ): CartLine = CartLine(
        itemId = itemId,
        productId = "p-1",
        variantId = "v-1",
        productSlug = "lagos-oak-island",
        productName = "Lagos Oak Island",
        variantName = null,
        sku = "SKU-p-1",
        image = UkImage(cid = "bafytestcid", alt = "Lagos Oak Island"),
        unitPriceKobo = unitPriceKobo,
        compareAtKobo = null,
        quantity = quantity,
        lineTotalKobo = unitPriceKobo * quantity,
        available = available,
        notice = notice,
        maxQuantity = maxQuantity,
        requiresQuote = false,
    )

    fun cart(
        lines: List<CartLine> = listOf(cartLine()),
        unavailable: List<com.uniquekitchen.app.core.model.UnavailableLine> = emptyList(),
        freeDeliveryThresholdKobo: Long? = null,
    ): Cart = Cart(
        cartId = "cart-1",
        lines = lines,
        itemCount = lines.sumOf { it.quantity },
        subtotalKobo = lines.sumOf { it.lineTotalKobo },
        unavailable = unavailable,
        hasQuoteOnlyItems = false,
        freeDeliveryThresholdKobo = freeDeliveryThresholdKobo,
    )

    fun address(state: String = "Lagos"): Address = Address(
        fullName = "Adaeze Okafor",
        phone = "08031234567",
        street = "12 Bourdillon Road",
        area = "Ikoyi",
        city = "Lagos",
        state = state,
        postalCode = null,
    )

    /**
     * A summary with no delivery zone — the default on this deployment.
     *
     * `deliveryConfigured = false` and `deliveryKobo = 0`, which together are
     * the trap: a UI that renders the figure without reading the flag shows
     * "Delivery ₦0" and promises free delivery nobody agreed to.
     */
    fun unconfiguredDeliverySummary(subtotalKobo: Long = 45_000_00): CheckoutSummary =
        CheckoutSummary(
            itemCount = 1,
            subtotalKobo = subtotalKobo,
            discountKobo = 0,
            promotionDiscountKobo = 0,
            deliveryKobo = 0,
            taxKobo = 0,
            taxLabel = null,
            taxIncludedKobo = 0,
            totalKobo = subtotalKobo,
            deliveryConfigured = false,
            deliveryZoneName = null,
            deliveryFreeReason = null,
            minDays = null,
            maxDays = null,
            deliveryWindow = null,
            appliedPromotionCode = null,
            promotionMessage = null,
        )

    fun summary(
        subtotalKobo: Long = 45_000_00,
        deliveryKobo: Long = 5_000_00,
        discountKobo: Long = 0,
        deliveryConfigured: Boolean = true,
    ): CheckoutSummary = unconfiguredDeliverySummary(subtotalKobo).copy(
        deliveryKobo = deliveryKobo,
        discountKobo = discountKobo,
        deliveryConfigured = deliveryConfigured,
        deliveryZoneName = if (deliveryConfigured) "Lagos Mainland" else null,
        minDays = if (deliveryConfigured) 2 else null,
        maxDays = if (deliveryConfigured) 4 else null,
        totalKobo = subtotalKobo + deliveryKobo - discountKobo,
    )

    fun paymentState(
        state: PaymentState = PaymentState.Pending,
        label: String = "Awaiting payment",
    ): LabelledState<PaymentState> = LabelledState(state, label, "We have not received payment yet.")

    fun fulfilmentState(
        state: FulfilmentState = FulfilmentState.Unfulfilled,
        label: String = "Not yet processed",
    ): LabelledState<FulfilmentState> = LabelledState(state, label, "We will confirm shortly.")

    fun order(
        orderNumber: String = "UK-14102026-1",
        payment: LabelledState<PaymentState> = paymentState(),
        fulfilment: LabelledState<FulfilmentState> = fulfilmentState(),
        totalKobo: Long = 50_000_00,
    ): Order = Order(
        orderNumber = orderNumber,
        payment = payment,
        fulfilment = fulfilment,
        currency = "NGN",
        subtotalKobo = 45_000_00,
        discountKobo = 0,
        deliveryKobo = 5_000_00,
        taxKobo = 0,
        totalKobo = totalKobo,
        refundedKobo = 0,
        refundedAtIso = null,
        promotionCode = null,
        contactName = "Adaeze Okafor",
        contactEmail = "adaeze@example.com",
        contactPhone = "+2348031234567",
        deliveryAddress = address(),
        deliveryZoneName = "Lagos Mainland",
        estimatedFromIso = null,
        estimatedToIso = null,
        trackingNumber = null,
        notes = null,
        placedAtIso = "2026-10-14T09:00:00.000Z",
        paidAtIso = null,
        cancelledAtIso = null,
        paymentExpiresAtIso = null,
        verificationToken = "verify-token",
        items = listOf(
            OrderItem(
                id = "oi-1",
                productId = "p-1",
                productSlug = "lagos-oak-island",
                productName = "Lagos Oak Island",
                variantName = null,
                sku = "SKU-p-1",
                image = UkImage(cid = "bafytestcid", alt = "Lagos Oak Island"),
                unitPriceKobo = 45_000_00,
                quantity = 1,
                lineTotalKobo = 45_000_00,
            ),
        ),
    )
}
