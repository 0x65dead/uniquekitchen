/*
 * GENERATED from the live database — the six PUBLISHED products, with their
 * real prices, categories and the image actually linked to each one through
 * product_media. Nothing here is chosen for looks; it is the catalogue.
 *
 * Refresh (read-only, no credentials in this project):
 *   psql -d uniquekitchen -c "select p.slug, p.name, p.price_kobo/100, ma.cid
 *     from products p
 *     join product_media pm on pm.product_id = p.id
 *     join media_assets ma on ma.id = pm.media_id
 *     where p.status = 'PUBLISHED'"
 * then download each cid from the Pinata gateway into public/campaign/products/.
 *
 * STOCK: at capture time every one of these had inventory.quantity = 0. The
 * film therefore never implies availability, and the call to action is
 * "Explore the collection" rather than "Shop now".
 */

export interface CampaignProduct {
  readonly slug: string;
  readonly name: string;
  readonly naira: number;
  readonly category: string;
  readonly image: string;
  readonly cid: string;
  /** Landscape sources letterbox; portrait and square ones fill. */
  readonly fit: 'cover' | 'contain';
  /** width / height of the staged file, so the card can size to the image. */
  readonly aspect: number;
}

export const PRODUCTS: readonly CampaignProduct[] = [
  {
    slug: "big-dinner-cooler",
    name: "Big Dinner cooler",
    naira: 135000,
    category: "Dining",
    image: "campaign/products/big-dinner-cooler.jpg",
    cid: "bafkreif64ry7ug2vzdgwrxzrggsf7nfcurwcn27mz33c3kkdenylcfk3jy",
    fit: "contain",
    aspect: 2.6009,
  },
  {
    slug: "9l-electric-oven",
    name: "9L Electric Oven",
    naira: 27000,
    category: "Bakeware",
    image: "campaign/products/9l-electric-oven.jpg",
    cid: "bafkreifmb2lfbgt6ztaqk4st7vj2slrl7gqgbhmfz6dtxtfj7zu26tq3cq",
    fit: "contain",
    aspect: 1.3882,
  },
  {
    slug: "wall-quranic-frame",
    name: "Wall Quranic frame",
    naira: 8000,
    category: "Home & Living",
    image: "campaign/products/wall-quranic-frame.jpg",
    cid: "bafkreihgpxk4r5xmhy5alc642q7y2pomzy7bwdytdjf7wteim6azbp42y4",
    fit: "contain",
    aspect: 1.7792,
  },
  {
    slug: "stainless-necklace",
    name: "Stainless Necklace",
    naira: 6000,
    category: "Women's Fashion",
    image: "campaign/products/stainless-necklace.jpg",
    cid: "bafkreicccv2vy2fobvoc3xrvxvgubiw2dwgzt4ek4zvio73fu7m2bmpqv4",
    fit: "cover",
    aspect: 0.75,
  },
  {
    slug: "material-lace-beautiful-colour",
    name: "Material lace Beautiful colour",
    naira: 2100,
    category: "Ready-to-wear",
    image: "campaign/products/material-lace-beautiful-colour.jpg",
    cid: "bafkreienu4aopfxckl5s5nisamlhl7irl4fryhruj6oriml2fktyl754km",
    fit: "cover",
    aspect: 0.45,
  },
  {
    slug: "babys-wear",
    name: "Babys Wear",
    naira: 200,
    category: "Ready-to-wear",
    image: "campaign/products/babys-wear.jpg",
    cid: "bafkreic3mytf6mpz5tct2fj2ligb4nbj6xbcn2gnty2xzlfcsctx3c4ywm",
    fit: "cover",
    aspect: 1.094,
  },
];
