package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.ShoppingBag
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * The top bar.
 *
 * It sits on the brand yellow in **both** themes — the band every screen
 * in the owner's demo video wears — so every foreground here is the deep
 * green (`primaryInk`), which reads on the yellow at a comfortable
 * contrast and never flips with the theme. The cart badge is the one red
 * note, exactly as the video draws it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UkTopBar(
    title: String,
    modifier: Modifier = Modifier,
    onBack: (() -> Unit)? = null,
    /** Shown as a badge count. Null hides the cart action entirely. */
    cartItemCount: Int? = null,
    onCart: (() -> Unit)? = null,
    actions: (@Composable () -> Unit)? = null,
    /** A second line inside the band, under the title (the cart's item count, say). */
    subtitle: String? = null,
) {
    TopAppBar(
        title = {
            if (title == "Unique") {
                UkBrandLogo()
            } else {
                Column {
                    Text(
                        text = title,
                        style = UkTheme.type.titleMedium,
                        color = UkTheme.colors.primaryInk,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (subtitle != null) {
                        Text(
                            text = subtitle,
                            style = UkTheme.type.bodySmall,
                            color = UkTheme.colors.primaryInk,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        },
        navigationIcon = {
            if (onBack != null) {
                UkBarIcon(
                    icon = Icons.AutoMirrored.Rounded.ArrowBack,
                    label = "Back",
                    onClick = onBack,
                )
            }
        },
        actions = {
            actions?.invoke()
            if (onCart != null) {
                UkCartAction(count = cartItemCount ?: 0, onClick = onCart)
            }
        },
        colors = TopAppBarDefaults.topAppBarColors(
            containerColor = UkTheme.colors.brandYellow,
            titleContentColor = UkTheme.colors.primaryInk,
            navigationIconContentColor = UkTheme.colors.primaryInk,
            actionIconContentColor = UkTheme.colors.primaryInk,
        ),
        modifier = modifier,
    )
}

@Composable
private fun UkBrandLogo() {
    val logoStyle = UkTheme.type.titleMedium.copy(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 25.sp,
        lineHeight = 29.sp,
        letterSpacing = (-0.8).sp,
    )
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.semantics { contentDescription = "Unique" },
    ) {
        Text(text = "Un", style = logoStyle, color = UkTheme.colors.primaryInk, maxLines = 1)
        Box(contentAlignment = Alignment.TopCenter) {
            Text(text = "i", style = logoStyle, color = UkTheme.colors.primaryInk, maxLines = 1)
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 2.dp)
                    .size(5.dp)
                    .background(Color(0xFFFF3B30), CircleShape),
            )
        }
        Text(text = "que", style = logoStyle, color = UkTheme.colors.primaryInk, maxLines = 1)
    }
}

@Composable
fun UkBarIcon(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    IconButton(
        onClick = onClick,
        modifier = modifier
            .size(UkTheme.space.minTouchTarget)
            .semantics { contentDescription = label },
    ) {
        Icon(imageVector = icon, contentDescription = null, tint = UkTheme.colors.primaryInk)
    }
}

/**
 * The cart action, with a count that is always the server's.
 *
 * The badge is never incremented by a tap — `CartRepository` sets it from the
 * add-to-cart *response* — so a refusal leaves this number alone. The spoken
 * label says the count, because a screen-reader user cannot see the badge.
 */
@Composable
fun UkCartAction(count: Int, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val spoken = when {
        count <= 0 -> "Cart, empty"
        count == 1 -> "Cart, 1 item"
        else -> "Cart, $count items"
    }
    Box(modifier = modifier) {
        IconButton(
            onClick = onClick,
            modifier = Modifier
                .size(UkTheme.space.minTouchTarget)
                .semantics { contentDescription = spoken },
        ) {
            Icon(
                imageVector = Icons.Outlined.ShoppingBag,
                contentDescription = null,
                tint = UkTheme.colors.primaryInk,
            )
        }
        if (count > 0) {
            Text(
                // 99+ rather than a four-digit badge that would widen the bar.
                text = if (count > 99) "99+" else count.toString(),
                style = UkTheme.type.labelSmall,
                color = UkTheme.colors.onDark,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 6.dp, end = 4.dp)
                    .background(UkTheme.colors.danger, RoundedCornerShape(UkTheme.radii.pill))
                    .padding(horizontal = 5.dp, vertical = 1.dp)
                    // The count is already in the button's spoken label; a
                    // second node reading "3" after "Cart, 3 items" is noise.
                    .semantics { contentDescription = "" },
            )
        }
    }
}

/**
 * A section heading with an optional "see all".
 *
 * The action is a [UkButtonTone.Ghost] rather than a bare clickable `Text`,
 * so it has a 48dp target and a focus ring like every other control.
 */
@Composable
fun UkSectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f, fill = false)) {
            Text(
                text = title,
                style = UkTheme.type.displaySmall,
                color = UkTheme.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (subtitle != null) {
                Text(
                    text = subtitle,
                    style = UkTheme.type.bodySmall,
                    color = UkTheme.colors.inkMuted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (actionLabel != null && onAction != null) {
            UkButton(text = actionLabel, onClick = onAction, tone = UkButtonTone.Ghost)
        }
    }
}

/** A hairline, in the token colour so a divider cannot drift between screens. */
@Composable
fun UkDivider(modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(UkTheme.colors.line),
    )
}
