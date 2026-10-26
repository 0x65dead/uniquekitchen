package com.uniquekitchen.app.core.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Photo
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ProvidableCompositionLocal
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import com.uniquekitchen.app.core.designsystem.theme.LocalUkReducedMotion
import com.uniquekitchen.app.core.designsystem.theme.UkTheme

/**
 * Turns a media CID into a sized URL, or returns null.
 *
 * A function rather than a config object because this module may not depend on
 * `:core:model`, where `MediaConfig` lives — the design system is deliberately
 * ignorant of the domain. `:app` provides the real implementation, which is
 * `MediaUrls.url(config.media, …)`; the default returns null, so a preview or a
 * screenshot test draws placeholders without needing a gateway.
 *
 * The `targetPx` argument is why this is a function and not a base URL: the app
 * asks for the width a card actually occupies, so a 156dp rail card fetches
 * ~480px rather than the 291 KB source. See `src/lib/media.ts`.
 */
fun interface UkImageResolver {
    fun resolve(cid: String?, targetPx: Int, card: Boolean): String?
}

val LocalUkImageResolver: ProvidableCompositionLocal<UkImageResolver> =
    staticCompositionLocalOf { UkImageResolver { _, _, _ -> null } }

/**
 * A product image.
 *
 * Three behaviours worth stating:
 *
 *  - **It reserves its space before it loads.** The caller gives it a size or an
 *    aspect ratio and the placeholder fills exactly that, so nothing shifts
 *    when the bytes land. This is the same rule the skeletons follow and the
 *    reason they take the real component's dimensions.
 *
 *  - **A missing image is a designed state, not a broken one.** The seeded
 *    catalogue has products with no photo, and no media gateway is configured
 *    in some deployments. Either way the result is a quiet tinted panel with a
 *    photo glyph — not a grey box, not a crash, not a stretched 1px GIF.
 *
 *  - **The crossfade respects the system animator scale.** With animations
 *    turned off the image simply appears.
 *
 * [contentDescription] is the alt text. Pass null for a decorative image and
 * the node is hidden from TalkBack entirely, which is correct for a photo whose
 * product name is already read out beside it.
 */
@Composable
fun UkAsyncImage(
    cid: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    /**
     * The width this image will occupy. Used to pick a rung of the server's
     * ladder; it is not a layout instruction.
     */
    targetWidth: Dp = 320.dp,
    card: Boolean = false,
    shape: Shape? = null,
    contentScale: ContentScale = ContentScale.Crop,
    /**
     * Optional content for a caller-specific missing/failed-image state.
     * Receives the already-shaped modifier and description. Null preserves the
     * standard photo placeholder for every existing caller.
     */
    fallback: (@Composable (Modifier, String?) -> Unit)? = null,
) {
    val resolver = LocalUkImageResolver.current
    val density = LocalDensity.current
    val reducedMotion = LocalUkReducedMotion.current

    val targetPx = remember(targetWidth, density) {
        with(density) { targetWidth.roundToPx() }
    }
    val url = remember(cid, targetPx, card, resolver) { resolver.resolve(cid, targetPx, card) }

    // A failed load falls back to the same panel a missing CID gets. A broken
    // image icon tells the customer about our infrastructure, which is not
    // information they can use.
    var failed by remember(url) { mutableStateOf(false) }

    val shaped = if (shape == null) modifier else modifier.clip(shape)

    if (url == null || failed) {
        if (fallback != null) {
            fallback(shaped, contentDescription)
        } else {
            UkImagePlaceholder(
                modifier = shaped,
                contentDescription = contentDescription,
            )
        }
        return
    }

    AsyncImage(
        model = ImageRequest.Builder(LocalContext.current)
            .data(url)
            .crossfade(if (reducedMotion) 0 else UkTheme.duration(UkTheme.motion.base))
            .build(),
        contentDescription = contentDescription,
        contentScale = contentScale,
        onError = { failed = true },
        modifier = shaped.background(UkTheme.colors.surfaceSunken),
    )
}

/** The no-image panel, which is also the failed-load panel. */
@Composable
fun UkImagePlaceholder(
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
) {
    Box(
        modifier = modifier
            .background(UkTheme.colors.surfaceSunken)
            .then(
                // With no description this is furniture: hide it rather than
                // announce "image" to somebody who has been told nothing.
                if (contentDescription == null) Modifier.clearAndSetSemantics {} else Modifier,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Outlined.Photo,
            contentDescription = contentDescription,
            tint = UkTheme.colors.lineStrong,
            modifier = Modifier.size(28.dp),
        )
    }
}
