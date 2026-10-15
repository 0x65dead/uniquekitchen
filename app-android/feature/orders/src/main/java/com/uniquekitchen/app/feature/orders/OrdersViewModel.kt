package com.uniquekitchen.app.feature.orders

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.uniquekitchen.app.core.common.UkError
import com.uniquekitchen.app.core.common.UkResult
import com.uniquekitchen.app.core.data.OrdersRepository
import com.uniquekitchen.app.core.model.OrderSummary
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The order list.
 *
 * Signed-in only — `GET /orders` answers 401 to a guest, by design — so
 * [OrdersUiState.NeedsSignIn] is a first-class state rather than an error. A
 * guest's orders are reachable individually through the signed `uk_orders`
 * cookie, but there is no list endpoint for them, and the screen says so
 * rather than showing an empty list that implies there are none.
 */
sealed interface OrdersUiState {
    data object Loading : OrdersUiState
    data class Ready(val orders: List<OrderSummary>) : OrdersUiState
    data object Empty : OrdersUiState
    data object NeedsSignIn : OrdersUiState
    data class Failed(val error: UkError) : OrdersUiState
}

@HiltViewModel
class OrdersViewModel @Inject constructor(
    private val orders: OrdersRepository,
) : ViewModel() {

    private val uiState = MutableStateFlow<OrdersUiState>(OrdersUiState.Loading)
    val state: StateFlow<OrdersUiState> = uiState.asStateFlow()

    init {
        load()
    }

    fun load() {
        viewModelScope.launch {
            uiState.value = OrdersUiState.Loading
            uiState.value = when (val result = orders.orders()) {
                is UkResult.Success ->
                    if (result.value.isEmpty()) {
                        OrdersUiState.Empty
                    } else {
                        OrdersUiState.Ready(result.value)
                    }

                is UkResult.Failure -> when (result.error) {
                    UkError.Unauthenticated -> OrdersUiState.NeedsSignIn
                    else -> OrdersUiState.Failed(result.error)
                }
            }
        }
    }
}
