package com.uniquekitchen.app.core.common

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Money formatting, against the behaviour `src/lib/money.ts` defines.
 *
 * These are not style tests. The ".00" rule, the grouping separator and the
 * pinned locale are each a case where getting it wrong shows a customer a
 * different number from the one they will be charged — ₦45.000 reads as
 * forty-five naira on a device set to German, and ₦4,500,050 is a hundred times
 * ₦45,000.50 if the decimal point is dropped.
 */
class MoneyTest {

    @Test
    fun `whole naira drop the decimals`() {
        assertEquals("₦45,000", Money.formatNaira(4_500_000))
        assertEquals("₦1", Money.formatNaira(100))
        assertEquals("₦0", Money.formatNaira(0))
    }

    @Test
    fun `amounts with kobo keep both digits`() {
        assertEquals("₦45,000.50", Money.formatNaira(4_500_050))
        assertEquals("₦0.05", Money.formatNaira(5))
        assertEquals("₦0.99", Money.formatNaira(99))
        // Not "₦1.5": a trailing single digit would read as fifty kobo but
        // could just as easily be read as five.
        assertEquals("₦1.05", Money.formatNaira(105))
    }

    @Test
    fun `grouping is applied at every magnitude`() {
        assertEquals("₦999", Money.formatNaira(99_900))
        assertEquals("₦1,000", Money.formatNaira(100_000))
        assertEquals("₦10,000", Money.formatNaira(1_000_000))
        assertEquals("₦1,250,000", Money.formatNaira(125_000_000))
    }

    @Test
    fun `the sign leads the whole figure, not the digits`() {
        assertEquals("-₦120", Money.formatNaira(-12_000))
        assertEquals("-₦120.50", Money.formatNaira(-12_050))
    }

    @Test
    fun `formatAmount drops the mark and nothing else`() {
        assertEquals("45,000", Money.formatAmount(4_500_000))
        assertEquals("45,000.50", Money.formatAmount(4_500_050))
    }

    @Test
    fun `a discount is only reported when the compare price is genuinely higher`() {
        assertEquals(25, Money.discountPercent(priceKobo = 300_000, compareAtKobo = 400_000))
        assertEquals(50, Money.discountPercent(priceKobo = 100_000, compareAtKobo = 200_000))
    }

    @Test
    fun `no discount is reported where there is nothing to claim`() {
        assertNull("no compare price", Money.discountPercent(300_000, null))
        assertNull("equal prices", Money.discountPercent(300_000, 300_000))
        assertNull("compare price is lower", Money.discountPercent(400_000, 300_000))
        assertNull("compare price is zero", Money.discountPercent(400_000, 0))
        // 0.3% off rounds to 0, and "0% off" is the kind of badge that makes a
        // customer distrust every other number on the page.
        assertNull("rounds to zero", Money.discountPercent(99_700, 100_000))
    }

    @Test
    fun `discount rounds down, so the badge never overstates the saving`() {
        // 100_000 -> 66_000 is 34%; a rounding up to 35 would be a claim the
        // two prices beside it do not support.
        assertEquals(34, Money.discountPercent(priceKobo = 66_000, compareAtKobo = 100_000))
    }
}
