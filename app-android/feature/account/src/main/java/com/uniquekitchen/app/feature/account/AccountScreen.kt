package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Contrast
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.LocalOffer
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.QuestionAnswer
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.TrackChanges
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkBadgeTone
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkCard
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.core.model.SavedAddress
import com.uniquekitchen.app.core.model.Session
import com.uniquekitchen.app.core.model.WishlistItem

/**
 * Account landing screen. Session, address and wishlist behaviour remain owned
 * by AccountViewModel; this file changes only how those facts are presented.
 */
@Composable
fun AccountScreen(
    onSignIn: () -> Unit,
    onOpenOrders: () -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onStartShopping: () -> Unit,
    onManageAddressesClick: () -> Unit,
    onPasswordResetClick: () -> Unit,
    onHelpClick: () -> Unit,
    onOpenCart: () -> Unit = {},
    onAppearanceClick: () -> Unit = {},
    onFaqClick: () -> Unit = {},
    onDeleteAccountClick: () -> Unit = {},
    onWalletClick: () -> Unit = {},
    appVersion: String = "",
    modifier: Modifier = Modifier,
    viewModel: AccountViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(message) {
        val text = message ?: return@LaunchedEffect
        snackbar.showSnackbar(text)
        viewModel.consumeMessage()
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            // The yellow top area from the Glovo profile: the screen's name
            // in weight-900 and a Help pill. The Appearance toggle that used
            // to sit here is gone — Appearance is a full screen now, reached
            // from the list below, and writes the same theme preference.
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.brandYellow)
                    .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step3),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Profile",
                    style = UkTheme.type.displaySmall.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Black),
                    color = UkTheme.colors.onBrandYellow,
                    modifier = Modifier.weight(1f),
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(UkTheme.radii.pill))
                        .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.pill))
                        .clickable(onClick = onHelpClick)
                        .padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step2),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Help",
                        style = UkTheme.type.label,
                        color = UkTheme.colors.ink,
                    )
                }
            }

            Box(modifier = Modifier.weight(1f)) {
                when (val session = state.session) {
                    Session.Unknown -> Column(
                        modifier = Modifier.padding(UkTheme.space.gutter),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        repeat(5) { UkSkeletonLine(height = 56.dp) }
                    }

                    Session.Guest -> GuestView(
                        onSignIn = onSignIn,
                        onStartShopping = onStartShopping,
                    )

                    is Session.SignedIn -> SignedInView(
                        state = state,
                        userName = session.user.fullName,
                        userEmail = session.user.email,
                        initials = session.user.initials,
                        emailVerified = session.user.emailVerified,
                        wishlistEnabled = viewModel.wishlistEnabled,
                        onSignIn = onSignIn,
                        onStartShopping = onStartShopping,
                        onOpenOrders = onOpenOrders,
                        onOpenProduct = onOpenProduct,
                        onManageAddressesClick = onManageAddressesClick,
                        onPasswordResetClick = onPasswordResetClick,
                        onHelpClick = onHelpClick,
                        onOpenCart = onOpenCart,
                        onAppearanceClick = onAppearanceClick,
                        onFaqClick = onFaqClick,
                        onDeleteAccountClick = onDeleteAccountClick,
                        onWalletClick = onWalletClick,
                        appVersion = appVersion,
                        onRemoveWishlist = viewModel::removeFromWishlist,
                        onSignOut = viewModel::signOut,
                    )
                }
            }
        }
    }
}


@Composable
fun PasswordResetScreen(
    onBack: () -> Unit,
    viewModel: AccountViewModel = hiltViewModel(),
) {
    var email by remember { mutableStateOf("") }
    var submitted by remember { mutableStateOf(false) }
    Column(
        modifier = Modifier.fillMaxSize().padding(UkTheme.space.gutter),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        Text("Forgot your password?", style = UkTheme.type.displaySmall.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Black), color = UkTheme.colors.ink)
        Text(
            "Enter your account email and we’ll request a password reset link.",
            style = UkTheme.type.body,
            color = UkTheme.colors.inkMuted,
        )
        androidx.compose.material3.OutlinedTextField(
            value = email,
            onValueChange = { email = it; submitted = false },
            label = { Text("Email address") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        if (submitted) {
            Text(
                "Password reset request submitted. Check your email if an account matches.",
                style = UkTheme.type.bodySmall,
                color = UkTheme.colors.inkMuted,
            )
        }
        UkButton(
            text = "Send reset link",
            onClick = { viewModel.requestPasswordReset(email.trim()); submitted = true },
            enabled = email.contains("@"),
            modifier = Modifier.fillMaxWidth(),
        )
        UkButton(
            text = "Back",
            onClick = onBack,
            tone = UkButtonTone.Secondary,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun GuestView(
    onSignIn: () -> Unit,
    onStartShopping: () -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(UkTheme.space.gutter),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        item {
            UkCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(UkTheme.space.step5),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
                ) {
                    Text(
                        text = "ACCOUNT",
                        style = UkTheme.type.eyebrow,
                        color = UkTheme.colors.brassInk,
                    )
                    Text(
                        text = "Shop as a guest, or sign in",
                        style = UkTheme.type.displaySmall,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = "You can buy without an account — your cart stays on this device and we email your receipt. An account keeps your order history and addresses in one place, and works if you change phone.",
                        style = UkTheme.type.body,
                        color = UkTheme.colors.inkMuted,
                    )
                    UkButton(
                        text = "Sign in or create an account",
                        onClick = onSignIn,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    UkButton(
                        text = "Keep shopping",
                        onClick = onStartShopping,
                        tone = UkButtonTone.Secondary,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun SignedInView(
    state: AccountUiState,
    userName: String,
    userEmail: String,
    initials: String,
    emailVerified: Boolean,
    wishlistEnabled: Boolean,
    onSignIn: () -> Unit,
    onStartShopping: () -> Unit,
    onOpenOrders: () -> Unit,
    onOpenProduct: (String) -> Unit,
    onManageAddressesClick: () -> Unit,
    onPasswordResetClick: () -> Unit,
    onHelpClick: () -> Unit,
    onOpenCart: () -> Unit,
    onAppearanceClick: () -> Unit,
    onFaqClick: () -> Unit,
    onDeleteAccountClick: () -> Unit,
    onWalletClick: () -> Unit,
    appVersion: String,
    onRemoveWishlist: (WishlistItem) -> Unit,
    onSignOut: () -> Unit,
) {
    val defaultAddress = state.addresses.firstOrNull { it.isDefault } ?: state.addresses.firstOrNull()
    val listState = androidx.compose.foundation.lazy.rememberLazyListState()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current

    LazyColumn(
        state = listState,
        contentPadding = PaddingValues(
            start = UkTheme.space.gutter,
            end = UkTheme.space.gutter,
            top = UkTheme.space.step2,
            bottom = UkTheme.space.step6,
        ),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        item(key = "profile-header") {
            Column(
                modifier = Modifier.fillMaxWidth().padding(top = UkTheme.space.step3),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .background(UkTheme.colors.primarySoft, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = initials,
                            style = UkTheme.type.titleLarge,
                            color = UkTheme.colors.primaryInk,
                            textAlign = TextAlign.Center,
                        )
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = userName,
                            style = UkTheme.type.titleLarge.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Black),
                            color = UkTheme.colors.ink,
                        )
                        Text(
                            text = userEmail,
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.inkMuted,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = if (emailVerified) "✓ Email verified" else "Email not verified",
                            style = UkTheme.type.labelSmall,
                            color = if (emailVerified) UkTheme.colors.primaryInk else UkTheme.colors.warning,
                        )
                    }
                }
            }
        }

        item(key = "orders-card") {
            UkCard(modifier = Modifier.fillMaxWidth(), onClick = onOpenOrders) {
                Column(
                    modifier = Modifier.padding(UkTheme.space.step4),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Recent orders",
                            style = UkTheme.type.titleMedium,
                            color = UkTheme.colors.ink,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            text = "View all",
                            style = UkTheme.type.label,
                            color = UkTheme.colors.primaryInk,
                        )
                    }
                    UkDivider()
                    if (state.recentOrders.isEmpty()) {
                        Text(
                            text = "No recent orders to show.",
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.inkMuted,
                        )
                    } else {
                        state.recentOrders.forEach { order ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
                                    Text(order.orderNumber, style = UkTheme.type.label, color = UkTheme.colors.ink)
                                    Text(
                                        order.placedAtIso?.take(10) ?: "Date unavailable",
                                        style = UkTheme.type.bodySmall,
                                        color = UkTheme.colors.inkMuted,
                                    )
                                    Text(
                                        order.fulfilment.label,
                                        style = UkTheme.type.labelSmall,
                                        color = UkTheme.colors.inkMuted,
                                    )
                                }
                                Text(
                                    Money.formatNaira(order.totalKobo),
                                    style = UkTheme.type.label,
                                    color = UkTheme.colors.ink,
                                )
                            }
                            UkDivider()
                        }
                    }
                    UkButton(
                        text = "View all orders",
                        onClick = onOpenOrders,
                        tone = UkButtonTone.Secondary,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        item(key = "address-wishlist-grid") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                verticalAlignment = Alignment.Top,
            ) {
                UkCard(modifier = Modifier.weight(1f)) {
                    Column(
                        modifier = Modifier.padding(UkTheme.space.step3),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        Icon(Icons.Default.FavoriteBorder, contentDescription = null, tint = UkTheme.colors.inkMuted)
                        Text("Wishlist", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                        if (!wishlistEnabled || state.wishlist.isEmpty()) {
                            Text(
                                if (wishlistEnabled) "Nothing saved yet. Tap the heart on an item to keep it here."
                                else "Saved items are not available right now.",
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                            )
                        } else {
                            Text(
                                "${state.wishlist.size} saved item(s)",
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                            )
                        }
                        UkButton(
                            text = "Browse shop",
                            onClick = onStartShopping,
                            tone = UkButtonTone.Secondary,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }

                UkCard(modifier = Modifier.weight(1f)) {
                    Column(
                        modifier = Modifier.padding(UkTheme.space.step3),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        Icon(Icons.Default.LocationOn, contentDescription = null, tint = UkTheme.colors.inkMuted)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                "Delivery address",
                                style = UkTheme.type.titleMedium,
                                color = UkTheme.colors.ink,
                                modifier = Modifier.weight(1f),
                            )
                            Text("Manage", style = UkTheme.type.labelSmall, color = UkTheme.colors.primaryInk, modifier = Modifier.clickable(onClick = onManageAddressesClick))
                        }
                        if (defaultAddress == null) {
                            Text(
                                "No saved delivery address yet.",
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                            )
                        } else {
                            if (defaultAddress.isDefault) {
                                UkBadge(text = "Default", tone = UkBadgeTone.Accent)
                            }
                            Text(
                                defaultAddress.address.fullName,
                                style = UkTheme.type.label,
                                color = UkTheme.colors.ink,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                defaultAddress.address.oneLine,
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                                maxLines = 3,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }

        item(key = "account-details") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.lg))
                    .padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step3),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                    Text("Account details", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                    Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                        ProfileDatum("NAME", userName, Modifier.weight(1f))
                        ProfileDatum("EMAIL", userEmail, Modifier.weight(1.25f))
                        ProfileDatum("PHONE", state.user?.phone?.takeIf { it.isNotBlank() } ?: "Not provided", Modifier.weight(1f))
                    }
            }
        }

        item(key = "profile-list") {
            // Each row is its own white card, as the demo video lists the
            // profile — not one grouped panel with dividers.
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = UkTheme.space.step1),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
            ) {
                    // Glovo's profile order first: Order history, Account,
                    // Promo codes, Appearance, FAQ, Notifications, Delete —
                    // then the rows this screen already had, then Log out.
                    // There is no membership row and no language row: Unique
                    // Kitchen has neither, and a row that opens nothing is
                    // worse than its absence.
                    AccountActionRow(
                        icon = Icons.Default.ShoppingBag,
                        title = "Order history",
                        subtitle = "Track and review every order",
                        onClick = onOpenOrders,
                    )
                    AccountActionRow(
                        icon = Icons.Default.AccountBalanceWallet,
                        title = "Wallet",
                        subtitle = "Your balance and personal account number",
                        onClick = onWalletClick,
                    )
                    AccountActionRow(
                        icon = Icons.Default.Person,
                        title = "Account",
                        subtitle = "Your name, email and phone",
                        onClick = {
                            scope.launch { listState.animateScrollToItem(3) }
                        },
                    )
                    AccountActionRow(
                        icon = Icons.Default.LocalOffer,
                        title = "Promo codes",
                        subtitle = "Apply a code in your cart, before checkout",
                        onClick = onOpenCart,
                    )
                    AccountActionRow(
                        icon = Icons.Default.Contrast,
                        title = "Appearance",
                        subtitle = "Light, dark or system theme",
                        onClick = onAppearanceClick,
                    )
                    AccountActionRow(
                        icon = Icons.Default.QuestionAnswer,
                        title = "FAQ",
                        subtitle = "Delivery, payment and order questions",
                        onClick = onFaqClick,
                    )
                    AccountActionRow(
                        icon = Icons.Default.Notifications,
                        title = "Notifications",
                        subtitle = "Choose what this app may notify you about",
                        onClick = {
                            // No in-app preference system exists, so the honest
                            // destination is the system's own settings for
                            // this app — where the choice is real.
                            val intent = android.content.Intent(
                                android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS,
                            ).putExtra(
                                android.provider.Settings.EXTRA_APP_PACKAGE,
                                context.packageName,
                            )
                            try {
                                context.startActivity(intent)
                            } catch (error: android.content.ActivityNotFoundException) {
                                context.startActivity(
                                    android.content.Intent(
                                        android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                        android.net.Uri.fromParts("package", context.packageName, null),
                                    ),
                                )
                            }
                        },
                    )
                    AccountActionRow(
                        icon = Icons.Default.FavoriteBorder,
                        title = "Wishlist",
                        subtitle = "Items saved for later",
                        onClick = {
                            if (state.wishlist.isNotEmpty()) onOpenProduct(state.wishlist.first().slug)
                            else onStartShopping()
                        },
                    )
                    AccountActionRow(
                        icon = Icons.Default.LocationOn,
                        title = "Delivery addresses",
                        subtitle = "Where we deliver to",
                        onClick = onManageAddressesClick,
                    )
                    AccountActionRow(
                        icon = Icons.Default.TrackChanges,
                        title = "Track an order",
                        subtitle = "Follow a delivery by order number",
                        onClick = onOpenOrders,
                    )
                    AccountActionRow(
                        icon = Icons.Default.Lock,
                        title = "Password & security",
                        subtitle = "Send yourself a reset link",
                        onClick = onPasswordResetClick,
                    )
                    AccountActionRow(
                        icon = Icons.Default.QuestionAnswer,
                        title = "Help & contact",
                        subtitle = "Reach a person about an order",
                        onClick = onHelpClick,
                    )
                    AccountActionRow(
                        icon = Icons.Default.DeleteOutline,
                        title = "Delete my account and data",
                        subtitle = "Remove your account and personal data",
                        onClick = onDeleteAccountClick,
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(UkTheme.radii.lg))
                            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.lg))
                            .clickable(onClick = onSignOut)
                            .heightIn(min = UkTheme.space.minTouchTarget)
                            .padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step2),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .background(UkTheme.colors.dangerSoft, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Default.Logout, contentDescription = null, tint = UkTheme.colors.danger)
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Log out", style = UkTheme.type.titleSmall, color = UkTheme.colors.danger)
                            Text(
                                if (state.signingOut) "Logging out…" else "End this session on this device",
                                style = UkTheme.type.bodySmall,
                                color = UkTheme.colors.inkMuted,
                            )
                        }
                        if (state.signingOut) {
                            UkSkeletonLine(height = 20.dp, modifier = Modifier.width(20.dp))
                        } else {
                            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = UkTheme.colors.inkSubtle)
                        }
                    }
            }
        }

        if (appVersion.isNotBlank()) {
            item(key = "version-line") {
                Text(
                    text = "Version $appVersion",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkSubtle,
                    textAlign = TextAlign.End,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        if (state.addresses.isNotEmpty()) {
            item(key = "all-addresses") {
                UkCard(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(UkTheme.space.step4),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        Text("Saved addresses", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                        state.addresses.forEach { AddressRow(it) }
                    }
                }
            }
        }

        if (wishlistEnabled && state.wishlist.isNotEmpty()) {
            item(key = "saved-items") {
                UkCard(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(UkTheme.space.step4),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                    ) {
                        Text("Saved items", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                        state.wishlist.forEach { item ->
                            WishlistRow(
                                item = item,
                                onOpen = { onOpenProduct(item.slug) },
                                onRemove = { onRemoveWishlist(item) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfileDatum(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1)) {
        Text(label, style = UkTheme.type.labelSmall, color = UkTheme.colors.inkMuted, maxLines = 1)
        Text(
            value,
            style = UkTheme.type.labelSmall,
            color = UkTheme.colors.ink,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun AccountActionRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(UkTheme.radii.lg))
            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.lg))
            .clickable(onClick = onClick)
            .heightIn(min = UkTheme.space.minTouchTarget)
            .padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        Box(
            modifier = Modifier.size(40.dp).background(UkTheme.colors.primarySoft, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = UkTheme.colors.primaryInk, modifier = Modifier.size(19.dp))
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
            Text(subtitle, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
        }
        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, contentDescription = null, tint = UkTheme.colors.inkSubtle)
    }
}

@Composable
private fun AddressRow(saved: SavedAddress) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surfaceSunken, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            Text(saved.address.fullName, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
            if (saved.isDefault) UkBadge(text = "Default", tone = UkBadgeTone.Accent)
        }
        Text(saved.address.oneLine, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
        Text(saved.address.phone, style = UkTheme.type.bodySmall, color = UkTheme.colors.inkMuted)
    }
}

@Composable
private fun WishlistRow(item: WishlistItem, onOpen: () -> Unit, onRemove: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onOpen)
            .padding(vertical = UkTheme.space.step2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        UkAsyncImage(
            cid = item.image.cid,
            contentDescription = item.image.alt ?: item.name,
            targetWidth = 48.dp,
            card = true,
            shape = RoundedCornerShape(UkTheme.radii.sm),
            modifier = Modifier.size(48.dp),
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(text = item.name, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
            Text(
                text = Money.formatNaira(item.priceKobo),
                style = UkTheme.type.price,
                color = UkTheme.colors.inkStrong,
            )
            if (!item.available) UkBadge(text = "No longer available", tone = UkBadgeTone.Neutral)
        }
        UkButton(
            text = "Remove",
            onClick = onRemove,
            tone = UkButtonTone.Ghost,
            spokenLabel = "Remove ${item.name} from saved items",
        )
    }
}
