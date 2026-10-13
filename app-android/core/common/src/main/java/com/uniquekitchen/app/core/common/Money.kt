package com.uniquekitchen.app.core.common

import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale

/**
 * Money, in kobo, exactly as the server means it.
 *
 * Every amount that crosses the wire is an integer number of kobo, and it stays
 * an integer here. There is no `Double` anywhere in this file and no
 * arithmetic on naira: `₦45,000.50` is 4_500_050, and the only thing this
 * module does is decide where the comma and the point go.
 *
 * Mirrors `src/lib/money.ts`. Two behaviours are copied deliberately rather
 * than reinvented:
 *
 *  - **Whole naira drop the decimals.** Nigerian retail prices are quoted in
 *    whole naira and a trailing `.00` is visual noise. An amount with kobo
 *    keeps both digits, so nothing is ever hidden.
 *
 *  - **The locale is pinned.** `DecimalFormat` on a German handset would
 *    render 45000 as `45.000`, which reads as forty-five naira. The web app
 *    formats with `en-NG`; so does this, regardless of the device's locale.
 *
 * On the glyph: `₦` (U+20A6) is in neither shipped webfont — checked, not
 * assumed — so Android's per-glyph fallback draws it from the system face.
 * That is the same compromise the website makes, and the join is not
 * conspicuous against Figtree on the target device.
 */
object Money {

    const val CURRENCY: String = "NGN"
    const val KOBO_PER_NAIRA: Long = 100

    /** The sign itself, so no call site hard-codes a code point. */
    const val NAIRA: String = "₦"

    private val GROUPED: DecimalFormat =
        DecimalFormat("#,##0", DecimalFormatSymbols(Locale.forLanguageTag("en-NG")))

    /**
     * `₦45,000` or `₦45,000.50`.
     *
     * A negative amount is formatted as `-₦120` rather than `₦-120`: the only
     * negatives in this app are refunds and adjustments, and the sign belongs
     * in front of the whole figure where it cannot be missed.
     */
    fun formatNaira(kobo: Long): String {
        val sign = if (kobo < 0) "-" else ""
        val magnitude = if (kobo < 0) -kobo else kobo
        val naira = magnitude / KOBO_PER_NAIRA
        val remainder = (magnitude % KOBO_PER_NAIRA).toInt()
        val whole = GROUPED.format(naira)
        return if (remainder == 0) {
            "$sign$NAIRA$whole"
        } else {
            "$sign$NAIRA$whole.${remainder.toString().padStart(2, '0')}"
        }
    }

    /** Without the mark, for a column that carries the currency in its header. */
    fun formatAmount(kobo: Long): String = formatNaira(kobo).replace(NAIRA, "")

    /**
     * The discount a `compareAt` price represents, or null.
     *
     * Null — not zero — when there is nothing to show: no `compareAt`, one that
     * is not actually higher, or a rounding that lands on 0%. A "0% off" badge
     * is the kind of thing that makes a storefront feel dishonest, and the
     * caller cannot render one it was never given.
     */
    fun discountPercent(priceKobo: Long, compareAtKobo: Long?): Int? {
        if (compareAtKobo == null || compareAtKobo <= priceKobo || compareAtKobo <= 0) return null
        val percent = ((compareAtKobo - priceKobo) * 100 / compareAtKobo).toInt()
        return if (percent <= 0) null else percent
    }
}
