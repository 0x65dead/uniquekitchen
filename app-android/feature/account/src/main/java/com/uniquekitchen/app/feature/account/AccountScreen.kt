package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.QuestionAnswer
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material.icons.filled.TrackChanges
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.component.UkAsyncImage
import com.uniquekitchen.app.core.designsystem.component.UkBadge
import com.uniquekitchen.app.core.designsystem.component.UkBadgeTone
import com.uniquekitchen.app.core.designsystem.component.UkButton
import com.uniquekitchen.app.core.designsystem.component.UkButtonTone
import com.uniquekitchen.app.core.designsystem.component.UkCard
import com.uniquekitchen.app.core.designsystem.component.UkDivider
import com.uniquekitchen.app.core.designsystem.component.UkSkeletonLine
import com.uniquekitchen.app.core.designsystem.theme.LocalUkThemePreference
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
    onOpenKitchenDesign: () -> Unit,
    onStartShopping: () -> Unit,
    onManageAddressesClick: () -> Unit,
    onPasswordResetClick: () -> Unit,
    onHelpClick: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: AccountViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val themePreference = LocalUkThemePreference.current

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
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step1),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.End,
            ) {
                Text(
                    text = "Appearance",
                    style = UkTheme.type.label,
                    color = UkTheme.colors.inkMuted,
                )
                Spacer(Modifier.width(UkTheme.space.step2))
                Switch(
                    checked = themePreference.darkTheme,
                    onCheckedChange = { themePreference.toggle() },
                    modifier = Modifier.semantics { contentDescription = "Toggle dark mode" },
                )
                Spacer(Modifier.width(UkTheme.space.step1))
                Icon(
                    imageVector = if (themePreference.darkTheme) Icons.Default.DarkMode else Icons.Default.LightMode,
                    contentDescription = if (themePreference.darkTheme) "Dark mode enabled" else "Light mode enabled",
                    tint = UkTheme.colors.ink,
                    modifier = Modifier.size(18.dp),
                )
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
                        kitchenDesignEnabled = viewModel.kitchenDesignEnabled,
                        onSignIn = onSignIn,
                        onOpenKitchenDesign = onOpenKitchenDesign,
                        onStartShopping = onStartShopping,
                    )

                    is Session.SignedIn -> SignedInView(
                        state = state,
                        userName = session.user.fullName,
                        userEmail = session.user.email,
                        initials = session.user.initials,
                        emailVerified = session.user.emailVerified,
                        wishlistEnabled = viewModel.wishlistEnabled,
                        kitchenDesignEnabled = viewModel.kitchenDesignEnabled,
                        onSignIn = onSignIn,
                        onStartShopping = onStartShopping,
                        onOpenOrders = onOpenOrders,
                        onOpenProduct = onOpenProduct,
                        onOpenKitchenDesign = onOpenKitchenDesign,
                        onManageAddressesClick = onManageAddressesClick,
                        onPasswordResetClick = onPasswordResetClick,
                        onHelpClick = onHelpClick,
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
        Text("Password & security", style = UkTheme.type.displaySmall, color = UkTheme.colors.ink)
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
    kitchenDesignEnabled: Boolean,
    onSignIn: () -> Unit,
    onOpenKitchenDesign: () -> Unit,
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
        if (kitchenDesignEnabled) {
            item {
                UkCard(modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier.padding(UkTheme.space.step4),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        Text("Planning a whole kitchen?", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                        Text(
                            "Tell us about the room and our team will come back with a plan. No account needed.",
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.inkMuted,
                        )
                        UkButton(
                            text = "Start a kitchen enquiry",
                            onClick = onOpenKitchenDesign,
                            tone = UkButtonTone.Secondary,
                        )
                    }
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
    kitchenDesignEnabled: Boolean,
    onSignIn: () -> Unit,
    onStartShopping: () -> Unit,
    onOpenOrders: () -> Unit,
    onOpenProduct: (String) -> Unit,
    onOpenKitchenDesign: () -> Unit,
    onManageAddressesClick: () -> Unit,
    onPasswordResetClick: () -> Unit,
    onHelpClick: () -> Unit,
    onRemoveWishlist: (WishlistItem) -> Unit,
    onSignOut: () -> Unit,
) {
    val defaultAddress = state.addresses.firstOrNull { it.isDefault } ?: state.addresses.firstOrNull()

    LazyColumn(
        contentPadding = PaddingValues(
            start = UkTheme.space.gutter,
            end = UkTheme.space.gutter,
            top = UkTheme.space.step2,
            bottom = UkTheme.space.step6,
        ),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        item(key = "profile-header") {
            UkCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(UkTheme.space.step4),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(58.dp)
                                .background(UkTheme.colors.brassSoft, CircleShape)
                                .border(1.dp, UkTheme.colors.brass, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = initials,
                                style = UkTheme.type.titleLarge,
                                color = UkTheme.colors.brassInk,
                                textAlign = TextAlign.Center,
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text("MY ACCOUNT", style = UkTheme.type.eyebrow, color = UkTheme.colors.brassInk)
                            Text(
                                text = "Welcome, $userName",
                                style = UkTheme.type.displaySmall,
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
                                color = if (emailVerified) UkTheme.colors.brassInk else UkTheme.colors.warning,
                            )
                        }
                    }

                    UkButton(
                        text = "Account menu",
                        onClick = onOpenOrders,
                        tone = UkButtonTone.Secondary,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                        SummaryTile(
                            icon = Icons.Default.ShoppingBag,
                            value = state.orderCount.toString(),
                            label = "Orders",
                            modifier = Modifier.weight(1f),
                            onClick = onOpenOrders,
                        )
                        SummaryTile(
                            icon = Icons.Default.FavoriteBorder,
                            value = if (wishlistEnabled) state.wishlist.size.toString() else "—",
                            label = "Wishlist",
                            modifier = Modifier.weight(1f),
                            onClick = { if (wishlistEnabled && state.wishlist.isNotEmpty()) onOpenProduct(state.wishlist.first().slug) else onStartShopping() },
                        )
                        SummaryTile(
                            icon = Icons.Default.LocationOn,
                            value = state.addressCount.toString(),
                            label = "Addresses",
                            modifier = Modifier.weight(1f),
                            onClick = onManageAddressesClick,
                        )
                        SummaryTile(
                            icon = Icons.Default.LocalShipping,
                            value = "Track",
                            label = "Order status",
                            modifier = Modifier.weight(1f),
                            onClick = onOpenOrders,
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

        item(key = "profile-actions") {
            UkCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.padding(horizontal = UkTheme.space.step4, vertical = UkTheme.space.step3),
                    verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                ) {
                    Text("Profile & sign-in", style = UkTheme.type.titleMedium, color = UkTheme.colors.ink)
                    Row(horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                        ProfileDatum("NAME", userName, Modifier.weight(1f))
                        ProfileDatum("EMAIL", userEmail, Modifier.weight(1.25f))
                        ProfileDatum("PHONE", state.user?.phone?.takeIf { it.isNotBlank() } ?: "Not provided", Modifier.weight(1f))
                    }
                    UkDivider()
                    AccountActionRow(
                        icon = Icons.Default.ShoppingBag,
                        title = "My orders",
                        subtitle = "Track and review every order",
                        onClick = onOpenOrders,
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
                    UkDivider()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(UkTheme.radii.md))
                            .clickable(onClick = onSignOut)
                            .heightIn(min = UkTheme.space.minTouchTarget)
                            .padding(vertical = UkTheme.space.step2),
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
                            Text("Sign out", style = UkTheme.type.titleSmall, color = UkTheme.colors.danger)
                            Text(
                                if (state.signingOut) "Signing out…" else "End this session on this device",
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

                    if (kitchenDesignEnabled) {
                        UkDivider()
                        AccountActionRow(
                            icon = Icons.Default.Home,
                            title = "Kitchen design service",
                            subtitle = "Tell us about your room",
                            onClick = onOpenKitchenDesign,
                        )
                    }
                }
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
private fun SummaryTile(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    value: String,
    label: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Column(
        modifier = modifier
            .heightIn(min = 78.dp)
            .clip(RoundedCornerShape(UkTheme.radii.md))
            .background(UkTheme.colors.surfaceSunken)
            .border(1.dp, UkTheme.colors.lineStrong, RoundedCornerShape(UkTheme.radii.md))
            .clickable(onClick = onClick)
            .padding(horizontal = UkTheme.space.step1, vertical = UkTheme.space.step2),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
    ) {
        Icon(icon, contentDescription = null, tint = UkTheme.colors.ink, modifier = Modifier.size(18.dp))
        Text(value, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink, maxLines = 1)
        Text(
            label,
            style = UkTheme.type.labelSmall,
            color = UkTheme.colors.inkMuted,
            maxLines = 1,
            textAlign = TextAlign.Center,
            overflow = TextOverflow.Ellipsis,
        )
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
            .clip(RoundedCornerShape(UkTheme.radii.md))
            .clickable(onClick = onClick)
            .heightIn(min = UkTheme.space.minTouchTarget)
            .padding(vertical = UkTheme.space.step2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
    ) {
        Box(
            modifier = Modifier.size(36.dp).background(UkTheme.colors.surfaceSunken, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = UkTheme.colors.inkMuted, modifier = Modifier.size(18.dp))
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
