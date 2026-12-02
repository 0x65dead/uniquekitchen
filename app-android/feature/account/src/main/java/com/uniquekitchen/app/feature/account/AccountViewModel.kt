package com.uniquekitchen.app.feature.account

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.AccountRepository
import com.uniquekitchen.app.core.data.ConfigRepository
import com.uniquekitchen.app.core.data.OrdersRepository
import com.uniquekitchen.app.core.model.OrderSummary
import com.uniquekitchen.app.core.model.SavedAddress
import com.uniquekitchen.app.core.model.Session
import com.uniquekitchen.app.core.model.WishlistItem
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AccountUiState(
    val session: Session = Session.Unknown,
    val addresses: List<SavedAddress> = emptyList(),
    val wishlist: List<WishlistItem> = emptyList(),
    val recentOrders: List<OrderSummary> = emptyList(),
    val orderCount: Int = 0,
    val addressCount: Int = 0,
    val loadingExtras: Boolean = false,
    val signingOut: Boolean = false,
    val deletingAccount: Boolean = false,
    val deleteError: String? = null,
) {
    val user get() = session.userOrNull
}

@HiltViewModel
class AccountViewModel @Inject constructor(
    private val account: AccountRepository,
    private val config: ConfigRepository,
    private val orders: OrdersRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow(AccountUiState())
    val state: StateFlow<AccountUiState> = uiState.asStateFlow()

    private val messages = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = messages.asStateFlow()

    /** One-shot: the account is gone, so the screen should leave for Home as a guest. */
    private val deletedEvent = MutableStateFlow(false)
    val deleted: StateFlow<Boolean> = deletedEvent.asStateFlow()

    /** Hidden entirely when the server says the feature is not there. */
    val wishlistEnabled: Boolean get() = config.current().capabilities.wishlist

    init {
        viewModelScope.launch {
            account.session.collect { session ->
                uiState.update { it.copy(session = session) }
                if (session is Session.SignedIn) loadExtras()
            }
        }
        refresh()
    }

    fun refresh() {
        viewModelScope.launch { account.refresh() }
    }

    private fun loadExtras() {
        viewModelScope.launch {
            uiState.update { it.copy(loadingExtras = true) }
            val addresses = account.addresses()
            val orderResult = orders.orders()
            val wishlist = if (wishlistEnabled) account.wishlist() else null
            uiState.update { state ->
                state.copy(
                    addresses = (addresses as? UkResult.Success)?.value ?: state.addresses,
                    wishlist = (wishlist as? UkResult.Success)?.value ?: state.wishlist,
                    recentOrders = (orderResult as? UkResult.Success)?.value?.take(3) ?: state.recentOrders,
                    orderCount = (orderResult as? UkResult.Success)?.value?.size ?: state.orderCount,
                    addressCount = (addresses as? UkResult.Success)?.value?.size ?: state.addressCount,
                    loadingExtras = false,
                )
            }
        }
    }

    /**
     * Sign out.
     *
     * The repository clears the cookie jar whether or not the request
     * succeeded, because a device being handed to somebody else must not keep a
     * live session just because a network call timed out.
     */
    fun signOut() {
        viewModelScope.launch {
            uiState.update { it.copy(signingOut = true) }
            account.signOut()
            uiState.update {
                it.copy(signingOut = false, addresses = emptyList(), addressCount = 0, wishlist = emptyList(), recentOrders = emptyList(), orderCount = 0)
            }
            messages.value = "You are signed out."
        }
    }

    fun removeFromWishlist(item: WishlistItem) {
        viewModelScope.launch {
            when (val result = account.removeFromWishlist(item.productId)) {
                is UkResult.Success -> {
                    uiState.update { state ->
                        state.copy(wishlist = state.wishlist.filterNot { it.productId == item.productId })
                    }
                    messages.value = "${item.name} removed from saved items"
                }

                is UkResult.Failure -> messages.value = result.error.accountWording()
            }
        }
    }

    fun requestPasswordReset(email: String) {
        viewModelScope.launch {
            when (val result = account.requestPasswordReset(email)) {
                is UkResult.Success -> messages.value = result.value.ifBlank {
                    "If an account exists for that email, a password reset link will be sent."
                }
                is UkResult.Failure -> messages.value = result.error.accountWording()
            }
        }
    }

    fun consumeMessage() {
        messages.update { null }
    }

    /**
     * Delete the account and data.
     *
     * The server's error wording is shown as sent — it is the only thing that
     * knows whether the password was wrong or the confirmation missing, and
     * inventing wording here would eventually contradict it.
     */
    fun deleteAccount(password: String?, confirm: Boolean) {
        viewModelScope.launch {
            uiState.update { it.copy(deletingAccount = true, deleteError = null) }
            when (val result = account.deleteAccount(password, confirm)) {
                is UkResult.Success -> {
                    uiState.update {
                        it.copy(
                            deletingAccount = false,
                            addresses = emptyList(),
                            addressCount = 0,
                            wishlist = emptyList(),
                            recentOrders = emptyList(),
                            orderCount = 0,
                        )
                    }
                    deletedEvent.value = true
                }
                is UkResult.Failure -> uiState.update {
                    it.copy(deletingAccount = false, deleteError = result.error.accountWording())
                }
            }
        }
    }

    fun consumeDeleted() {
        deletedEvent.value = false
    }
}

internal fun UkError.accountWording(): String = when (this) {
    is UkError.Refused -> message
    is UkError.RateLimited -> message
    UkError.Offline -> "You are offline."
    is UkError.Timeout -> "That took too long. Try again."
    UkError.Unauthenticated -> "Please sign in again."
    UkError.NotFound -> "That is no longer there."
    is UkError.Unexpected -> "We could not do that just now."
}
