package com.uniquekitchen.app.feature.design

/**
 * The questionnaire's options, mirrored from `src/lib/kitchen.ts`.
 *
 * **These values are a contract and they are duplicated, which is a known
 * coupling.** `kitchenEnquirySchema` validates `layout`, `style`, `material`
 * and `timeline` against zod enums, so a value this file invents is a 400 the
 * customer cannot fix. There is no endpoint that lists them — `GET /config`
 * carries capabilities and Nigerian states but not these — so they are
 * transcribed, and the labels and hints are copied verbatim rather than
 * rewritten so the app and the website ask the same question in the same words.
 *
 * Recorded in `BACKEND_GAP.md`: adding these lists to `/config` would remove
 * the duplication. Until then the server's refusal is the backstop, and the
 * refusal is shown with the server's own wording.
 */
internal data class KitchenChoice(
    val value: String,
    val label: String,
    /** One line under the label. Describes the option; never sells it. */
    val hint: String,
)

internal val LayoutChoices = listOf(
    KitchenChoice("STRAIGHT", "Straight run", "One wall of units."),
    KitchenChoice("L_SHAPE", "L-shaped", "Two walls meeting at a corner."),
    KitchenChoice("U_SHAPE", "U-shaped", "Three walls, the most worktop."),
    KitchenChoice("ISLAND", "With an island", "A free-standing block in the middle."),
    KitchenChoice("GALLEY", "Galley", "Two facing runs with a walkway between."),
    KitchenChoice("CUSTOM", "Something else", "Describe it lower down."),
)

internal val StyleChoices = listOf(
    KitchenChoice("MODERN", "Modern", "Flat doors, slim or hidden handles."),
    KitchenChoice("CLASSIC", "Classic", "Panelled doors, traditional detail."),
    KitchenChoice("LUXURY", "Luxury", "Statement finishes, heavier detailing."),
    KitchenChoice("MINIMAL", "Minimal", "Plain fronts, as little on show as possible."),
    KitchenChoice("RUSTIC", "Rustic", "Warm timber, a hand-made feel."),
    KitchenChoice("CUSTOM", "Not sure yet", "Our designer can suggest options."),
)

internal val MaterialChoices = listOf(
    KitchenChoice("MDF_GLOSS", "MDF, gloss", "Reflective, wipes clean."),
    KitchenChoice("MDF_MATTE", "MDF, matte", "Flat finish, hides fingerprints."),
    KitchenChoice("SOLID_WOOD", "Solid wood", "Natural grain throughout."),
    KitchenChoice("PLYWOOD", "Plywood", "Layered timber, visible edge."),
    KitchenChoice("ACRYLIC", "Acrylic", "High shine, seamless fronts."),
    KitchenChoice("LAMINATE", "Laminate", "Printed surface over board."),
    KitchenChoice("UNDECIDED", "I would like advice", "We will talk it through."),
)

internal val TimelineChoices = listOf(
    KitchenChoice("ASAP", "As soon as possible", ""),
    KitchenChoice("ONE_TO_THREE_MONTHS", "In 1 to 3 months", ""),
    KitchenChoice("THREE_TO_SIX_MONTHS", "In 3 to 6 months", ""),
    KitchenChoice("PLANNING", "Just planning for now", ""),
)

/**
 * Appliances the design has to leave space for.
 *
 * Free strings on the server rather than an enum, so this list is a
 * convenience and not a constraint — anything else goes in the notes. Each is
 * inside the schema's 60-character limit.
 */
internal val ApplianceChoices = listOf(
    "Oven",
    "Hob",
    "Extractor hood",
    "Fridge or freezer",
    "Microwave",
    "Dishwasher",
    "Washing machine",
    "Water dispenser",
)

/**
 * Read a measurement or an amount as typed.
 *
 * Commas and spaces are stripped, because "2,000,000" and "3 200" are how
 * these numbers are actually written and rejecting them would be pedantry.
 * Mirrors `parseAmount` in `src/lib/kitchen.ts`, including returning a distinct
 * [Invalid] so the field can be given a sentence rather than Zod's "expected
 * number, received nan".
 */
internal sealed interface AmountInput {
    data object Blank : AmountInput
    data object Invalid : AmountInput
    data class Value(val amount: Int) : AmountInput
}

internal fun parseAmount(raw: String): AmountInput {
    val digits = raw.trim().replace(Regex("[\\s,]"), "")
    if (digits.isEmpty()) return AmountInput.Blank
    if (!digits.all { it.isDigit() }) return AmountInput.Invalid
    val value = digits.toIntOrNull() ?: return AmountInput.Invalid
    return AmountInput.Value(value)
}
