package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.map
import com.uniquekitchen.app.core.model.Address
import com.uniquekitchen.app.core.model.CheckoutQuote
import com.uniquekitchen.app.core.model.DeliveryZones
import com.uniquekitchen.app.core.model.PlacedOrder
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.CheckoutQuoteRequest
import com.uniquekitchen.app.core.network.dto.PlaceOrderRequest
import com.uniquekitchen.app.core.network.dto.toDto
import com.uniquekitchen.app.core.network.dto.toModel
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Pricing the checkout, and placing the order.
 *
 * Two things this class is careful about.
 *
 * **It sends no money.** [placeOrder] takes contact details, an address, a
 * promo code and an idempotency key. There is no parameter for a total, a
 * delivery fee or a discount, and the server's `checkoutSchema` has no field
 * for one either. `createOrder` re-derives every figure inside the transaction
 * that reserves stock.
 *
 * **The idempotency key is minted once per attempt and reused across retries.**
 * A double-tapped "Place order", or a retry after a timeout whose response was
 * lost, must not mint two order numbers. [newIdempotencyKey] is called when the
 * customer reaches the review step — not when they press the button — and the
 * same key is sent again on every retry of that same order.
 */
@Singleton
class CheckoutRepository @Inject constructor(private val api: UkApi) {

    suspend fun deliveryZones(): UkResult<DeliveryZones> =
        ApiCall.execute { api.deliveryZones() }.map { it.toModel() }

    /**
     * Re-price for a chosen state and promo code.
     *
     * Far more permissive than placing the order, deliberately: choosing a
     * state should update the total immediately, and refusing because the
     * street line is still half-typed would be a worse form. Nothing is
     * written.
     */
    suspend fun quote(
        state: String?,
        promoCode: String?,
        deliveryZoneId: String? = null,
    ): UkResult<CheckoutQuote> = ApiCall.execute {
        api.checkoutQuote(
            CheckoutQuoteRequest(
                state = state?.takeIf { it.isNotBlank() },
                deliveryZoneId = deliveryZoneId,
                // Uppercased because `promoCodeSchema` does, so the echoed
                // `appliedPromotionCode` matches what the field shows.
                promoCode = promoCode?.trim()?.uppercase()?.takeIf { it.isNotBlank() },
            ),
        )
    }.map { it.toModel() }

    /**
     * Place the order. Returns a real `UK-DDMMYYYY-N` number, before payment.
     *
     * The order exists before any payment is attempted, so a declined card or
     * an abandoned provider page still leaves something the customer can
     * return to and retry.
     */
    suspend fun placeOrder(
        contactName: String,
        contactEmail: String,
        contactPhone: String,
        address: Address,
        saveAddress: Boolean,
        promoCode: String?,
        notes: String?,
        idempotencyKey: String,
    ): UkResult<PlacedOrder> = ApiCall.execute {
        api.placeOrder(
            PlaceOrderRequest(
                contactName = contactName.trim(),
                contactEmail = contactEmail.trim(),
                contactPhone = contactPhone.trim(),
                deliveryAddress = address.toDto(),
                saveAddress = saveAddress,
                promoCode = promoCode?.trim()?.uppercase()?.takeIf { it.isNotBlank() },
                notes = notes?.trim()?.takeIf { it.isNotBlank() },
                idempotencyKey = idempotencyKey,
            ),
        )
    }.map { it.toModel() }

    companion object {
        /**
         * A key for one checkout attempt.
         *
         * A UUID rather than a hash of the cart: two genuinely separate orders
         * for the same basket must be allowed, and a content hash would
         * silently collapse them into one.
         */
        fun newIdempotencyKey(): String = UUID.randomUUID().toString()
    }
}
