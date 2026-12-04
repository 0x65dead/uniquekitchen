package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextDecoration
import com.uniquekitchen.app.core.common.Money
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * A price.
 *
 * The rules here are the anti-dark-pattern rules, enforced by the component so
 * that no screen can get them wrong individually:
 *
 *  - **A strike-through appears only when `compareAtKobo` is genuinely
 *    higher.** `Money.discountPercent` returns null for a `compareAt` that is
 *    equal, lower, or rounds to 0%, and a null discount renders no badge and no
 *    strike. A "0% off" next to an unchanged price is the kind of detail that
 *    makes a customer stop believing the other numbers.
 *
 *  - **The discount is computed from the two prices, never sent as a claim.**
 *    The server does send `discountPercent`, and it is ignored here in favour of
 *    arithmetic on the two figures being displayed, so the badge cannot disagree
 *    with the numbers beside it.
 *
 *  - **Nothing about a price animates.** No counting up, no flash on change. A
 *    price that moves draws the eye to a number the customer did not ask to
 *    have emphasised.
 *
 * For TalkBack the whole row is one node reading "₦45,000, was ₦60,000, 25
 * percent less" — three separate nodes make a screen-reader user assemble the
 * sentence themselves, and a bare "₦60,000" announced after the real price is
 * actively misleading.
 */
@Composable
fun UkPrice(
    priceKobo: Long,
    modifier: Modifier = Modifier,
    compareAtKobo: Long? = null,
    large: Boolean = false,
) {
    val discount = Money.discountPercent(priceKobo, compareAtKobo)
    val price = Money.formatNaira(priceKobo)
    val was = if (discount != null && compareAtKobo != null) Money.formatNaira(compareAtKobo) else null

    val spoken = buildString {
        append(price)
        if (was != null) append(", was $was")
        if (discount != null) append(", $discount percent less")
    }

    Row(
        modifier = modifier.clearAndSetSemantics { contentDescription = spoken },
        horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
        verticalAlignment = Alignment.Bottom,
    ) {
        Text(
            text = price,
            style = if (large) UkTheme.type.priceLarge else UkTheme.type.price,
            // The deep green, as prices are drawn throughout the owner's
            // demo video — on cards, the product page and the cart alike.
            color = UkTheme.colors.primaryInk,
        )
        if (was != null) {
            Text(
                text = was,
                style = UkTheme.type.bodySmall.copy(textDecoration = TextDecoration.LineThrough),
                color = UkTheme.colors.inkSubtle,
            )
        }
        if (discount != null) {
            UkBadge(text = "$discount% less", tone = UkBadgeTone.Accent)
        }
    }
}
