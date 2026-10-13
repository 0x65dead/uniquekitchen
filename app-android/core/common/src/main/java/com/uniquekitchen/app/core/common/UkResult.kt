package com.uniquekitchen.app.core.common

/**
 * What went wrong, in the terms the UI has to answer in.
 *
 * Deliberately not an exception hierarchy. Every one of these is a state a
 * screen renders — a retry button, a sign-in prompt, a line of the server's own
 * wording — and modelling them as values means a `when` over this type is
 * exhaustive and a new case cannot be silently ignored.
 *
 * The distinction that matters most is [Refused] versus the rest. A refusal is
 * the server saying no to a well-formed request — out of stock, only two left,
 * cart changed — and its `message` was written for the customer. The app shows
 * it verbatim. Everything else is a fault, and the app supplies its own wording
 * because the cause is not the customer's business.
 */
sealed interface UkError {

    /** No usable connection. Cached browse still works; nothing else does. */
    data object Offline : UkError

    /** Connected, but the request did not finish. Retrying is reasonable. */
    data class Timeout(val cause: Throwable? = null) : UkError

    /**
     * The server refused, and said why in words a customer should read.
     *
     * `fields` is populated for form submissions, keyed by the schema path the
     * value was sent under (`deliveryAddress.state`), so an input can find its
     * own error without a translation table.
     */
    data class Refused(
        val message: String,
        val code: String? = null,
        val fields: Map<String, String> = emptyMap(),
    ) : UkError

    /** The session has expired or was never there. The UI prompts a sign-in. */
    data object Unauthenticated : UkError

    /** Nothing at that address — a product unpublished while it was on screen. */
    data object NotFound : UkError

    /** Too many attempts. `message` carries the server's wait-and-retry wording. */
    data class RateLimited(val message: String) : UkError

    /** A 5xx, a malformed body, or anything else we cannot explain. */
    data class Unexpected(val cause: Throwable? = null, val status: Int? = null) : UkError
}

/**
 * The result of something that talks to the network.
 *
 * `kotlin.Result` would do for the happy path, but it carries a `Throwable`,
 * and "only 2 available" is not an exceptional condition — it is the normal,
 * expected answer to an optimistic add-to-cart, and the thing the UI most needs
 * to render well.
 */
sealed interface UkResult<out T> {
    data class Success<T>(val value: T) : UkResult<T>
    data class Failure(val error: UkError) : UkResult<Nothing>
}

inline fun <T, R> UkResult<T>.map(transform: (T) -> R): UkResult<R> = when (this) {
    is UkResult.Success -> UkResult.Success(transform(value))
    is UkResult.Failure -> this
}

inline fun <T> UkResult<T>.onSuccess(action: (T) -> Unit): UkResult<T> {
    if (this is UkResult.Success) action(value)
    return this
}

inline fun <T> UkResult<T>.onFailure(action: (UkError) -> Unit): UkResult<T> {
    if (this is UkResult.Failure) action(error)
    return this
}

fun <T> UkResult<T>.valueOrNull(): T? = (this as? UkResult.Success)?.value

fun UkResult<*>.errorOrNull(): UkError? = (this as? UkResult.Failure)?.error
