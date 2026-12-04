package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkTextField
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.LocalUkThemePreference
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * The three screens Profile's list opens that are not destinations of their
 * own feature: Appearance, FAQ and Delete my account.
 *
 * Appearance writes the SAME DataStore preference UkThemedRoot reads — the
 * toggle that used to sit at the top of the account screen wrote it through
 * the same [LocalUkThemePreference] state — so choosing here re-themes the
 * whole app live, exactly as the toggle did.
 */
@Composable
fun AppearanceScreen(onBack: () -> Unit, modifier: Modifier = Modifier) {
    val preference = LocalUkThemePreference.current
    val options: List<Pair<String?, String>> = listOf(
        "light" to "Light mode",
        "dark" to "Dark mode",
        null to "System settings",
    )

    Scaffold(
        topBar = { UkTopBar(title = "Appearance", onBack = onBack) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            Text(
                text = "Choose your app theme",
                style = UkTheme.type.displaySmall.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.ink,
            )
            Text(
                text = "Customise how Unique Kitchen looks on this device. Choose System settings to match your device settings.",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )
            options.forEach { (value, label) ->
                val selected = preference.mode == value
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(UkTheme.radii.lg))
                        .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.lg))
                        .border(
                            width = if (selected) 2.dp else 1.dp,
                            color = if (selected) UkTheme.colors.primaryInk else UkTheme.colors.line,
                            shape = RoundedCornerShape(UkTheme.radii.lg),
                        )
                        .clickable { preference.setMode(value) }
                        .padding(UkTheme.space.step4),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .background(UkTheme.colors.primarySoft, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Default.PhoneAndroid,
                            contentDescription = null,
                            tint = UkTheme.colors.primaryInk,
                            modifier = Modifier.size(30.dp),
                        )
                    }
                    Text(
                        text = label,
                        style = UkTheme.type.titleMedium,
                        color = UkTheme.colors.ink,
                        modifier = Modifier.weight(1f),
                    )
                    // The radio: a ring, filled green at its centre when chosen.
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .border(
                                width = 2.dp,
                                color = if (selected) UkTheme.colors.primaryInk else UkTheme.colors.lineStrong,
                                shape = CircleShape,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (selected) {
                            Box(
                                modifier = Modifier
                                    .size(14.dp)
                                    .background(UkTheme.colors.primaryInk, CircleShape),
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * FAQ — the same three questions and answers the website's homepage carries.
 *
 * Copied, not paraphrased: app and web are one experience, and two wordings
 * of the same answer would eventually disagree about something that matters
 * (the delivery one is a statement about what a customer is charged).
 */
@Composable
fun FaqScreen(onBack: () -> Unit, modifier: Modifier = Modifier) {
    val faqs = listOf(
        "How is delivery charged?" to
            "Delivery is quoted by state at checkout, before you pay — so the total you see is the total you are charged.",
        "How do I pay?" to
            "Pay online at checkout. Your order is only marked paid once the payment provider verifies it, never just because a page says so.",
        "Can I check on my order afterwards?" to
            "Yes. Your receipt carries your order number and a QR code you can use to verify the order and follow its progress.",
    )

    Scaffold(
        topBar = { UkTopBar(title = "FAQ", onBack = onBack) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            Text(
                text = "FAQ",
                style = UkTheme.type.displaySmall.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.ink,
            )
            faqs.forEach { (question, answer) ->
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.lg))
                        .padding(UkTheme.space.step4),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    Text(text = question, style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                    Text(text = answer, style = UkTheme.type.body, color = UkTheme.colors.inkMuted)
                }
            }
        }
    }
}

/**
 * Delete my account and data.
 *
 * Two steps on purpose: the first button only reveals the confirmation, so
 * the destructive call can never be one accidental tap. The password field
 * is always shown — whether this account has a password is a server fact
 * the app does not hold, and the server enforces it (password where one
 * exists, this screen's explicit confirmation where it does not) and its
 * error wording is shown as sent.
 */
@Composable
fun DeleteAccountScreen(
    onBack: () -> Unit,
    onDeleted: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: AccountViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val deleted by viewModel.deleted.collectAsStateWithLifecycle()
    var password by remember { mutableStateOf("") }
    var confirming by remember { mutableStateOf(false) }

    LaunchedEffect(deleted) {
        if (deleted) {
            viewModel.consumeDeleted()
            onDeleted()
        }
    }

    Scaffold(
        topBar = { UkTopBar(title = "Delete my account and data", onBack = onBack) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(UkTheme.space.gutter),
            verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
        ) {
            Text(
                text = "Delete my account and data",
                style = UkTheme.type.displaySmall.copy(fontWeight = FontWeight.Black),
                color = UkTheme.colors.ink,
            )
            Text(
                text = "This deletes your Unique Kitchen account. Your name, email address and phone number are removed, your saved delivery addresses and wishlist are deleted, and you are signed out on every device. It cannot be undone.",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )
            Text(
                text = "Your past orders are kept as financial records, without your personal details — order numbers, amounts and payment states stay, names and phone numbers do not.",
                style = UkTheme.type.body,
                color = UkTheme.colors.inkMuted,
            )

            if (!confirming) {
                UkButton(
                    text = "Delete my account and data",
                    onClick = { confirming = true },
                    tone = UkButtonTone.Danger,
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                UkTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = "Your password (if your account has one)",
                    isPassword = true,
                    error = state.deleteError,
                )
                UkButton(
                    text = "Yes, delete my account",
                    onClick = { viewModel.deleteAccount(password.ifBlank { null }, confirm = true) },
                    tone = UkButtonTone.Danger,
                    enabled = !state.deletingAccount,
                    loading = state.deletingAccount,
                    modifier = Modifier.fillMaxWidth(),
                )
                UkButton(
                    text = "Keep my account",
                    onClick = { confirming = false },
                    tone = UkButtonTone.Ghost,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}
