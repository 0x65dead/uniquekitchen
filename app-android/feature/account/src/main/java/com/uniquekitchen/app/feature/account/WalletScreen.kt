package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.WalletOverview

private val KIND_LABELS = mapOf(
    "TOPUP_DVA" to "Bank transfer in",
    "TOPUP_CARD" to "Card top-up",
    "ORDER_PAYMENT" to "Order payment",
    "ORDER_REFUND" to "Order refund",
    "WITHDRAWAL" to "Refund to bank",
    "WITHDRAWAL_REVERSAL" to "Withdrawal returned",
    "ADJUSTMENT" to "Adjustment",
)

/**
 * The wallet screen.
 *
 * Leads with the two things the customer came for: the balance, and their
 * own account number — a real bank account number that belongs to them
 * alone, copyable in one tap. Below: top up by card, refund to bank, and
 * every movement in and out, with the balance each one produced.
 *
 * Nothing here computes money. The balance and the list are the server's
 * words, re-read after every action and on resume; a top-up the server has
 * not verified does not appear, whatever Paystack's page showed.
 */
@Composable
fun WalletScreen(
    onBack: () -> Unit,
    onOpenPaymentPage: (url: String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: WalletViewModel = hiltViewModel(),
) {
    LaunchedEffect(Unit) { viewModel.load() }

    val state by viewModel.state.collectAsStateWithLifecycle()
    val banks by viewModel.banks.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val topUpUrl by viewModel.topUpUrl.collectAsStateWithLifecycle()
    val busy by viewModel.isBusy.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(topUpUrl) {
        val url = topUpUrl ?: return@LaunchedEffect
        viewModel.consumeTopUpUrl()
        onOpenPaymentPage(url)
    }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    Scaffold(
        // The yellow band every screen wears, with the back arrow in it —
        // the wallet keeps its #112 behaviour and takes the rebrand's dress.
        topBar = { UkTopBar(title = "My wallet", onBack = onBack) },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step3),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            when (val current = state) {
                WalletUiState.Loading -> Text(
                    text = "Loading your wallet…",
                    style = UkTheme.type.body,
                    color = UkTheme.colors.inkMuted,
                )
                is WalletUiState.Failed -> {
                    Text(text = current.message, style = UkTheme.type.body, color = UkTheme.colors.ink)
                    UkButton(text = "Try again", onClick = { viewModel.load() })
                }
                is WalletUiState.Ready -> WalletBody(
                    overview = current.overview,
                    banks = banks,
                    busy = busy,
                    onTopUp = { viewModel.topUp(it) },
                    onAddBank = { code, name, number -> viewModel.addBank(code, name, number) },
                    onWithdraw = { accountId, amount -> viewModel.withdraw(accountId, amount) },
                )
            }
        }
    }
}

@Composable
private fun WalletBody(
    overview: WalletOverview,
    banks: List<com.uniquekitchen.app.core.model.BankOption>,
    busy: Boolean,
    onTopUp: (amountKobo: Long) -> Unit,
    onAddBank: (bankCode: String, bankName: String, accountNumber: String) -> Unit,
    onWithdraw: (bankAccountId: String, amountKobo: Long) -> Unit,
) {
    val wallet = overview.wallet
    val clipboard = LocalClipboardManager.current
    var topUpNaira by remember { mutableStateOf("") }
    var withdrawNaira by remember { mutableStateOf("") }
    var selectedBankAccount by remember(overview.bankAccounts) {
        mutableStateOf(overview.bankAccounts.firstOrNull()?.id ?: "")
    }
    var newBankCode by remember { mutableStateOf("") }
    var newAccountNumber by remember { mutableStateOf("") }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3)) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                Text(
                    text = "Balance: ${Money.formatNaira(wallet.balanceKobo)}",
                    style = UkTheme.type.titleLarge,
                    color = UkTheme.colors.ink,
                )
                when {
                    !wallet.configured -> Text(
                        text = "Online payments are not set up yet, so the wallet cannot take money yet. Your balance is safe and unchanged.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                    wallet.accountNumber != null -> {
                        val accountNumber = wallet.accountNumber ?: ""
                        Text(
                            text = "Transfer to your own account number — from any bank app:",
                            style = UkTheme.type.body,
                            color = UkTheme.colors.ink,
                        )
                        Text(
                            text = "${wallet.bankName} · $accountNumber",
                            style = UkTheme.type.titleMedium,
                            color = UkTheme.colors.ink,
                        )
                        UkButton(
                            text = "Copy account number",
                            onClick = { clipboard.setText(AnnotatedString(accountNumber)) },
                        )
                    }
                    else -> Text(
                        text = "Your personal account number is being set up. Check back in a few minutes — it will appear here, and it is yours alone.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
            }
        }

        if (wallet.configured) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                    Text(text = "Add money by card", style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
                    UkTextField(
                        value = topUpNaira,
                        onValueChange = { topUpNaira = it.filter { c -> c.isDigit() } },
                        label = "Amount (₦)",
                        keyboardType = KeyboardType.Number,
                    )
                    UkButton(
                        text = "Add money with Paystack",
                        onClick = { topUpNaira.toLongOrNull()?.let { onTopUp(it * 100) } },
                        enabled = !busy && (topUpNaira.toLongOrNull() ?: 0) >= 100,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                Text(text = "Refund to bank", style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
                overview.bankAccounts.forEach { account ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .selectable(
                                selected = account.id == selectedBankAccount,
                                role = Role.RadioButton,
                                onClick = { selectedBankAccount = account.id },
                            ),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = account.id == selectedBankAccount, onClick = null)
                        Text(
                            text = "${account.bankName} — ${account.accountNumber} (${account.accountName})",
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.ink,
                        )
                    }
                }
                if (overview.bankAccounts.isNotEmpty()) {
                    UkTextField(
                        value = withdrawNaira,
                        onValueChange = { withdrawNaira = it.filter { c -> c.isDigit() } },
                        label = "Amount (₦)",
                        supporting = "Limits: ₦200,000 a day, ₦500,000 a month.",
                        keyboardType = KeyboardType.Number,
                    )
                    UkButton(
                        text = "Refund to bank",
                        onClick = {
                            withdrawNaira.toLongOrNull()?.let { onWithdraw(selectedBankAccount, it * 100) }
                        },
                        enabled = !busy && selectedBankAccount.isNotBlank() && (withdrawNaira.toLongOrNull() ?: 0) >= 100,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Text(text = "Add a bank account", style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
                banks.take(12).forEach { bank ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .selectable(
                                selected = bank.code == newBankCode,
                                role = Role.RadioButton,
                                onClick = { newBankCode = bank.code },
                            ),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(selected = bank.code == newBankCode, onClick = null)
                        Text(text = bank.name, style = UkTheme.type.bodySmall, color = UkTheme.colors.ink)
                    }
                }
                UkTextField(
                    value = newAccountNumber,
                    onValueChange = { typed -> newAccountNumber = typed.filter(Char::isDigit).take(10) },
                    label = "Account number",
                    keyboardType = KeyboardType.Number,
                )
                UkButton(
                    text = "Save bank account",
                    onClick = {
                        val bank = banks.firstOrNull { it.code == newBankCode }
                        if (bank != null) onAddBank(bank.code, bank.name, newAccountNumber)
                    },
                    enabled = !busy && newBankCode.isNotBlank() && newAccountNumber.length == 10,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        item {
            Text(text = "Wallet transactions", style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
        }
        if (overview.transactions.isEmpty()) {
            item {
                Text(
                    text = "No movements yet. Your first top-up will appear here.",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
        } else {
            items(overview.transactions, key = { it.id }) { txn ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = KIND_LABELS[txn.kind] ?: txn.kind,
                            style = UkTheme.type.body,
                            color = UkTheme.colors.ink,
                        )
                        Text(
                            text = "Balance after: ${Money.formatNaira(txn.balanceAfterKobo)}",
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.inkMuted,
                        )
                    }
                    Text(
                        text = (if (txn.amountKobo >= 0) "+" else "−") + Money.formatNaira(kotlin.math.abs(txn.amountKobo)),
                        style = UkTheme.type.body,
                        color = UkTheme.colors.ink,
                    )
                }
            }
        }
    }
}
