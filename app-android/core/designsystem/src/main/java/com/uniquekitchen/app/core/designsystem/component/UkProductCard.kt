package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * How a card may describe stock, and nothing else it may describe.
 *
 * There is no "selling fast", no "popular", no view counter. The three states
 * below are the only ones a product can be in on this storefront, and each one
 * is a fact the server stated.
 */
sealed interface UkStockLabel {
    /** Available, with nothing worth saying about the ceiling. */
    data object Available : UkStockLabel

    /**
     * Available, with a genuinely low tracked figure.
     *
     * Rendered as "2 left" in a neutral tone — never as an alarm, never with a
     * clock. Only pass this where the server gave a real `availableQuantity`;
     * a merchant who does not track stock has no ceiling to state.
     */
    data class Remaining(val count: Int) : UkStockLabel

    data object OutOfStock : UkStockLabel

    /** Made to order: there is a price, but the path is an enquiry. */
    data object QuoteOnly : UkStockLabel
}

/**
 * A product card.
 *
 * Takes primitives rather than a domain object because this module may not
 * depend on `:core:model`. That is not a workaround — it is what keeps the card
 * from growing a `soldCount` parameter later. The fields below are the complete
 * list of what a card is allowed to say.
 *
 * The anti-dark-pattern rules it enforces so that no screen can get them wrong:
 *
 *  - `compareAtKobo` goes to [UkPrice], which strikes it through **only** when
 *    it is genuinely higher and computes the percentage from the two figures
 *    being shown, so the badge cannot disagree with the numbers beside it.
 *  - [isNewArrival] and [isBestseller] render one quiet label each, where the
 *    admin set the flag, with no invented ranking language. Both set shows
 *    "New in" only: two badges on one card is decoration, not information.
 *  - There is no countdown and no sold counter, because there is no parameter
 *    for either.
 *
 * [onQuickAdd] is null whenever the server did not supply a `quickAddVariantId`
 * — an unresolved variant means the customer chooses on the product page, and
 * the control is **absent** rather than present-and-failing.
 *
 * Quick add itself is a labelled yellow pill in the card body, under the
 * price and stock lines ("Add to cart", spoken as "Add <name> to cart") —
 * the Shop flow video's card, and a labelled button a customer can read
 * rather than a "+" glyph they have to guess at.
 */
@Composable
fun UkProductCard(
    name: String,
    priceKobo: Long,
    imageCid: String?,
    imageAlt: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    compareAtKobo: Long? = null,
    stock: UkStockLabel = UkStockLabel.Available,
    isNewArrival: Boolean = false,
    isBestseller: Boolean = false,
    cardWidth: Dp = 156.dp,
    onQuickAdd: (() -> Unit)? = null,
    quickAddLoading: Boolean = false,
) {
    UkCard(modifier = modifier, onClick = onClick) {
        Column(verticalArrangement = Arrangement.spacedBy(UkTheme.space.step2)) {
            Box {
                UkAsyncImage(
                    cid = imageCid,
                    // Null: the product name is the next thing read out, and
                    // announcing it twice is worse than announcing it once.
                    contentDescription = null,
                    targetWidth = cardWidth,
                    card = true,
                    shape = RoundedCornerShape(
                        topStart = UkTheme.radii.md,
                        topEnd = UkTheme.radii.md,
                        bottomStart = 0.dp,
                        bottomEnd = 0.dp,
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        // 1:1 across the whole grid. A mixed catalogue with
                        // mixed ratios looks like a ransom note, and a fixed
                        // ratio is what lets the skeleton reserve the right
                        // height.
                        .aspectRatio(1f)
                        // Dim only the image area. The stock label, name and
                        // price remain at full opacity for readable contrast.
                        .alpha(if (stock == UkStockLabel.OutOfStock) 0.55f else 1f),
                )

                // One label, at most. Positioned over the image's top-left so
                // it never reflows the text block beneath.
                val flag = when {
                    isNewArrival -> "New in"
                    isBestseller -> "Bestseller"
                    else -> null
                }
                if (flag != null) {
                    UkBadge(
                        text = flag,
                        tone = UkBadgeTone.Accent,
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(UkTheme.space.step2),
                    )
                }
            }

            Column(
                modifier = Modifier.padding(
                    start = UkTheme.space.step3,
                    end = UkTheme.space.step3,
                    bottom = UkTheme.space.step3,
                ),
                verticalArrangement = Arrangement.spacedBy(UkTheme.space.step1),
            ) {
                Text(
                    text = name,
                    style = UkTheme.type.titleSmall,
                    color = UkTheme.colors.ink,
                    // Two lines, and the skeleton reserves two, so a one-line
                    // title does not pull the price up and shift the grid.
                    maxLines = 2,
                    minLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )

                UkPrice(priceKobo = priceKobo, compareAtKobo = compareAtKobo)

                UkStockLine(stock)

                if (onQuickAdd != null) {
                    Button(
                        onClick = onQuickAdd,
                        enabled = !quickAddLoading,
                        shape = RoundedCornerShape(UkTheme.radii.pill),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = UkTheme.colors.brandYellow,
                            contentColor = UkTheme.colors.onBrandYellow,
                            disabledContainerColor = UkTheme.colors.surfaceSunken,
                            disabledContentColor = UkTheme.colors.inkSubtle,
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = UkTheme.space.step2)
                            .defaultMinSize(minHeight = UkTheme.space.minTouchTarget)
                            // The product name is in the spoken label
                            // because a screen reader lands on this button
                            // out of context; the visible label stays the
                            // short "Add to cart".
                            .semantics { contentDescription = "Add $name to cart" },
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(UkTheme.space.step2),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (quickAddLoading) {
                                CircularProgressIndicator(
                                    strokeWidth = 2.dp,
                                    color = UkTheme.colors.onBrandYellow,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                            Text(text = "Add to cart", style = UkTheme.type.titleSmall)
                        }
                    }
                }
            }
        }
    }
}

/**
 * The stock line.
 *
 * "2 left" is stated plainly in the neutral tone. It is deliberately not
 * `Warning`: amber on a quantity is an alarm, and the figure is information
 * the customer asked for by looking at the product, not a reason to hurry.
 */
@Composable
fun UkStockLine(stock: UkStockLabel, modifier: Modifier = Modifier) {
    val (text, tone) = when (stock) {
        UkStockLabel.Available -> return
        is UkStockLabel.Remaining -> {
            val unit = if (stock.count == 1) "1 left" else "${stock.count} left"
            unit to UkBadgeTone.Neutral
        }
        UkStockLabel.OutOfStock -> "Out of stock" to UkBadgeTone.Neutral
        UkStockLabel.QuoteOnly -> "Made to order" to UkBadgeTone.Info
    }
    UkBadge(text = text, tone = tone, modifier = modifier)
}

/**
 * A round icon button with a 48dp touch target and a spoken label.
 *
 * The paint is 36dp so it sits comfortably on a card corner; the target is the
 * full 48dp, which is the rule everything tappable in this app follows.
 */
@Composable
fun UkIconButton(
    icon: ImageVector,
    spokenLabel: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    loading: Boolean = false,
    enabled: Boolean = true,
) {
    FilledIconButton(
        onClick = onClick,
        enabled = enabled && !loading,
        shape = RoundedCornerShape(UkTheme.radii.pill),
        colors = IconButtonDefaults.filledIconButtonColors(
            containerColor = UkTheme.colors.onPrimary,
            contentColor = UkTheme.colors.onDark,
            disabledContainerColor = UkTheme.colors.surfaceSunken,
            disabledContentColor = UkTheme.colors.inkSubtle,
        ),
        modifier = modifier
            .size(UkTheme.space.minTouchTarget)
            .semantics { contentDescription = spokenLabel },
    ) {
        if (loading) {
            CircularProgressIndicator(
                strokeWidth = 2.dp,
                color = UkTheme.colors.onDark,
                modifier = Modifier.size(16.dp),
            )
        } else {
            Icon(imageVector = icon, contentDescription = null, modifier = Modifier.size(20.dp))
        }
    }
}
