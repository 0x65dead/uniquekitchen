/*
 * Film two's words.
 *
 * Film one could only say what the product already said. This one was asked to
 * speak in my own voice, so the register here is mine — but the facts are not
 * invented, and each line below records where it comes from:
 *
 *   MINE   written for this film
 *   THEIRS the product's own wording
 *   DATA   a fact read out of the live database
 *
 * The one number taken on trust is "eight questions": that is the app's own
 * prompt in src/app/page.tsx. I could not find a step count in
 * src/server/kitchen.ts to verify it independently, so it is THEIRS, not mine.
 */
export const C2 = {
  claim: {a: 'ADJECTIVES', b: 'ARE CHEAP.', origin: 'MINE'},
  pivot: {a: 'SO:', b: 'NUMBERS.', origin: 'MINE'},

  rangeFrom: 200,
  rangeTo: 135000,
  rangeUnit: 'NAIRA',
  rangeFoot: 'PUBLISHED PRICE RANGE · OCT 2026',
  rangeOrigin: 'DATA — min/max price_kobo of PUBLISHED products (200 / 135,000)',

  breadthNumber: 61,
  breadthWord: 'CATEGORIES',
  breadthFoot: 'THE TAXONOMY, BUILT OUT',
  breadthOrigin: 'DATA — count of the categories table',

  span: {a: 'FROM 200-NAIRA BABY WEAR', b: 'TO A FITTED KITCHEN.', origin: 'MINE, from DATA — cheapest published product is "Babys Wear" at 200; "Fitted Kitchens" is a real category'},
  eight: {a: 'EIGHT QUESTIONS.', b: 'THEN A KITCHEN.', origin: 'THEIRS — "Start with eight short questions", compressed'},
  where: {a: 'PRICED IN NAIRA.', b: 'DELIVERED ACROSS NIGERIA.', origin: 'THEIRS — marketplace subhead, verbatim clause'},
  argument: {
    a: 'A kitchen is a room you use every day.',
    b: "That's the whole argument.",
    origin: 'MINE',
  },
  wordmark: 'Unique Kitchen',
} as const;
