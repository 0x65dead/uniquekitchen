package com.uniquekitchen.app.core.network.dto

import com.uniquekitchen.app.core.model.Address
import com.uniquekitchen.app.core.model.AppConfig
import com.uniquekitchen.app.core.model.Availability
import com.uniquekitchen.app.core.model.Capabilities
import com.uniquekitchen.app.core.model.Cart
import com.uniquekitchen.app.core.model.CartLine
import com.uniquekitchen.app.core.model.CatalogueFacets
import com.uniquekitchen.app.core.model.Category
import com.uniquekitchen.app.core.model.CheckoutBlock
import com.uniquekitchen.app.core.model.CheckoutQuote
import com.uniquekitchen.app.core.model.CheckoutSummary
import com.uniquekitchen.app.core.model.CommerceConfig
import com.uniquekitchen.app.core.model.DeliveryQuote
import com.uniquekitchen.app.core.model.DeliveryZone
import com.uniquekitchen.app.core.model.DeliveryZones
import com.uniquekitchen.app.core.model.FacetCategory
import com.uniquekitchen.app.core.model.FacetTag
import com.uniquekitchen.app.core.model.FulfilmentState
import com.uniquekitchen.app.core.model.HomeFeed
import com.uniquekitchen.app.core.model.Wallet
import com.uniquekitchen.app.core.model.WalletBankAccount
import com.uniquekitchen.app.core.model.WalletOverview
import com.uniquekitchen.app.core.model.WalletTransaction
import com.uniquekitchen.app.core.model.WalletWithdrawal
import com.uniquekitchen.app.core.model.LabelledState
import com.uniquekitchen.app.core.model.MeSnapshot
import com.uniquekitchen.app.core.model.MediaConfig
import com.uniquekitchen.app.core.model.Order
import com.uniquekitchen.app.core.model.OrderDetail
import com.uniquekitchen.app.core.model.OrderItem
import com.uniquekitchen.app.core.model.OrderSummary
import com.uniquekitchen.app.core.model.Payment
import com.uniquekitchen.app.core.model.PaymentHandoff
import com.uniquekitchen.app.core.model.PaymentMethod
import com.uniquekitchen.app.core.model.PaymentState
import com.uniquekitchen.app.core.model.PaymentStatus
import com.uniquekitchen.app.core.model.PaymentsConfig
import com.uniquekitchen.app.core.model.PlacedOrder
import com.uniquekitchen.app.core.model.Product
import com.uniquekitchen.app.core.model.ProductDetail
import com.uniquekitchen.app.core.model.ProductPage
import com.uniquekitchen.app.core.model.ProductRail
import com.uniquekitchen.app.core.model.ProductVariant
import com.uniquekitchen.app.core.model.Review
import com.uniquekitchen.app.core.model.SavedAddress
import com.uniquekitchen.app.core.model.Tracking
import com.uniquekitchen.app.core.model.TrackingStep
import com.uniquekitchen.app.core.model.UkImage
import com.uniquekitchen.app.core.model.User
import com.uniquekitchen.app.core.model.WishlistItem

/**
 * Wire → domain. One direction only.
 *
 * This is where a nullable wire field becomes a decision, and the decisions are
 * the point of the file:
 *
 *  - **`availableQuantity` null means untracked, not zero.** A merchant who
 *    does not count stock has no ceiling, so the UI must not render "0 left"
 *    or invent "many left". [availability] folds three wire fields into one
 *    value the UI can exhaustively `when` over, so no screen gets to combine
 *    them its own way.
 *
 *  - **`soldCount` and `dealEndsAt` are not carried across.** The server does
 *    not send the first at all; the second arrives and is dropped here, so no
 *    domain object can hold the input to a countdown. Deleting the field is a
 *    stronger rule than remembering not to render it.
 *
 *  - **An unknown enum value never becomes null.** [PaymentState.fromWire] and
 *    [FulfilmentState.fromWire] map anything they do not recognise to
 *    `Unknown`, which the UI treats as "not settled" and "no progress". A
 *    server that learns a new state must not turn this app into one that
 *    reports a payment as finished because it could not read the answer.
 */

/* ------------------------------------------------------------------- media */

internal fun ImageDto.toModel(): UkImage = UkImage(cid = cid, alt = alt, width = width, height = height)

private fun cidImage(cid: String?, alt: String? = null): UkImage = UkImage(cid = cid, alt = alt)

/* --------------------------------------------------------------- catalogue */

/**
 * Stock, as one value.
 *
 * Order matters. `requiresQuote` wins over everything: a made-to-order kitchen
 * is not "out of stock", it is not sold this way at all, and offering a retry
 * or a notify on it would be answering the wrong question. Only then does
 * `inStock` decide, and only then is a *tracked* quantity read.
 */
private fun availability(
    inStock: Boolean,
    requiresQuote: Boolean,
    availableQuantity: Int?,
): Availability = when {
    requiresQuote -> Availability.QuoteOnly
    !inStock -> Availability.OutOfStock
    // Null stays null: "available, with no ceiling we were told about".
    else -> Availability.InStock(remaining = availableQuantity?.takeIf { it > 0 })
}

fun CategoryDto.toModel(): Category = Category(
    id = id,
    parentId = parentId,
    name = name,
    slug = slug,
    description = description,
    image = cidImage(imageCid, name),
    productCount = productCount,
)

fun ProductSummaryDto.toModel(): Product = Product(
    id = id,
    sku = sku,
    name = name,
    slug = slug,
    categoryName = categoryName,
    categorySlug = categorySlug,
    priceKobo = priceKobo,
    compareAtKobo = compareAtKobo,
    availability = availability(inStock, requiresQuote, availableQuantity),
    // The alt text falls back to the product name rather than to "image": a
    // screen reader reading "image" has been told nothing.
    image = image.toModel().let { if (it.alt.isNullOrBlank()) it.copy(alt = name) else it },
    ratingAverage = ratingAvg,
    ratingCount = ratingCount,
    variantCount = variantCount,
    quickAddVariantId = quickAddVariantId,
    isNewArrival = isNewArrival,
    isBestseller = isBestseller,
)

fun ProductVariantDto.toModel(): ProductVariant = ProductVariant(
    id = id,
    sku = sku,
    name = name,
    image = image.toModel().let { if (it.alt.isNullOrBlank()) it.copy(alt = name) else it },
    priceKobo = priceKobo,
    compareAtKobo = compareAtKobo,
    availability = availability(inStock, requiresQuote = false, availableQuantity = availableQuantity),
)

fun ReviewDto.toModel(): Review = Review(
    id = id,
    rating = rating,
    title = title,
    body = body,
    verifiedPurchase = verifiedPurchase,
    authorName = authorName,
    createdAtIso = createdAt,
)

/**
 * The product page's own summary, built from the detail payload.
 *
 * `serialiseProductDetail` spreads `serialiseProductSummary`, so every field a
 * card needs is already here and re-reading them is cheaper than a second
 * request. The one field that is *not* shared is `lowStock`, which the PDP
 * renders as its own quiet line.
 */
private fun ProductDetailDto.toSummary(): Product = Product(
    id = id,
    sku = sku,
    name = name,
    slug = slug,
    categoryName = categoryName,
    categorySlug = categorySlug,
    priceKobo = priceKobo,
    compareAtKobo = compareAtKobo,
    availability = availability(inStock, requiresQuote, availableQuantity),
    image = image.toModel().let { if (it.alt.isNullOrBlank()) it.copy(alt = name) else it },
    ratingAverage = ratingAvg,
    ratingCount = ratingCount,
    variantCount = variantCount,
    quickAddVariantId = quickAddVariantId,
    isNewArrival = isNewArrival,
    isBestseller = isBestseller,
)

fun ProductDetailResponse.toModel(): ProductDetail {
    val summary = product.toSummary()
    // The gallery always has at least the primary image, so a PDP with one
    // uploaded photo still gets a gallery rather than an empty strip.
    val gallery = product.images
        .map { it.toModel() }
        .filter { it.isPresent }
        .ifEmpty { listOfNotNull(summary.image.takeIf { it.isPresent }) }

    return ProductDetail(
        product = summary,
        description = product.description,
        specifications = product.specifications,
        shippingInfo = product.shippingInfo,
        returnInfo = product.returnInfo,
        images = gallery.map { if (it.alt.isNullOrBlank()) it.copy(alt = product.name) else it },
        variants = product.variants.map { it.toModel() },
        lowStock = product.lowStock,
        reviews = reviews.map { it.toModel() },
        related = related.map { it.toModel() },
        deliveryStates = deliveryStates,
    )
}

fun HomeResponse.toModel(): HomeFeed = HomeFeed(
    departments = departments.map { it.toModel() },
    rails = rails
        .map { rail ->
            ProductRail(
                key = rail.key,
                title = rail.title,
                subtitle = rail.subtitle,
                categorySlug = rail.categorySlug,
                products = rail.products.map { it.toModel() },
            )
        }
        // A titled void is worse than a shorter home screen. The server already
        // omits empty rails; this is the belt to that braces.
        .filter { it.products.isNotEmpty() },
    freeDeliveryThresholdKobo = freeDeliveryThresholdKobo,
)

fun FacetsDto.toModel(): CatalogueFacets = CatalogueFacets(
    minPriceKobo = minPriceKobo,
    maxPriceKobo = maxPriceKobo,
    categories = categories.map { FacetCategory(it.id, it.name, it.slug, it.count) },
    tags = tags.map { FacetTag(it.tag, it.count) },
    ratedProducts = ratedProducts,
)

fun ProductPageResponse.toModel(): ProductPage = ProductPage(
    items = items.map { it.toModel() },
    total = total,
    page = page,
    // At least one page, so `page < pageCount` cannot read as "more" on an
    // empty result.
    pageCount = maxOf(pageCount, 1),
    facets = facets.toModel(),
)

/* -------------------------------------------------------------------- cart */

fun CartResponse.toModel(): Cart = Cart(
    cartId = cart.cartId,
    lines = cart.lines.map { it.toModel() },
    itemCount = cart.itemCount,
    subtotalKobo = cart.subtotalKobo,
    unavailable = cart.unavailable.map {
        com.uniquekitchen.app.core.model.UnavailableLine(
            itemId = it.itemId,
            productName = it.productName,
            reason = it.reason,
        )
    },
    hasQuoteOnlyItems = cart.hasQuoteOnlyItems,
    freeDeliveryThresholdKobo = freeDeliveryThresholdKobo,
)

internal fun CartLineDto.toModel(): CartLine = CartLine(
    itemId = itemId,
    productId = productId,
    variantId = variantId,
    productSlug = productSlug,
    productName = productName,
    variantName = variantName,
    sku = sku,
    image = cidImage(imageCid, productName),
    unitPriceKobo = unitPriceKobo,
    compareAtKobo = compareAtKobo,
    quantity = quantity,
    lineTotalKobo = lineTotalKobo,
    available = available,
    notice = notice,
    maxQuantity = maxQuantity,
    requiresQuote = requiresQuote,
)

/* ---------------------------------------------------------------- checkout */

fun CheckoutSummaryDto.toModel(): CheckoutSummary = CheckoutSummary(
    itemCount = itemCount,
    subtotalKobo = subtotalKobo,
    discountKobo = discountKobo,
    promotionDiscountKobo = promotionDiscountKobo,
    deliveryKobo = deliveryKobo,
    taxKobo = taxKobo,
    taxLabel = taxLabel,
    taxIncludedKobo = taxIncludedKobo,
    totalKobo = totalKobo,
    deliveryConfigured = deliveryConfigured,
    deliveryZoneName = deliveryZoneName,
    deliveryFreeReason = deliveryFreeReason,
    minDays = minDays,
    maxDays = maxDays,
    deliveryWindow = deliveryWindow,
    appliedPromotionCode = appliedPromotionCode,
    promotionMessage = promotionMessage,
)

fun CheckoutQuoteResponse.toModel(): CheckoutQuote = CheckoutQuote(
    cart = Cart(
        cartId = cart.cartId,
        lines = cart.lines.map { it.toModel() },
        itemCount = cart.itemCount,
        subtotalKobo = cart.subtotalKobo,
        unavailable = cart.unavailable.map {
            com.uniquekitchen.app.core.model.UnavailableLine(it.itemId, it.productName, it.reason)
        },
        hasQuoteOnlyItems = cart.hasQuoteOnlyItems,
        // The quote carries no threshold; the cart screen is where that line
        // belongs and it has its own response.
        freeDeliveryThresholdKobo = null,
    ),
    summary = summary.toModel(),
    blocked = CheckoutBlock.fromWire(blocked),
)

fun AddressDto.toModel(): Address = Address(
    fullName = fullName,
    phone = phone,
    street = street,
    area = area,
    city = city,
    state = state,
    postalCode = postalCode,
    country = country,
)

fun Address.toDto(): AddressDto = AddressDto(
    fullName = fullName.trim(),
    phone = phone.trim(),
    street = street.trim(),
    // Blank is sent as absent, not as "". The schema accepts both, and absent
    // is what "the customer left it empty" actually means.
    area = area?.trim()?.takeIf { it.isNotEmpty() },
    city = city.trim(),
    state = state,
    postalCode = postalCode?.trim()?.takeIf { it.isNotEmpty() },
    country = country,
)

fun SavedAddressDto.toModel(): SavedAddress = SavedAddress(
    id = id,
    address = Address(
        fullName = fullName,
        phone = phone,
        street = street,
        area = area,
        city = city,
        state = state,
        postalCode = postalCode,
        country = country,
    ),
    isDefault = isDefault,
)

/* ------------------------------------------------------------------ orders */

private fun StateDto.toPaymentState(): LabelledState<PaymentState> =
    LabelledState(PaymentState.fromWire(value), label, detail)

private fun StateDto.toFulfilmentState(): LabelledState<FulfilmentState> =
    LabelledState(FulfilmentState.fromWire(value), label, detail)

fun OrderSummaryDto.toModel(): OrderSummary = OrderSummary(
    orderNumber = orderNumber,
    payment = payment.toPaymentState(),
    fulfilment = fulfilment.toFulfilmentState(),
    totalKobo = totalKobo,
    currency = currency,
    placedAtIso = placedAt,
    estimatedFromIso = estimatedFrom,
    estimatedToIso = estimatedTo,
    trackingNumber = trackingNumber,
    itemCount = itemCount,
    image = cidImage(firstImageCid, "Order $orderNumber"),
)

internal fun OrderItemDto.toModel(): OrderItem = OrderItem(
    id = id,
    productId = productId,
    productSlug = productSlug,
    productName = productName,
    variantName = variantName,
    sku = sku,
    image = cidImage(imageCid, productName),
    unitPriceKobo = unitPriceKobo,
    quantity = quantity,
    lineTotalKobo = lineTotalKobo,
)

fun OrderDto.toModel(): Order = Order(
    orderNumber = orderNumber,
    payment = payment.toPaymentState(),
    fulfilment = fulfilment.toFulfilmentState(),
    currency = currency,
    subtotalKobo = subtotalKobo,
    discountKobo = discountKobo,
    deliveryKobo = deliveryKobo,
    taxKobo = taxKobo,
    totalKobo = totalKobo,
    refundedKobo = refundedKobo,
    refundedAtIso = refundedAt,
    promotionCode = promotionCode,
    contactName = contactName,
    contactEmail = contactEmail,
    contactPhone = contactPhone,
    deliveryAddress = deliveryAddress.toModel(),
    deliveryZoneName = deliveryZoneName,
    estimatedFromIso = estimatedFrom,
    estimatedToIso = estimatedTo,
    trackingNumber = trackingNumber,
    notes = notes,
    placedAtIso = placedAt,
    paidAtIso = paidAt,
    cancelledAtIso = cancelledAt,
    paymentExpiresAtIso = paymentExpiresAt,
    verificationToken = verificationToken,
    items = items.map { it.toModel() },
)

fun TrackingDto.toModel(): Tracking = Tracking(
    steps = steps.mapNotNull { step ->
        // A step with no label is not renderable and is dropped rather than
        // shown as a blank rung.
        val label = step.label?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        TrackingStep(
            state = FulfilmentState.fromWire(step.state),
            label = label,
            done = step.done,
            current = step.current,
        )
    },
    offLadder = offLadder,
)

fun PaymentDto.toModel(): Payment = Payment(
    attempt = attempt,
    provider = provider,
    state = state.toPaymentState(),
    amountKobo = amountKobo,
    currency = currency,
    bankTransfer = bankTransfer ?: emptyMap(),
    providerStatusDetail = providerStatusDetail,
    expiresAtIso = expiresAt,
)

fun OrderDetailResponse.toModel(): OrderDetail = OrderDetail(
    order = order.toModel(),
    tracking = tracking.toModel(),
    payment = payment?.toModel(),
    paymentConfigured = paymentConfigured,
)

fun PaymentStatusResponse.toModel(): PaymentStatus = PaymentStatus(
    payment = payment?.toModel(),
    state = PaymentState.fromWire(paymentState),
    // Taken from the server's own field and never recomputed from `state`:
    // `settled` is the server having checked the provider, and an app that
    // derived it would be an app that could decide an order was paid.
    settled = settled,
    methods = methods.map { PaymentMethod(it.id, it.name, it.detail) },
)

fun PlaceOrderResponse.toModel(): PlacedOrder = PlacedOrder(orderNumber, totalKobo)

fun StartPaymentResponse.toModel(): PaymentHandoff = PaymentHandoff(
    redirectUrl = redirectUrl,
    payment = payment.toModel(),
    reused = reused,
)

/* ----------------------------------------------------------------- session */

fun UserDto.toModel(): User = User(
    id = id,
    email = email,
    fullName = fullName,
    phone = phone,
    emailVerified = emailVerified,
)

fun MeResponse.toModel(): MeSnapshot = MeSnapshot(user = user?.toModel(), cartItemCount = cartItemCount)

fun WishlistItemDto.toModel(): WishlistItem = WishlistItem(
    productId = productId,
    name = name,
    slug = slug,
    priceKobo = priceKobo,
    available = available,
    image = cidImage(imageCid, name),
)

/* ---------------------------------------------------------------- delivery */

fun DeliveryZoneDto.toModel(): DeliveryZone = DeliveryZone(
    id = id,
    name = name,
    states = states,
    feeKobo = feeKobo,
    freeAboveKobo = freeAboveKobo,
    minDays = minDays,
    maxDays = maxDays,
)

fun DeliveryZonesResponse.toModel(): DeliveryZones =
    DeliveryZones(configured = configured, zones = zones.map { it.toModel() })

fun ProductDeliveryResponse.toModel(): DeliveryQuote = DeliveryQuote(
    state = state,
    configured = configured,
    feeKobo = feeKobo,
    minDays = minDays,
    maxDays = maxDays,
    window = window,
    zoneName = zoneName,
)

/* ------------------------------------------------------------------ config */

fun ConfigResponse.toModel(): AppConfig = AppConfig(
    apiVersion = apiVersion,
    media = MediaConfig(
        baseUrl = media.baseUrl?.takeIf { it.isNotBlank() },
        widthParam = media.widthParam,
        qualityParam = media.qualityParam,
        quality = media.quality,
        // An empty ladder from the server would mean every image is requested
        // at its source size, so the compiled-in ladder stands in.
        widths = media.widths.ifEmpty { AppConfig.FALLBACK.media.widths },
        cardWidths = media.cardWidths.ifEmpty { AppConfig.FALLBACK.media.cardWidths },
    ),
    commerce = CommerceConfig(
        currency = commerce.currency,
        states = commerce.states,
        maxQuantityPerLine = commerce.maxQuantityPerLine,
        unpaidOrderTtlHours = commerce.unpaidOrderTtlHours,
        bankTransferTtlHours = commerce.bankTransferTtlHours,
    ),
    payments = PaymentsConfig(configured = payments.configured, provider = payments.provider),
    capabilities = Capabilities(
        catalogue = capabilities.catalogue,
        stockNotifications = capabilities.stockNotifications,
        wishlist = capabilities.wishlist,
        reviews = capabilities.reviews,
    ),
)

/* ------------------------------------------------------------------ wallet */

fun WalletResponse.toModel(): WalletOverview = WalletOverview(
    wallet = wallet.toModel(),
    transactions = transactions.map { it.toModel() },
    bankAccounts = bankAccounts.map { it.toModel() },
    withdrawals = withdrawals.map { it.toModel() },
)

fun WalletDto.toModel(): Wallet = Wallet(
    balanceKobo = balanceKobo,
    currency = currency,
    configured = configured,
    accountNumber = accountNumber,
    accountName = accountName,
    bankName = bankName,
    dvaStatus = dvaStatus,
)

fun WalletTransactionDto.toModel(): WalletTransaction = WalletTransaction(
    id = id,
    kind = kind,
    amountKobo = amountKobo,
    balanceAfterKobo = balanceAfterKobo,
    referenceId = referenceId,
    note = note,
    createdAt = createdAt,
)

fun WalletBankAccountDto.toModel(): WalletBankAccount = WalletBankAccount(
    id = id,
    bankCode = bankCode,
    bankName = bankName,
    accountNumber = accountNumber,
    accountName = accountName,
    isDefault = isDefault,
)

fun WalletWithdrawalDto.toModel(): WalletWithdrawal = WalletWithdrawal(
    id = id,
    amountKobo = amountKobo,
    status = status,
    reference = reference,
    createdAt = createdAt,
)
