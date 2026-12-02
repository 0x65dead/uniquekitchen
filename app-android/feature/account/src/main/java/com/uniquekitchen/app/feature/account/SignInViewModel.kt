package com.uniquekitchen.app.feature.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.AccountRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** Which form the screen is showing. */
enum class AuthMode { SignIn, SignUp }

/** The Glovo-style step the sign-in flow is on. */
enum class AuthStep { Welcome, Email, Password, Forgot, CheckEmail, Code }

/** How a login code travels. [wire] is the server's enum value. */
enum class PhoneChannel(val wire: String, val label: String) {
    Sms("sms", "SMS"),
    WhatsApp("whatsapp", "WhatsApp"),
}

private val EMAIL_PATTERN = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")

/**
 * Nigerian mobile numbers, the same shape the server's `phoneSchema`
 * accepts: 0803…, 803…, 234… or +234…, after spaces and punctuation are
 * stripped. Mirrored here so an obviously wrong number fails on the Welcome
 * screen instead of spending a server round trip — the server still
 * validates and normalises, and its answer is the one that counts.
 */
private val NG_PHONE_PATTERN = Regex("^(\\+?234|0)?[7-9][01]\\d{8}$")

private fun String.phoneDigits(): String = replace(Regex("[\\s()\\-]"), "")

internal fun isValidNgPhone(raw: String): Boolean = NG_PHONE_PATTERN.matches(raw.phoneDigits())

/** The number as the code step names it: `+234` followed by the ten national digits. */
internal fun normalisedNgPhone(raw: String): String {
    val national = raw.phoneDigits()
        .removePrefix("+234")
        .removePrefix("234")
        .removePrefix("0")
    return "+234$national"
}

data class SignInUiState(
    val step: AuthStep = AuthStep.Welcome,
    val mode: AuthMode = AuthMode.SignIn,
    val email: String = "",
    val password: String = "",
    val fullName: String = "",
    val phone: String = "",
    /** The number being signed in with a code, as typed on Welcome. */
    val loginPhone: String = "",
    /** The channel the outstanding login code was sent by. */
    val phoneChannel: PhoneChannel = PhoneChannel.Sms,
    /** The login code being typed on the code step. Digits only, at most six. */
    val code: String = "",
    /** A code request is in flight; separate from [busy] so the code step's resend can spin without touching the password form's state. */
    val phoneBusy: Boolean = false,
    val busy: Boolean = false,
    val googleBusy: Boolean = false,
    /** The server's own sentence, shown verbatim. */
    val error: String? = null,
    val fieldErrors: Map<String, String> = emptyMap(),
    /**
     * Set after a successful registration.
     *
     * `registerCustomer` deliberately creates no session, so that a duplicate
     * email is indistinguishable from a new one. The screen therefore shows
     * this message and the sign-in form rather than dropping a new customer
     * into the shop — which is the correct trade, not a gap.
     */
    val registered: String? = null,
) {
    val canSubmit: Boolean
        get() = !busy && when (mode) {
            AuthMode.SignIn -> email.isNotBlank() && password.isNotBlank()
            AuthMode.SignUp ->
                email.isNotBlank() && password.isNotBlank() && fullName.isNotBlank()
        }

    /** True once the email step's Continue pill should turn green. */
    val isEmailValid: Boolean get() = EMAIL_PATTERN.matches(email.trim())

    val canContinueFromEmail: Boolean get() = !busy && isEmailValid

    /** True once the Welcome number looks like a Nigerian mobile. */
    val isLoginPhoneValid: Boolean get() = isValidNgPhone(loginPhone)

    /** The login number in the international form the code step names. */
    val normalisedLoginPhone: String get() = normalisedNgPhone(loginPhone)

    /** True once the Verify pill should turn green: six digits, nothing in flight. */
    val canVerifyCode: Boolean get() = !busy && code.length == 6
}

@HiltViewModel
class SignInViewModel @Inject constructor(
    private val account: AccountRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow(SignInUiState())
    val state: StateFlow<SignInUiState> = uiState.asStateFlow()

    private val signedIn = MutableStateFlow(false)
    val signedInEvent: StateFlow<Boolean> = signedIn.asStateFlow()

    fun setMode(mode: AuthMode) {
        uiState.update {
            it.copy(mode = mode, error = null, fieldErrors = emptyMap(), registered = null)
        }
    }

    fun goToStep(step: AuthStep) {
        uiState.update { it.copy(step = step, error = null, fieldErrors = emptyMap()) }
    }

    /** Email step → password step. New addresses take the create-account variant there. */
    fun continueFromEmail() {
        if (!uiState.value.canContinueFromEmail) return
        uiState.update { it.copy(step = AuthStep.Password, error = null, fieldErrors = emptyMap()) }
    }

    /**
     * Step back inside the flow. Returns false at [AuthStep.Welcome], where
     * back belongs to the caller (leave sign-in / keep browsing as a guest).
     */
    fun navigateBack(): Boolean {
        val previous = when (uiState.value.step) {
            AuthStep.Welcome -> return false
            AuthStep.Email -> AuthStep.Welcome
            AuthStep.Password -> AuthStep.Email
            AuthStep.Forgot -> AuthStep.Password
            AuthStep.CheckEmail -> AuthStep.Password
            AuthStep.Code -> AuthStep.Welcome
        }
        uiState.update { it.copy(step = previous, error = null, fieldErrors = emptyMap()) }
        return true
    }

    fun update(transform: (SignInUiState) -> SignInUiState) {
        uiState.update { transform(it).copy(error = null) }
    }

    fun submit() {
        val current = uiState.value
        if (!current.canSubmit) return

        viewModelScope.launch {
            uiState.update { it.copy(busy = true, error = null, fieldErrors = emptyMap()) }

            when (current.mode) {
                AuthMode.SignIn -> {
                    when (val result = account.signIn(current.email, current.password)) {
                        is UkResult.Success -> {
                            uiState.update { it.copy(busy = false, password = "") }
                            signedIn.value = true
                        }

                        is UkResult.Failure -> uiState.update {
                            it.copy(
                                busy = false,
                                // Cleared on failure: a wrong password left in
                                // the field invites a second identical attempt
                                // straight into the rate limiter.
                                password = "",
                                error = result.error.authWording(),
                                fieldErrors = (result.error as? UkError.Refused)?.fields
                                    ?: emptyMap(),
                            )
                        }
                    }
                }

                AuthMode.SignUp -> {
                    val result = account.signUp(
                        fullName = current.fullName,
                        email = current.email,
                        phone = current.phone.takeIf { it.isNotBlank() },
                        password = current.password,
                    )
                    when (result) {
                        is UkResult.Success -> uiState.update {
                            it.copy(
                                busy = false,
                                mode = AuthMode.SignIn,
                                step = AuthStep.Password,
                                password = "",
                                registered = result.value.ifBlank {
                                    "Check your email to confirm your account, then sign in."
                                },
                            )
                        }

                        is UkResult.Failure -> uiState.update {
                            it.copy(
                                busy = false,
                                error = result.error.authWording(),
                                fieldErrors = (result.error as? UkError.Refused)?.fields
                                    ?: emptyMap(),
                            )
                        }
                    }
                }
            }
        }
    }

    /** Called only after Credential Manager has returned a Google ID token. */
    fun signInWithGoogle(idToken: String) {
        if (uiState.value.busy || uiState.value.mode != AuthMode.SignIn || idToken.isBlank()) return

        viewModelScope.launch {
            uiState.update {
                it.copy(busy = true, googleBusy = true, error = null, fieldErrors = emptyMap())
            }
            when (val result = account.signInWithGoogle(idToken)) {
                is UkResult.Success -> {
                    uiState.update { it.copy(busy = false, googleBusy = false, password = "") }
                    signedIn.value = true
                }
                is UkResult.Failure -> uiState.update {
                    it.copy(
                        busy = false,
                        googleBusy = false,
                        error = result.error.authWording(),
                    )
                }
            }
        }
    }

    fun requestPasswordReset() {
        val email = uiState.value.email
        if (email.isBlank()) {
            uiState.update { it.copy(error = "Enter your email address first.") }
            return
        }
        viewModelScope.launch {
            uiState.update { it.copy(busy = true) }
            val result = account.requestPasswordReset(email)
            uiState.update {
                it.copy(
                    busy = false,
                    step = AuthStep.CheckEmail,
                    // The same answer either way, which is the server's
                    // behaviour: a different response for a known address
                    // would be an account-existence oracle.
                    registered = (result as? UkResult.Success)?.value?.ifBlank { null }
                        ?: "If that address has an account, we have sent a reset link.",
                )
            }
        }
    }

    /** Typing in the Welcome phone field clears that field's error as it changes. */
    fun updateLoginPhone(value: String) {
        uiState.update {
            it.copy(
                loginPhone = value,
                error = null,
                fieldErrors = it.fieldErrors - "phone",
            )
        }
    }

    /** Typing on the code step: digits only, six at most — anything else is not a code that was sent. */
    fun updateCode(value: String) {
        uiState.update {
            it.copy(code = value.filter(Char::isDigit).take(6), error = null)
        }
    }

    /**
     * Send a login code to the Welcome number by [channel], and move to the
     * code step. Also the code step's resend: same call, and success simply
     * stays on the step with a fresh code outstanding.
     *
     * An invalid number never reaches the server — the error is the server's
     * own sentence for it, shown against the field. A rate-limited request
     * shows the server's 429 wording verbatim, on whichever step asked.
     */
    fun requestPhoneCode(channel: PhoneChannel) {
        val current = uiState.value
        if (current.busy || current.phoneBusy) return
        if (!current.isLoginPhoneValid) {
            uiState.update {
                it.copy(
                    phoneChannel = channel,
                    error = null,
                    fieldErrors = it.fieldErrors + (
                        "phone" to "Enter a valid Nigerian phone number, for example 0803 123 4567"
                        ),
                )
            }
            return
        }
        viewModelScope.launch {
            uiState.update {
                it.copy(phoneBusy = true, phoneChannel = channel, error = null, fieldErrors = emptyMap())
            }
            when (val result = account.requestPhoneCode(current.loginPhone, channel.wire)) {
                is UkResult.Success -> uiState.update {
                    it.copy(phoneBusy = false, step = AuthStep.Code, code = "")
                }

                is UkResult.Failure -> uiState.update {
                    it.copy(
                        phoneBusy = false,
                        error = result.error.authWording(),
                        fieldErrors = (result.error as? UkError.Refused)?.fields ?: emptyMap(),
                    )
                }
            }
        }
    }

    /**
     * Trade the typed code for a session.
     *
     * Success is email sign-in's success: the repository has published the
     * user and re-read the guest cart the server merged, so all that remains
     * is the same signed-in event. Failure clears the code — a wrong code
     * left in the field invites a second identical guess straight into the
     * five-attempt limit — and shows [UkError.phoneCodeWording].
     */
    fun verifyPhoneCode() {
        val current = uiState.value
        if (!current.canVerifyCode) return
        viewModelScope.launch {
            uiState.update { it.copy(busy = true, error = null, fieldErrors = emptyMap()) }
            when (val result = account.verifyPhoneCode(current.loginPhone, current.code)) {
                is UkResult.Success -> {
                    uiState.update { it.copy(busy = false, code = "") }
                    signedIn.value = true
                }

                is UkResult.Failure -> uiState.update {
                    it.copy(
                        busy = false,
                        code = "",
                        error = result.error.phoneCodeWording(),
                        fieldErrors = (result.error as? UkError.Refused)?.fields
                            ?: emptyMap(),
                    )
                }
            }
        }
    }

    fun showGoogleError(message: String) {
        uiState.update { it.copy(error = message, googleBusy = false, busy = false) }
    }

    fun consumeSignedIn() {
        signedIn.value = false
    }
}

/**
 * Auth wording.
 *
 * A 401 from sign-in is **not** "your session expired" — it is "those details
 * did not match", and the server says so without revealing whether the address
 * exists. The generic [UkError.Unauthenticated] wording would be actively
 * confusing on this one screen, so it is overridden here.
 */
internal fun UkError.authWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Unauthenticated -> "Those details did not match. Check and try again."
    UkError.Offline -> "You are offline."
    is UkError.Timeout -> "That took too long. Try again."
    UkError.NotFound -> "Those details did not match. Check and try again."
    is UkError.Unexpected -> "We could not sign you in just now."
}

/**
 * Code-verify wording.
 *
 * The server answers a wrong, expired or exhausted code with one 401 and
 * one sentence — "That code is not valid. Request a new code and try
 * again." `ApiCall` deliberately discards 401 bodies (a 401's only job app-
 * wide is to prompt a sign-in), so that sentence is mirrored here word for
 * word, the same trade [authWording] makes for password sign-in. Refusals
 * and rate limits carry the server's message through and are shown as sent.
 */
internal fun UkError.phoneCodeWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Unauthenticated -> "That code is not valid. Request a new code and try again."
    UkError.NotFound -> "That code is not valid. Request a new code and try again."
    UkError.Offline -> "You are offline."
    is UkError.Timeout -> "That took too long. Try again."
    is UkError.Unexpected -> "We could not sign you in just now."
}
