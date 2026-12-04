package com.uniquekitchen.app.feature.checkout

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkChip
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkErrorState
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.CheckoutSummary
import com.uniquekitchen.app.core.model.SavedAddress

/**
 * Checkout.
 *
 * One screen, not a wizard. A three-step wizard for six fields hides the total
 * behind a "Next" button, and the total is the thing the customer is deciding
 * about. Everything is visible at once and the summary updates as the state
 * changes.
 *
 * The payment method is **not** collected here. The order is created first —
 * minting a real `UK-DDMMYYYY-N` number — so that a declined card or an
 * abandoned provider page still leaves something to come back to. Payment is
 * the next screen.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CheckoutScreen(
    onBack: () -> Unit,
    onPlaced: (orderNumber: String) -> Unit,
    onOpenCart: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: CheckoutViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val event by viewModel.event.collectAsStateWithLifecycle()
    val states by viewModel.deliveryStates.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    LaunchedEffect(event) {
        when (val current = event) {
            is CheckoutEvent.Placed -> {
                viewModel.consumeEvent()
                onPlaced(current.orderNumber)
            }
            null -> Unit
        }
    }

    Scaffold(
        topBar = { UkTopBar(title = "Checkout", onBack = onBack) },
        bottomBar = {
            if (state.error == null) {
                PlaceOrderBar(
                    totalKobo = state.summary?.totalKobo,
                    quoting = state.quoting,
                    placing = state.placing,
                    enabled = state.canPlaceOrder,
                    blockedWording = state.blocked?.wording(),
                    onOpenCart = onOpenCart,
                    onPlace = viewModel::placeOrder,
                )
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            val error = state.error
            if (error != null) {
                UkErrorState(error = error, onRetry = viewModel::quote)
                return@Box
            }

            LazyColumn(
                modifier = Modifier.imePadding(),
                contentPadding = PaddingValues(
                    start = UkTheme.space.gutter,
                    end = UkTheme.space.gutter,
                    top = UkTheme.space.step3,
                    bottom = UkTheme.space.step6,
                ),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
            ) {
                if (state.savedAddresses.isNotEmpty()) {
                    item(key = "saved") {
                        SavedAddressPicker(
                            addresses = state.savedAddresses,
                            selectedStreet = state.form.street,
                            onPick = viewModel::useSavedAddress,
                        )
                    }
                }

                item(key = "contact") {
                    Section(title = "Who is it for?") {
                        UkTextField(
                            value = state.form.contactName,
                            onValueChange = { value ->
                                viewModel.clearFieldError("contactName")
                                viewModel.update { it.copy(contactName = value) }
                            },
                            label = "Full name",
                            placeholder = "Enter full name",
                            error = state.fieldErrors["contactName"]
                                ?: state.fieldErrors["deliveryAddress.fullName"],
                        )
                        UkTextField(
                            value = state.form.contactPhone,
                            onValueChange = { value ->
                                viewModel.clearFieldError("contactPhone")
                                viewModel.update { it.copy(contactPhone = value) }
                            },
                            label = "Phone",
                            placeholder = "Enter phone number",
                            // The server normalises to +234XXXXXXXXXX and
                            // accepts 0803…, 803… and +234803…; the hint says
                            // so rather than rejecting a form people can type.
                            supporting = "For the delivery driver. 0803 123 4567 is fine.",
                            keyboardType = KeyboardType.Phone,
                            error = state.fieldErrors["contactPhone"]
                                ?: state.fieldErrors["deliveryAddress.phone"],
                        )
                        UkTextField(
                            value = state.form.contactEmail,
                            onValueChange = { value ->
                                viewModel.clearFieldError("contactEmail")
                                viewModel.update { it.copy(contactEmail = value) }
                            },
                            label = "Email",
                            placeholder = "Enter email address",
                            supporting = "Your receipt and order updates go here.",
                            keyboardType = KeyboardType.Email,
                            error = state.fieldErrors["contactEmail"],
                        )
                    }
                }

                item(key = "address") {
                    // State first, then city, street, area — the order the
                    // demo video's address form runs in. The fields and the
                    // state they drive are unchanged; only the sequence moved.
                    Section(title = "Where are we delivering?") {
                        StatePicker(
                            states = states,
                            selected = state.form.state,
                            error = state.fieldErrors["deliveryAddress.state"],
                            onSelect = { value ->
                                viewModel.clearFieldError("deliveryAddress.state")
                                viewModel.update { it.copy(state = value) }
                            },
                        )
                        UkTextField(
                            value = state.form.city,
                            onValueChange = { value ->
                                viewModel.clearFieldError("deliveryAddress.city")
                                viewModel.update { it.copy(city = value) }
                            },
                            label = "City or town",
                            placeholder = "Enter city or town",
                            error = state.fieldErrors["deliveryAddress.city"],
                        )
                        UkTextField(
                            value = state.form.street,
                            onValueChange = { value ->
                                viewModel.clearFieldError("deliveryAddress.street")
                                viewModel.update { it.copy(street = value) }
                            },
                            label = "Street address",
                            placeholder = "Enter street address",
                            error = state.fieldErrors["deliveryAddress.street"],
                        )
                        UkTextField(
                            value = state.form.area,
                            onValueChange = { value -> viewModel.update { it.copy(area = value) } },
                            label = "Area (optional)",
                            error = state.fieldErrors["deliveryAddress.area"],
                        )
                    }
                }

                item(key = "extras") {
                    Section(title = "Anything else?") {
                        UkTextField(
                            value = state.form.promoCode,
                            onValueChange = { value ->
                                viewModel.update { it.copy(promoCode = value.uppercase()) }
                            },
                            label = "Promo code (optional)",
                            // The server says whether a code applied, expired
                            // or was never valid. The app repeats its answer.
                            supporting = state.summary?.promotionMessage,
                        )
                        UkTextField(
                            value = state.form.notes,
                            onValueChange = { value -> viewModel.update { it.copy(notes = value) } },
                            label = "Delivery notes (optional)",
                            placeholder = "Gate code, landmark, best time to call",
                            singleLine = false,
                            minLines = 2,
                            imeAction = ImeAction.Done,
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(
                                checked = state.form.saveAddress,
                                onCheckedChange = { checked ->
                                    viewModel.update { it.copy(saveAddress = checked) }
                                },
                                colors = CheckboxDefaults.colors(
                                    checkedColor = UkTheme.colors.primary,
                                    checkmarkColor = UkTheme.colors.onDark,
                                ),
                            )
                            Text(
                                text = "Save this address to my account",
                                style = UkTheme.type.body,
                                color = UkTheme.colors.ink,
                            )
                        }
                    }
                }

                item(key = "summary") {
                    SummaryPanel(summary = state.summary, quoting = state.quoting)
                }
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        // Section headings wear the deep green, large — as the demo
        // video heads "Who is it for?" and "Where are we delivering?".
        Text(text = title, style = UkTheme.type.titleLarge, color = UkTheme.colors.primaryInk)
        content()
    }
}

@Composable
private fun SavedAddressPicker(
    addresses: List<SavedAddress>,
    selectedStreet: String,
    onPick: (SavedAddress) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
        Text(
            text = "Your saved addresses",
            style = UkTheme.type.titleSmall,
            color = UkTheme.colors.ink,
        )
        addresses.forEach { saved ->
            UkButton(
                text = saved.address.oneLine,
                onClick = { onPick(saved) },
                tone = if (saved.address.street == selectedStreet) {
                    UkButtonTone.Primary
                } else {
                    UkButtonTone.Secondary
                },
                modifier = Modifier.fillMaxWidth(),
            )
        }
        UkDivider()
    }
}

/**
 * The state picker.
 *
 * Chips over the list `GET /config` sent, because the server's address schema
 * is an enum over exactly those values — a free-typed state is a 400 the
 * customer cannot fix by trying harder. An empty list means `/config` has not
 * answered, and the field says so rather than offering an empty picker.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StatePicker(
    states: List<String>,
    selected: String,
    error: String?,
    onSelect: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
        Text(text = "State", style = UkTheme.type.label, color = UkTheme.colors.inkMuted)

        if (states.isEmpty()) {
            Text(
                text = "We could not load the list of states we deliver to. " +
                    "Check your connection and reopen checkout.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.danger,
            )
            return@Column
        }

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            states.forEach { candidate ->
                UkChip(
                    text = candidate,
                    selected = candidate == selected,
                    onClick = { onSelect(candidate) },
                )
            }
        }

        if (error != null) {
            Text(text = error, style = UkTheme.type.bodySmall, color = UkTheme.colors.danger)
        }
    }
}

/**
 * The summary.
 *
 * Every figure is the server's. The delivery row is the one that matters:
 * when `deliveryConfigured` is false it reads **"Confirmed at checkout"** and
 * not "₦0" and not "Free". No zone covers that state, and printing a zero
 * would be promising free delivery nobody agreed to. With no zones seeded at
 * all, that is the usual path here.
 */
@Composable
private fun SummaryPanel(summary: CheckoutSummary?, quoting: Boolean) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step4),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        Text(text = "Order summary", style = UkTheme.type.titleLarge, color = UkTheme.colors.primaryInk)

        if (summary == null) {
            Text(
                text = if (quoting) "Working out your total…" else "Choose your state for a total.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
            return@Column
        }

        SummaryRow(label = "Subtotal", value = Money.formatNaira(summary.subtotalKobo))

        if (summary.discountKobo > 0) {
            SummaryRow(
                label = summary.appliedPromotionCode?.let { "Discount ($it)" } ?: "Discount",
                value = "-${Money.formatNaira(summary.discountKobo)}",
                emphasis = true,
            )
        }

        SummaryRow(
            label = "Delivery",
            value = when {
                !summary.deliveryConfigured -> "Confirmed at checkout"
                summary.deliveryKobo == 0L -> summary.deliveryFreeReason ?: "Free"
                else -> Money.formatNaira(summary.deliveryKobo)
            },
        )

        if (summary.taxKobo > 0) {
            SummaryRow(
                label = summary.taxLabel ?: "Tax",
                value = Money.formatNaira(summary.taxKobo),
            )
        }

        UkDivider()

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.Bottom,
        ) {
            Text(text = "Total", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
            Text(
                text = Money.formatNaira(summary.totalKobo),
                style = UkTheme.type.priceLarge,
                color = UkTheme.colors.primaryInk,
            )
        }

        if (!summary.deliveryConfigured) {
            Text(
                text = "This total does not include delivery. We confirm the delivery " +
                    "cost with you before you pay.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
        }

        summary.deliveryWindow?.let {
            Text(text = it, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
        }
    }
}

@Composable
private fun SummaryRow(label: String, value: String, emphasis: Boolean = false) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(text = label, style = UkTheme.type.body, color = UkTheme.colors.inkMuted)
        Text(
            text = value,
            style = UkTheme.type.body,
            color = UkTheme.colors.ink,
        )
    }
}

@Composable
private fun PlaceOrderBar(
    totalKobo: Long?,
    quoting: Boolean,
    placing: Boolean,
    enabled: Boolean,
    blockedWording: String?,
    onOpenCart: () -> Unit,
    onPlace: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface)
            .navigationBarsPadding()
            .padding(UkTheme.space.step4),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
    ) {
        if (blockedWording != null) {
            Text(
                text = blockedWording,
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.danger,
            )
            UkButton(
                text = "Open cart",
                onClick = onOpenCart,
                tone = UkButtonTone.Secondary,
                modifier = Modifier.fillMaxWidth(),
            )
            return@Column
        }

        UkButton(
            text = when {
                quoting -> "Working out your total…"
                totalKobo != null -> "Place order · ${Money.formatNaira(totalKobo)}"
                else -> "Place order"
            },
            onClick = onPlace,
            enabled = enabled,
            loading = placing,
            modifier = Modifier.fillMaxWidth(),
        )
        Text(
            text = "You pay on the next screen. Nothing is charged yet.",
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.inkMuted,
        )
    }
}
