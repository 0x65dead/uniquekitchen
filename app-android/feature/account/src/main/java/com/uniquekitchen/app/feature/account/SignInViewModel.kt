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

data class SignInUiState(
    val mode: AuthMode = AuthMode.SignIn,
    val email: String = "",
    val password: String = "",
    val fullName: String = "",
    val phone: String = "",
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
                    // The same answer either way, which is the server's
                    // behaviour: a different response for a known address
                    // would be an account-existence oracle.
                    registered = (result as? UkResult.Success)?.value?.ifBlank { null }
                        ?: "If that address has an account, we have sent a reset link.",
                )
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
