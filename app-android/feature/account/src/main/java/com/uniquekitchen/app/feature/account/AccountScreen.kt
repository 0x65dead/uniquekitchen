package com.uniquekitchen.app.feature.account

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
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
import androidx.compose.ui.text.style.TextAlign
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
import com.uniquekitchen.app.core.designsystem.component.UkTopBar
import com.uniquekitchen.app.core.designsystem.theme.UkTheme
import com.uniquekitchen.app.LocalUkThemePreference
import com.uniquekitchen.app.core.model.SavedAddress
import com.uniquekitchen.app.core.model.Session
import com.uniquekitchen.app.core.model.WishlistItem

/**
 * The account screen, which is also the guest screen.
 *
 * A guest is not shown a wall. Guest shopping is a supported path on this
 * storefront — the cart lives in `uk_cart` and order access in `uk_orders` —
 * so the guest view explains what an account adds rather than blocking the tab.
 *
 * [Session.Unknown] renders skeletons rather than the guest view, because the
 * first frame after launch genuinely does not know yet, and flashing "Sign in"
 * at somebody who is signed in reads as having been signed out.
 */
@Composable
fun AccountScreen(
    onSignIn: () -> Unit,
    onOpenOrders: () -> Unit,
    onOpenProduct: (slug: String) -> Unit,
    onOpenKitchenDesign: () -> Unit,
    onStartShopping: () -> Unit,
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
        topBar = { UkTopBar(title = "Account") },
        snackbarHost = { SnackbarHost(snackbar) },
        containerColor = UkTheme.colors.chalk,
        modifier = modifier,
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = UkTheme.space.gutter, vertical = UkTheme.space.step2),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Appearance",
                        style = UkTheme.type.titleSmall,
                        color = UkTheme.colors.ink,
                    )
                }
                Switch(
                    checked = themePreference.darkTheme,
                    onCheckedChange = { themePreference.toggle() },
                    modifier = Modifier.semantics { contentDescription = "Toggle dark mode" },
                )
                Icon(
                    imageVector = if (themePreference.darkTheme) Icons.Default.DarkMode else Icons.Default.LightMode,
                    contentDescription = if (themePreference.darkTheme) "Dark mode enabled" else "Light mode enabled",
                    tint = UkTheme.colors.ink,
                )
            }
            Box(modifier = Modifier.weight(1f)) {
                when (val session = state.session) {
                    Session.Unknown -> Column(
                        modifier = Modifier.padding(UkTheme.space.gutter),
                        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
                    ) {
                        UkSkeletonLine(height = 64.dp)
                        repeat(4) { UkSkeletonLine(height = 48.dp) }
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
                        onOpenOrders = onOpenOrders,
                        onOpenProduct = onOpenProduct,
                        onOpenKitchenDesign = onOpenKitchenDesign,
                        onRemoveWishlist = viewModel::removeFromWishlist,
                        onSignOut = viewModel::signOut,
                    )
                }
            }
        }
    }
}

@Composable
private fun GuestView(
    kitchenDesignEnabled: Boolean,
    onSignIn: () -> Unit,
    onOpenKitchenDesign: () -> Unit,
    onStartShopping: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(UkTheme.space.gutter),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        Text(
            text = "Shop as a guest, or sign in",
            style = UkTheme.type.displaySmall,
            color = UkTheme.colors.ink,
        )
        Text(
            // Honest about both halves: the cart really does survive without
            // an account, and the thing an account adds is said plainly rather
            // than dressed up as a benefit list.
            text = "You can buy without an account — your cart stays on this device " +
                "and we email your receipt. An account keeps your order history and " +
                "addresses in one place, and works if you change phone.",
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
        if (kitchenDesignEnabled) {
            UkDivider()
            Text(
                text = "Planning a whole kitchen?",
                style = UkTheme.type.titleMedium,
                color = UkTheme.colors.ink,
            )
            Text(
                text = "Tell us about the room and our team will come back with a plan. " +
                    "No account needed.",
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

@Composable
private fun SignedInView(
    state: AccountUiState,
    userName: String,
    userEmail: String,
    initials: String,
    emailVerified: Boolean,
    wishlistEnabled: Boolean,
    kitchenDesignEnabled: Boolean,
    onOpenOrders: () -> Unit,
    onOpenProduct: (String) -> Unit,
    onOpenKitchenDesign: () -> Unit,
    onRemoveWishlist: (WishlistItem) -> Unit,
    onSignOut: () -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(UkTheme.space.gutter),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step4),
    ) {
        item(key = "identity") {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step3),
            ) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .background(UkTheme.colors.onPrimary, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = initials,
                        style = UkTheme.type.titleMedium,
                        // On the dark neutral surface, in both themes.
                        color = UkTheme.colors.onDark,
                        textAlign = TextAlign.Center,
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = userName,
                        style = UkTheme.type.titleLarge,
                        color = UkTheme.colors.ink,
                    )
                    Text(
                        text = userEmail,
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                }
            }
        }

        if (!emailVerified) {
            item(key = "verify") {
                Text(
                    text = "Your email is not confirmed yet. Check your inbox for the " +
                        "link we sent — order updates go to this address.",
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.warning,
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(UkTheme.colors.warningSoft, RoundedCornerShape(UkTheme.radii.md))
                        .padding(UkTheme.space.step3),
                )
            }
        }

        item(key = "orders-link") {
            AccountRow(label = "Your orders", detail = "Track and reorder", onClick = onOpenOrders)
        }

        if (kitchenDesignEnabled) {
            item(key = "design-link") {
                AccountRow(
                    label = "Kitchen design service",
                    detail = "Tell us about your room",
                    onClick = onOpenKitchenDesign,
                )
            }
        }

        item(key = "addresses") {
            Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                Text(
                    text = "Saved addresses",
                    style = UkTheme.type.titleMedium,
                    color = UkTheme.colors.ink,
                )
                if (state.addresses.isEmpty()) {
                    Text(
                        text = "You have no saved addresses yet. Tick \"save this address\" " +
                            "at checkout and it will appear here.",
                        style = UkTheme.type.bodySmall,
                        color = UkTheme.colors.inkMuted,
                    )
                } else {
                    state.addresses.forEach { AddressRow(it) }
                }
            }
        }

        if (wishlistEnabled) {
            item(key = "wishlist") {
                Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
                    Text(
                        text = "Saved items",
                        style = UkTheme.type.titleMedium,
                        color = UkTheme.colors.ink,
                    )
                    if (state.wishlist.isEmpty()) {
                        Text(
                            text = "Nothing saved yet.",
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.inkMuted,
                        )
                    } else {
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

        item(key = "sign-out") {
            UkButton(
                text = "Sign out",
                onClick = onSignOut,
                tone = UkButtonTone.Secondary,
                loading = state.signingOut,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun AccountRow(label: String, detail: String, onClick: () -> Unit) {
    UkCard(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(UkTheme.space.minTouchTarget)
                .padding(horizontal = UkTheme.space.step4),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(text = label, style = UkTheme.type.titleSmall, color = UkTheme.colors.ink)
                Text(
                    text = detail,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                )
            }
            Icon(
                imageVector = Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                contentDescription = null,
                tint = UkTheme.colors.inkSubtle,
            )
        }
    }
}

@Composable
private fun AddressRow(saved: SavedAddress) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(UkTheme.colors.surface, RoundedCornerShape(UkTheme.radii.md))
            .padding(UkTheme.space.step3),
        verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        ) {
            Text(
                text = saved.address.fullName,
                style = UkTheme.type.titleSmall,
                color = UkTheme.colors.ink,
            )
            if (saved.isDefault) {
                UkBadge(text = "Default", tone = UkBadgeTone.Accent)
            }
        }
        Text(
            text = saved.address.oneLine,
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.inkMuted,
        )
        Text(
            text = saved.address.phone,
            style = UkTheme.type.bodySmall,
            color = UkTheme.colors.inkMuted,
        )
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
            contentDescription = null,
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
            // The server says whether it is still published. A saved item that
            // has been unpublished is labelled rather than silently dropped.
            if (!item.available) {
                UkBadge(text = "No longer available", tone = UkBadgeTone.Neutral)
            }
        }
        UkButton(
            text = "Remove",
            onClick = onRemove,
            tone = UkButtonTone.Ghost,
            spokenLabel = "Remove ${item.name} from saved items",
        )
    }
}
