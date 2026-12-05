# Reference UX study — payment & order experience

Source: the 16 mobile screenshots supplied in `/root/unique/screenshots`. These are **reference material for information architecture and state handling only**. No branding, colour, wording, artwork or layout is copied; Unique Kitchen gets an original design system. Notes below record *what information appears, in what order, and which states exist* — the parts worth learning from.

## A. Checkout — payment method selection
Observed structure: accepted-card strip → "Add a new card" → radio list of alternatives (wallet, bank transfer, another wallet) → trust line → order financial summary → sticky bottom bar carrying the live total and the primary submit action, with an item count.

Lessons to carry over:
- Payment methods are a single-select radio list, each row = icon + name, tappable across the full row width.
- The financial summary is *above* the sticky action bar, and the bar repeats the final total so it is always visible while scrolling.
- Discounts are itemised as separate negative lines, not folded into one number.

For Unique Kitchen the method list is **driven by verified dLocal Nigeria availability and merchant configuration** — card (`CARD`), OPay Wallet (`OW`), Paga Wallet (`GW`, min ₦15,000), bank transfer (`IO`). Methods not enabled for the merchant are not rendered. Google Pay appears in the reference; per dLocal's docs Google Pay is submitted as a card payment with a Google Pay token, so it is **only** offered if explicitly enabled and implemented — never shown speculatively.

## B. Payment processing (modal)
Observed: secure/shield mark, "Payment processing", an animated progress indicator, one reassuring sentence, security marks.

Lessons: a blocking, low-information, high-reassurance moment. It must not imply success. Unique Kitchen's version says what is happening, tells the customer not to close the window, and then resolves into a real server-confirmed state.

## C. Awaiting payment (bank transfer) — the most useful reference
Observed structure, in order:
1. Status header with a clock mark: "Awaiting payment".
2. An advisory that the customer may switch payment method if they have not yet paid, with a "Change payment method" action.
3. Two reassurance lines: a confirmation email will follow once payment completes; **no charge** if payment fails, and items return to the cart.
4. **Order ID with a copy button**, and the order date.
5. Ship-to name and full address, with "Change".
6. Item count, thumbnail row, "See all items".
7. "Cancel order".
8. "Payment details" summary row with item total.

Lessons to carry over: the order identity is prominent and copyable; the customer is told exactly what happens on failure; cancelling and changing method are first-class actions in this state; the address is confirmable at a glance.

Unique Kitchen's implementation: the order number shown is always `UK-DDMMYYYY-N`. Bank-transfer account, beneficiary, reference and expiry are rendered **from the provider response only** — dLocal's Nigeria docs describe static and dynamic virtual accounts with 1- or 7-day expiry depending on provider. Nothing is hard-coded. A bounded "check payment status" action re-reads server-side state; the order is never marked paid because a customer says they transferred.

## D. Order confirmation email
Observed: subject carries the order number; a prominent "Expected by <date>"; "Order placed" line; order number; "Track parcel" and "View order" actions; then items (image, name, variant, qty, line price); payment method; financial summary.

Financial summary lines observed: Item(s) total → item discount → promotion discount → Subtotal → Shipping → Credit → **Order total**.

Unique Kitchen mirrors this hierarchy with its own line set: Subtotal → Item discounts → Promotion → Delivery → Tax (if configured) → **Total**, in ₦, with the subject line `Order UK-DDMMYYYY-N confirmed — Unique Kitchen`.

## E. Cross-cutting state inventory
The references show these distinct states, each needing its own screen treatment: awaiting payment, payment processing, payment failed/not charged, order placed, order confirmed, in delivery, delivered. Payment state and fulfilment state are tracked separately in our model; the reference conflates them in places, which we deliberately do not copy.

