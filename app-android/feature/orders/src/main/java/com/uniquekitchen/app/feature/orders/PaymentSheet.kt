package com.uniquekitchen.app.feature.orders

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * The payment sheet.
 *
 * There is exactly one way to pay — Paystack — and this sheet collects
 * nothing: no method choice, no identity number, no card detail. How to pay
 * (card, bank transfer or USSD) is chosen on Paystack's own page, and card
 * details are entered there too. A chooser here would be a promise the
 * integration cannot keep.
 *
 * The sheet's whole job is to say the amount, say where the customer is
 * going, and open the attempt when they tap.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PaymentSheet(
    totalKobo: Long,
    starting: Boolean,
    onPay: () -> Unit,
    onDismiss: () -> Unit,
    walletBalanceKobo: Long? = null,
    onPayFromWallet: (() -> Unit)? = null,
) {
    val sheetState = rememberModalBottomSheetState()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = UkTheme.colors.surface,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step3),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            Text(
                text = "Pay ${Money.formatNaira(totalKobo)}",
                style = UkTheme.type.titleLarge,
                color = UkTheme.colors.ink,
            )

            Text(
                text = "You will finish on Paystack's secure page — card, bank transfer " +
                    "or USSD — then come back here. We confirm the payment with " +
                    "Paystack before marking this order paid.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )

            if (walletBalanceKobo != null && onPayFromWallet != null) {
                Text(
                    text = "Wallet balance: ${Money.formatNaira(walletBalanceKobo)}",
                    style = UkTheme.type.body,
                    color = UkTheme.colors.ink,
                )
                if (walletBalanceKobo >= totalKobo) {
                    UkButton(
                        text = "Pay from wallet",
                        onClick = onPayFromWallet,
                        loading = starting,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            UkButton(
                text = "Pay with Paystack",
                onClick = onPay,
                loading = starting,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}
