package com.uniquekitchen.app.core.network

import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.network.dto.ApiErrorEnvelope
import kotlinx.serialization.json.Json
import retrofit2.Response
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

/**
 * One HTTP call, turned into a [UkResult].
 *
 * The whole point is the error mapping. Four categories of outcome arrive at
 * this function and the UI has to treat them differently:
 *
 *  - **A refusal with a message.** 409 and 429 carry wording the server wrote
 *    for the customer ("You already have all 2 available in your cart"), and the
 *    app shows it verbatim. It is not an error in the engineering sense — it is
 *    the normal answer to an optimistic request — which is why nothing here
 *    throws.
 *  - **An auth failure.** 401 prompts a sign-in. Nothing else may.
 *  - **A transport failure.** No DNS means offline; a socket timeout means
 *    retry is worth offering. Distinguished because "You are offline" and "that
 *    took too long" ask different things of the customer.
 *  - **Everything else.** 5xx and unparseable bodies get the app's own wording,
 *    because the cause is not the customer's business.
 *
 * A 204 or an empty 200 is a success with no body, which the `unit` overload
 * handles; the typed path treats a missing body as unexpected rather than
 * quietly fabricating a default.
 *
 * Public because the repositories in `:core:data` are the only callers and they
 * live in another module. Nothing outside a repository should call it: a
 * feature that reached past `:core:data` to talk to Retrofit directly would
 * bypass the cache policy and the session handling with it.
 */
object ApiCall {

    private val lenient = Json { ignoreUnknownKeys = true }

    suspend fun <T> execute(block: suspend () -> Response<T>): UkResult<T> = try {
        val response = block()
        if (response.isSuccessful) {
            val body = response.body()
            if (body == null) {
                UkResult.Failure(UkError.Unexpected(status = response.code()))
            } else {
                UkResult.Success(body)
            }
        } else {
            UkResult.Failure(response.toError())
        }
    } catch (timeout: SocketTimeoutException) {
        UkResult.Failure(UkError.Timeout(timeout))
    } catch (noHost: UnknownHostException) {
        // No DNS: the usual shape of "no connection" on Android, including the
        // captive-portal case where a socket would otherwise hang.
        UkResult.Failure(UkError.Offline)
    } catch (io: IOException) {
        UkResult.Failure(UkError.Offline)
    } catch (serialisation: kotlinx.serialization.SerializationException) {
        // A body we cannot parse is our bug or a version skew. Either way the
        // customer gets generic wording and we do not pretend to have data.
        UkResult.Failure(UkError.Unexpected(serialisation))
    }

    /**
     * Read `{"error":{code,message,fields}}` if it is there.
     *
     * The body is read once — `errorBody()` is a one-shot stream — and a body
     * that is not our envelope (an upstream proxy's HTML, say) falls through to
     * generic wording rather than being shown to a customer.
     */
    private fun Response<*>.toError(): UkError {
        val envelope = runCatching {
            errorBody()?.string()?.takeIf { it.isNotBlank() }?.let {
                lenient.decodeFromString<ApiErrorEnvelope>(it).error
            }
        }.getOrNull()

        /*
         * Blank counts as absent.
         *
         * `ApiErrorBody.message` defaults to `""` so that a malformed envelope
         * still parses — which means `envelope?.message` is empty rather than
         * null when the server sent `{"error":{"code":"CONFLICT"}}` with no
         * wording. Reading it with `?:` alone put an empty string on screen:
         * an error state with a heading and no sentence under it. Every
         * fallback below therefore goes through this.
         */
        val message: String? = envelope?.message?.takeIf { it.isNotBlank() }

        return when (code()) {
            401 -> UkError.Unauthenticated
            404 -> UkError.NotFound
            409 -> UkError.Refused(
                message = message ?: "That is no longer available.",
                code = envelope?.code,
                fields = envelope?.fields ?: emptyMap(),
            )
            400, 422 -> UkError.Refused(
                message = message ?: "Check the highlighted fields and try again.",
                code = envelope?.code,
                fields = envelope?.fields ?: emptyMap(),
            )
            429 -> UkError.RateLimited(
                message ?: "Too many tries. Wait a moment and try again.",
            )
            // 503 is an honest configuration or provider state, and the server
            // words it for the customer ("the payment provider did not return a
            // usable payment page").
            503 -> UkError.Refused(
                message = message ?: "That service is unavailable right now.",
                code = envelope?.code,
            )
            else -> UkError.Unexpected(status = code())
        }
    }
}
