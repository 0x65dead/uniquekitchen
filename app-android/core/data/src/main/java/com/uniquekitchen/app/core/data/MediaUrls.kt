package com.uniquekitchen.app.core.data

import com.uniquekitchen.app.core.model.MediaConfig
import com.uniquekitchen.app.core.model.UkImage

/**
 * A CID plus a width, turned into a gateway URL.
 *
 * The app is sent CIDs rather than URLs so it can ask for the width a card
 * actually occupies — a 156dp rail card on a 3× screen wants 480px, not the
 * 291 KB source. Mirrors `publicImageUrl` in `src/lib/media.ts`, including the
 * detail that `img-quality` is sent only alongside a width, because that is
 * what the gateway's measurements were taken with.
 *
 * Returns null — rather than a broken URL — when there is no gateway or no
 * CID. Every call site has to handle a missing image anyway: the seeded
 * catalogue has products without one.
 */
object MediaUrls {

    /**
     * The smallest rung that is at least [targetPx].
     *
     * Rounding *up* matters: a 400px request served from the 320 rung is
     * visibly soft on a product photo, and the next rung up costs a few
     * kilobytes. Past the top rung the top rung is used, which is the gateway's
     * own behaviour — beyond the source width it returns the original.
     */
    fun rung(widths: List<Int>, targetPx: Int): Int? {
        if (widths.isEmpty()) return null
        return widths.sorted().firstOrNull { it >= targetPx } ?: widths.max()
    }

    fun url(config: MediaConfig, cid: String?, targetPx: Int, card: Boolean = false): String? {
        val base = config.baseUrl?.trimEnd('/') ?: return null
        if (cid.isNullOrBlank()) return null
        val ladder = if (card) config.cardWidths else config.widths
        val width = rung(ladder, targetPx)
        val path = "$base/$cid"
        return if (width == null) {
            path
        } else {
            "$path?${config.widthParam}=$width&${config.qualityParam}=${config.quality}"
        }
    }

    fun url(config: MediaConfig, image: UkImage, targetPx: Int, card: Boolean = false): String? =
        url(config, image.cid, targetPx, card)
}
