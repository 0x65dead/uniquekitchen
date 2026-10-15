/*
 * Campaign copy, with provenance.
 *
 *   BRIEF   written in the campaign brief by the client — the voice-over
 *           script and the campaign line are theirs, quoted verbatim.
 *   SITE    the storefront's own words.
 *   DATA    read from the live database.
 *
 * Nothing here is a claim I invented. The products, prices and categories all
 * come from products.generated.ts, which is generated from the catalogue.
 */
export const CAMPAIGN = {
  title: 'A Home That Feels Like You',
  line: 'Make yourself at home.',
  brand: 'Unique Kitchen',
  cta: 'Explore the collection',
  /*
   * The verified production URL, from APP_URL in the app's own configuration.
   * Not a guess and not a staging host — though it is a vercel.app address,
   * and a custom domain would serve the brand better on an end card.
   */
  url: 'uniquekitchen-six.vercel.app',
  origins: {
    line: 'BRIEF',
    cta: 'BRIEF — "Explore the collection", chosen over "Shop now" because every published product currently has zero sellable stock',
    url: 'DATA — APP_URL in .env.local',
    voiceOver: 'BRIEF — all six voice-over lines are quoted verbatim from the campaign brief',
  },
} as const;

/** Scene 3's framing line, from the storefront's own subhead. */
export const SITE_SUBHEAD = 'Priced in naira, delivered across Nigeria.';
