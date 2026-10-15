/*
 * "Home. Living. Fashion. More." — every word quoted from the Unique Kitchen
 * positioning document.
 *
 * Two editorial decisions worth recording:
 *
 * 1. The source paste carried artifacts from wherever it was copied — page
 *    titles ("Massachusetts – Building Permits…", "Luxury Lagos Apartment…"),
 *    image alt-text ("Supply Master, Accra, Ghana", "Customized Kitchen Wooden
 *    Furniture | LovelyHome"), citation stubs ("Nairametrics +2", "DHL +1") and
 *    a stray "10". None of it is brand copy and none of it is in this film.
 *
 * 2. The document's own caution is in the film rather than quietly dropped:
 *    "These are the promises Unique Kitchen should build and consistently
 *    deliver, not claims that every operational capability is already perfect."
 *    A positioning film that presents intentions as accomplishments would be
 *    the exact thing that document warns against — so the caveat is a beat.
 *
 * The document is also explicit that the delivery fee is confirmed separately
 * after the order and "must never be falsely advertised as free". Nothing here
 * says or implies free delivery.
 */
export const OPEN = {
  brand: 'Unique Kitchen',
  line: 'Home. Living. Fashion. More.',
} as const;

/** The fragmentation problem, in the document's own example. */
export const PROBLEM = [
  'A bed from one seller.',
  'Curtains from another.',
  'Utensils from the market.',
  'Electronics somewhere else.',
] as const;

/**
 * The document's own comparison table, verbatim. Left is the frustration,
 * right is the stated intended response.
 */
export const PAIRS = [
  {bad: 'Searching across scattered sellers', good: 'One organised destination'},
  {bad: 'Unclear or incomplete product details', good: 'Better product information and imagery'},
  {bad: 'Uncertainty about total cost', good: 'Clear naira prices and honest delivery terms'},
  {bad: 'Confusing mobile shopping', good: 'A fast, polished, mobile-first experience'},
  {bad: 'Difficulty furnishing a whole space', good: 'Connected home, kitchen, living and décor discovery'},
  {bad: 'Uncertainty after placing an order', good: 'Clear order information, updates and support'},
] as const;

export const CAVEAT = {
  lead: 'These are promises to build and deliver.',
  tail: 'Not claims that everything is already perfect.',
} as const;

export const PROMISE = 'Make it easier to create a home that feels like you.';
export const SIGNOFF = 'Make yourself at home.';
