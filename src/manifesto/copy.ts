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
 * after the order and "must never be falsely advertised as free". That line is
 * on screen in problem 3 rather than softened away.
 */
export const OPEN = {
  brand: 'Unique Kitchen',
  line: 'Home. Living. Fashion. More.',
} as const;

/** The opening ambition, from the document's first section. */
export const AMBITION = {
  lead: 'The ambition is bigger than selling kitchen equipment.',
  tail: 'To help Nigerians discover, compare and purchase products for their everyday lives from one well-organised online destination.',
} as const;

/**
 * The document's five problems, each with the response it states. `note` is a
 * line the document is emphatic about and that an advert would quietly drop.
 */
export const PROBLEMS = [
  {
    n: 1,
    title: 'Shopping is fragmented',
    detail: 'A bed from one seller. Curtains from another. Utensils from the market. Electronics somewhere else.',
    response: 'Bring relevant home, kitchen, furniture, décor, fashion and lifestyle products together in one organised storefront.',
  },
  {
    n: 2,
    title: 'Customers are unsure whom to trust',
    detail: 'Fake sellers, misleading photos, product quality, payment security — and whether the item delivered matches what was ordered.',
    response: 'Trust must be earned through the actual buying experience, not just branding.',
  },
  {
    n: 3,
    title: 'Buyers need to understand the real cost',
    detail: 'Delivery costs can vary by location, distance, size and handling requirements.',
    response: 'Show product prices in naira and explain delivery charges honestly.',
    note: 'The delivery fee is confirmed separately after the order. It must never be falsely advertised as free.',
  },
  {
    n: 4,
    title: 'Delivery can be unpredictable',
    detail: 'Customers want to know when an order will arrive, how it will reach them, and whom to contact if something goes wrong.',
    response: 'Collect useful delivery-location details, and confirm the delivery arrangement and fee before dispatch.',
  },
  {
    n: 5,
    title: 'Creating a comfortable home can feel overwhelming',
    detail: 'People may know how they want their home to look but struggle to find suitable furniture, decorations, kitchen products and practical essentials together.',
    response: 'Kitchen concepts, measurements, made-to-fit options and furnishings suited to their space, taste and budget — where the service is available.',
  },
] as const;

/** Section 2 of the document. */
export const AUDIENCES = [
  {who: 'People setting up a new home', what: 'Find the essentials needed to make a new apartment comfortable and functional.'},
  {who: 'Families upgrading their homes', what: 'Discover better furniture, kitchen products, electronics and decorations as their needs change.'},
  {who: 'Everyday shoppers', what: 'Browse practical household items, fabrics, fashion and other lifestyle products without treating every purchase as a separate shopping mission.'},
  {who: 'People planning a bigger home project', what: 'Explore kitchen cabinets, bedroom furniture and other larger purchases, with measurements and quotations where the service is available.'},
] as const;

export const RANGE_LINE =
  'From kitchen essentials and fitted cabinets to bedroom furniture, home décor, electronics, fabrics and fashion.';

/*
 * The category count is a database fact, not a line from the document: the
 * `categories` table holds 61 rows. The film says the taxonomy is built out,
 * which is true, and does not imply all 61 are stocked — only five currently
 * hold a published product, which is part of what the caveat beat is for.
 */
export const CATEGORIES_LABEL = {count: 61, word: 'categories', foot: 'THE TAXONOMY, BUILT OUT'} as const;

/** Section 4 — what the document wants customers to think of first. */
export const VISION = {
  lead: 'A trusted starting point when Nigerians think:',
  thoughts: [
    'I am moving into a new apartment.',
    'I want to improve my kitchen.',
    'My bedroom needs a refresh.',
    'I need furniture or decorations.',
    'I want to shop for my home without the usual stress.',
  ],
} as const;

/**
 * The document's comparison table, verbatim. Left is the frustration, right is
 * the stated intended response.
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
