package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.common.map
import com.uniquekitchen.app.core.network.ApiCall
import com.uniquekitchen.app.core.network.UkApi
import com.uniquekitchen.app.core.network.dto.KitchenEnquiryRequest
import javax.inject.Inject
import javax.inject.Singleton

/** A submitted enquiry, and whether the server had already seen it. */
data class KitchenEnquiryReceipt(val reference: String, val reused: Boolean)

/**
 * The fitted-kitchen enquiry.
 *
 * Open to guests, which is the service's own decision — a kitchen is specified
 * before anybody has an account. One consequence the app has to be honest
 * about: `POST /api/media/signed-url` requires a session, so a guest can
 * obtain no media id and the photo step cannot upload anything. The step says
 * photos need an account and offers to continue without them, rather than
 * showing a picker whose result is discarded (BACKEND_GAP.md §4).
 */
@Singleton
class KitchenRepository @Inject constructor(private val api: UkApi) {

    suspend fun submit(request: KitchenEnquiryRequest): UkResult<KitchenEnquiryReceipt> =
        ApiCall.execute { api.submitKitchenEnquiry(request) }
            .map { KitchenEnquiryReceipt(reference = it.reference, reused = it.reused) }
}
