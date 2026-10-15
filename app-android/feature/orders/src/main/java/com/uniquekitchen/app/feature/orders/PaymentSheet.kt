package com.uniquekitchen.app.feature.orders

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.PaymentMethod

/**
 * The payment sheet.
 *
 * Collects two things and keeps neither: the method, and the NIN dLocal
 * requires for Nigeria. The NIN lives in this composable's state for as long
 * as the sheet is open and is then gone — it is not saved, not restored across
 * process death, not logged, and not held by the ViewModel.
 *
 * It explains why it is asking. An 11-digit national identity number demanded
 * by a kitchen shop with no explanation is how a customer decides an app is a
 * scam, and the reason is simple enough to say in one sentence.
 *
 * The method list is the server's: dLocal is not asked what it has enabled, so
 * the first option is "show me every option", which lets the provider's own
 * page list whatever is actually live. For dLocal Go there is **no chooser at
 * all** — Go takes no method id, and a chooser would be a promise the
 * integration cannot keep.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PaymentSheet(
    totalKobo: Long,
    methods: List<PaymentMethod>,
    offersMethodChoice: Boolean,
    starting: Boolean,
    onPay: (methodId: String?, nin: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState()
    var selectedMethodId by remember(methods) {
        mutableStateOf(methods.firstOrNull()?.id ?: "")
    }
    var nin by remember { mutableStateOf("") }
    var touched by remember { mutableStateOf(false) }

    // Eleven digits, which is what `ninSchema` requires. Checked here only so
    // the customer is not sent on a round trip to be told they typed ten; the
    // server remains the authority.
    val ninLooksValid = nin.length == NIN_LENGTH

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = UkTheme.colors.surface,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step3),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            Text(
                text = "Pay ${Money.formatNaira(totalKobo)}",
                style = UkTheme.type.titleLarge,
                color = UkTheme.colors.ink,
            )

            if (offersMethodChoice && methods.isNotEmpty()) {
                Text(
                    text = "How would you like to pay?",
                    style = UkTheme.type.titleSmall,
                    color = UkTheme.colors.ink,
                )
                methods.forEach { method ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .selectable(
                                selected = method.id == selectedMethodId,
                                role = Role.RadioButton,
                                onClick = { selectedMethodId = method.id },
                            )
                            .padding(vertical = UkTheme.space.step2),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        RadioButton(selected = method.id == selectedMethodId, onClick = null)
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = method.name,
                                style = UkTheme.type.body,
                                color = UkTheme.colors.ink,
                            )
                            Text(
                                text = method.detail,
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                            )
                        }
                    }
                }
                UkDivider()
            }

            UkTextField(
                value = nin,
                onValueChange = { typed ->
                    touched = true
                    nin = typed.filter(Char::isDigit).take(NIN_LENGTH)
                },
                label = "Your NIN",
                supporting = "Nigerian regulations require our payment provider to " +
                    "record an 11-digit National Identification Number. We pass it " +
                    "straight to dLocal and do not keep it.",
                error = if (touched && nin.isNotEmpty() && !ninLooksValid) {
                    "Your NIN is 11 digits"
                } else {
                    null
                },
                keyboardType = KeyboardType.NumberPassword,
                imeAction = ImeAction.Done,
            )

            Text(
                text = "You will finish on dLocal's secure page, then come back here. " +
                    "We confirm the payment with them before marking this order paid.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )

            UkButton(
                text = "Continue to dLocal",
                onClick = {
                    onPay(selectedMethodId.takeIf { it.isNotBlank() }, nin)
                },
                enabled = ninLooksValid,
                loading = starting,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

private const val NIN_LENGTH = 11
