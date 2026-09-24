/**
 * Sample catalogue for local development and demos.
 *
 * This is DEV DATA. It exists so a freshly migrated database has something
 * real to browse, search, filter and add to a cart — nothing here is fixed
 * business content, and an operator replaces it through the admin.
 *
 * Two deliberate omissions:
 *
 *   - No image CIDs. Media lives on Pinata, and inventing a CID would put a
 *     broken gateway URL in front of every product. With no CID the catalogue
 *     renders its tinted placeholder, which is the truth: no image uploaded.
 *   - No orders, payments or reviews. Those carry money and identity; seeding
 *     them would put figures on an admin dashboard that never happened.
 *
 * Prices are whole naira and converted to kobo by the runner.
 */

export interface SeedVariant {
  sku: string;
  name: string;
  options: Record<string, string>;
  /** Whole naira. Omitted means the variant inherits the product price. */
  naira?: number;
  stock: number;
}

export interface SeedProduct {
  sku: string;
  name: string;
  slug: string;
  /** Slug of the category in CATEGORY_TAXONOMY this product sits in. */
  category: string;
  description: string;
  /** Whole naira. */
  naira: number;
  /** Whole naira, the pre-sale price. */
  compareAtNaira?: number;
  tags: string[];
  specifications?: Record<string, string>;
  dimensions?: Record<string, string>;
  weightGrams?: number;
  featured?: boolean;
  bestseller?: boolean;
  newArrival?: boolean;
  requiresQuote?: boolean;
  /** Product-level stock. Ignored when the product has variants. */
  stock?: number;
  lowStockThreshold?: number;
  shippingInfo?: string;
  returnInfo?: string;
  variants?: SeedVariant[];
}

const FLAT_PACK_DELIVERY =
  'Delivered flat-packed across Nigeria. Lagos and Abuja within 2–4 working days; other states 4–8.';
const ASSEMBLED_DELIVERY =
  'Delivered assembled and placed in the room of your choice. Lagos 1–2 working days; other states 3–8.';
const STANDARD_RETURNS =
  'Unused and in original packaging: 7 days. Made-to-measure and cut-to-length items are not returnable.';
const APPLIANCE_RETURNS =
  'Faulty on arrival: replaced within 7 days. Manufacturer warranty applies thereafter.';

export const SEED_PRODUCTS: SeedProduct[] = [
  // ------------------------------------------------ kitchens & cabinets --
  {
    sku: 'UK-KIT-0001',
    name: 'Lagos Fitted Kitchen — Matte Charcoal',
    slug: 'lagos-fitted-kitchen-matte-charcoal',
    category: 'fitted-kitchens',
    description:
      'A full fitted kitchen in matte charcoal with brushed brass handles, built around your room rather than around a flat-pack box.\n\nEvery run is measured on site before a single panel is cut. Moisture-resistant carcasses, soft-close hinges throughout, and a worktop of your choosing.\n\nThe price shown is a starting point for a typical 3.6 m galley. Your quote follows the measure.',
    naira: 2_450_000,
    tags: ['fitted', 'made-to-measure', 'matte', 'brass'],
    specifications: {
      carcass: '18mm moisture-resistant board',
      doorFinish: 'Matte lacquer, charcoal',
      hinges: 'Soft-close, 110°',
      leadTime: '4–6 weeks from approved design',
    },
    featured: true,
    requiresQuote: true,
    shippingInfo: 'Installed by our own fitters. Installation is included in the quote.',
    returnInfo: 'Made to measure, so not returnable. Faults are corrected on site at our cost.',
  },
  {
    sku: 'UK-KIT-0002',
    name: 'Abuja Handleless Kitchen — Ivory Gloss',
    slug: 'abuja-handleless-kitchen-ivory-gloss',
    category: 'fitted-kitchens',
    description:
      'A handleless kitchen in ivory gloss, with a channelled rail instead of hardware for a continuous front.\n\nDesigned for open-plan rooms where the kitchen is on show. Integrated appliance housings, full-height larder options and a choice of quartz or granite surfaces.',
    naira: 3_100_000,
    tags: ['fitted', 'made-to-measure', 'handleless', 'gloss'],
    specifications: {
      carcass: '18mm moisture-resistant board',
      doorFinish: 'High-gloss acrylic, ivory',
      railSystem: 'Aluminium J-channel',
      leadTime: '5–7 weeks from approved design',
    },
    featured: true,
    requiresQuote: true,
    shippingInfo: 'Installed by our own fitters. Installation is included in the quote.',
    returnInfo: 'Made to measure, so not returnable. Faults are corrected on site at our cost.',
  },
  {
    sku: 'UK-KIT-0003',
    name: 'Aso Base Cabinet 600mm — Soft-Close Drawers',
    slug: 'aso-base-cabinet-600mm',
    category: 'base-cabinets',
    description:
      'A three-drawer base unit on full-extension runners, so the back of the bottom drawer is reachable without kneeling.\n\nSupplied rigid-built, not flat-packed — the carcass arrives square and stays square.',
    naira: 185_000,
    tags: ['cabinet', 'soft-close', 'storage'],
    specifications: {
      carcass: '18mm moisture-resistant board',
      runners: 'Full-extension, soft-close',
      drawers: '3',
      adjustableFeet: 'Yes, 100–150mm',
    },
    dimensions: { width: '600mm', depth: '570mm', height: '720mm (excl. feet)' },
    weightGrams: 38_000,
    bestseller: true,
    stock: 24,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-KIT-0004',
    name: 'Aso Wall Cabinet 800mm — Lift-Up Door',
    slug: 'aso-wall-cabinet-800mm',
    category: 'wall-cabinets',
    description:
      'A wide wall unit with a single lift-up door on gas struts, which stays open at head height instead of swinging into the room.',
    naira: 142_000,
    tags: ['cabinet', 'wall', 'storage'],
    specifications: {
      carcass: '18mm moisture-resistant board',
      door: 'Lift-up on gas struts',
      shelves: '1 adjustable',
    },
    dimensions: { width: '800mm', depth: '330mm', height: '600mm' },
    weightGrams: 26_000,
    stock: 18,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-KIT-0005',
    name: 'Granite Worktop — Star Galaxy, Cut to Size',
    slug: 'granite-worktop-star-galaxy',
    category: 'worktops',
    description:
      'Black granite flecked with copper, templated and cut to your run. Priced per linear metre at 600mm depth.\n\nCut-outs for sink and hob are included; upstands and drainer grooves are quoted with the template.',
    naira: 96_500,
    tags: ['granite', 'worktop', 'cut-to-size'],
    specifications: {
      material: 'Granite, Star Galaxy',
      thickness: '30mm',
      finish: 'Polished',
      edgeProfile: 'Pencil round included',
    },
    dimensions: { depth: '600mm', thickness: '30mm', soldBy: 'Linear metre' },
    stock: 40,
    shippingInfo: 'Templated on site, then delivered and fitted by our stone team.',
    returnInfo: 'Cut to size, so not returnable.',
  },
  {
    sku: 'UK-KIT-0006',
    name: 'Quartz Worktop — Calacatta Ivory, Cut to Size',
    slug: 'quartz-worktop-calacatta-ivory',
    category: 'worktops',
    description:
      'Engineered quartz with a soft grey vein on ivory. Non-porous, so it takes no sealing and shrugs off palm oil and tomato.',
    naira: 148_000,
    compareAtNaira: 172_000,
    tags: ['quartz', 'worktop', 'cut-to-size'],
    specifications: {
      material: 'Engineered quartz',
      thickness: '20mm',
      finish: 'Polished',
      porosity: 'Non-porous, no sealing required',
    },
    dimensions: { depth: '600mm', thickness: '20mm', soldBy: 'Linear metre' },
    newArrival: true,
    stock: 22,
    shippingInfo: 'Templated on site, then delivered and fitted by our stone team.',
    returnInfo: 'Cut to size, so not returnable.',
  },
  {
    sku: 'UK-KIT-0007',
    name: 'Double-Bowl Stainless Sink with Drainer',
    slug: 'double-bowl-stainless-sink-drainer',
    category: 'kitchen-sinks-taps',
    description:
      'A 1.5-bowl sink in brushed 304 stainless, sound-deadened underneath so it does not ring when a pot lands in it.',
    naira: 128_000,
    compareAtNaira: 156_000,
    tags: ['sink', 'stainless', 'sale'],
    specifications: {
      material: '304 stainless steel',
      gauge: '0.8mm',
      bowls: '1.5 with reversible drainer',
      wasteIncluded: 'Yes',
    },
    dimensions: { width: '965mm', depth: '500mm', bowlDepth: '180mm' },
    weightGrams: 9_400,
    bestseller: true,
    stock: 31,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-KIT-0008',
    name: 'Pull-Out Kitchen Mixer Tap — Brushed Brass',
    slug: 'pull-out-mixer-tap-brushed-brass',
    category: 'kitchen-sinks-taps',
    description:
      'A single-lever mixer with a pull-out spray head on a braided hose, finished in brushed brass that does not show water marks the way chrome does.',
    naira: 74_500,
    tags: ['tap', 'brass', 'pull-out'],
    specifications: {
      finish: 'Brushed brass, PVD',
      spout: 'Pull-out with spray/stream',
      connection: '1/2 inch flexible tails',
      warranty: '5 years on the cartridge',
    },
    weightGrams: 2_600,
    stock: 4,
    lowStockThreshold: 5,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-KIT-0009',
    name: 'Ibadan Breakfast Island — Oak & Charcoal',
    slug: 'ibadan-breakfast-island',
    category: 'kitchen-islands',
    description:
      'A freestanding island with storage on the working side and a 300mm overhang on the other, so two stools fit without knees hitting the carcass.',
    naira: 520_000,
    tags: ['island', 'oak', 'seating'],
    specifications: {
      top: 'Solid oak, 40mm',
      base: 'Charcoal lacquered board',
      storage: '2 cupboards, 1 open shelf',
      seating: 'Fits 2 stools',
    },
    dimensions: { width: '1600mm', depth: '900mm', height: '900mm' },
    weightGrams: 92_000,
    featured: true,
    stock: 6,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },

  // ------------------------------------------------------ beds & bedroom --
  {
    sku: 'UK-BED-0001',
    name: 'Ilé Upholstered Bed Frame',
    slug: 'ile-upholstered-bed-frame',
    category: 'bed-frames',
    description:
      'A low-profile frame with a channelled headboard in heavy woven fabric, on a sprung slatted base that gives a mattress a longer life than solid board.',
    naira: 395_000,
    tags: ['bed', 'upholstered', 'sprung-slats'],
    specifications: {
      frame: 'Kiln-dried hardwood',
      upholstery: 'Woven polyester, stain-resistant',
      base: 'Sprung slats',
      headboardHeight: '1200mm',
    },
    featured: true,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
    variants: [
      { sku: 'UK-BED-0001-D', name: 'Double — 1350 × 1900', options: { size: 'Double' }, naira: 395_000, stock: 7 },
      { sku: 'UK-BED-0001-Q', name: 'Queen — 1500 × 2000', options: { size: 'Queen' }, naira: 445_000, stock: 9 },
      { sku: 'UK-BED-0001-K', name: 'King — 1800 × 2000', options: { size: 'King' }, naira: 520_000, stock: 3 },
    ],
  },
  {
    sku: 'UK-BED-0002',
    name: 'Coral Hybrid Mattress — Pocket Spring & Memory Foam',
    slug: 'coral-hybrid-mattress',
    category: 'mattresses',
    description:
      'Pocket springs under a memory-foam comfort layer: the springs carry the weight, the foam takes the pressure points. Medium-firm, which suits most sleepers and most climates.\n\nBreathable knitted cover, removable and washable.',
    naira: 268_000,
    compareAtNaira: 310_000,
    tags: ['mattress', 'hybrid', 'medium-firm', 'sale'],
    specifications: {
      springs: '1000 pocket springs (queen)',
      comfortLayer: '50mm memory foam',
      firmness: 'Medium-firm',
      height: '280mm',
      cover: 'Removable, washable at 40°C',
    },
    bestseller: true,
    shippingInfo: 'Rolled and boxed. Allow 24 hours to fully expand before sleeping on it.',
    returnInfo: 'Unopened: 7 days. Once unrolled, a mattress cannot be returned for hygiene reasons.',
    variants: [
      { sku: 'UK-BED-0002-D', name: 'Double — 1350 × 1900', options: { size: 'Double' }, naira: 268_000, stock: 12 },
      { sku: 'UK-BED-0002-Q', name: 'Queen — 1500 × 2000', options: { size: 'Queen' }, naira: 305_000, stock: 15 },
      { sku: 'UK-BED-0002-K', name: 'King — 1800 × 2000', options: { size: 'King' }, naira: 360_000, stock: 0 },
    ],
  },
  {
    sku: 'UK-BED-0003',
    name: 'Sliding Wardrobe — Mirror & Walnut',
    slug: 'sliding-wardrobe-mirror-walnut',
    category: 'wardrobes',
    description:
      'Two sliding doors, one mirrored, on a bottom-rolling track that carries the weight properly instead of hanging it off the top rail.\n\nInterior comes with a hanging rail and four shelves; drawer inserts are sold separately.',
    naira: 640_000,
    tags: ['wardrobe', 'sliding', 'mirror', 'walnut'],
    specifications: {
      doors: '2 sliding, 1 mirrored',
      track: 'Bottom-rolling, soft-close',
      interior: '1 hanging rail, 4 shelves',
      finish: 'Walnut melamine',
    },
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
    variants: [
      { sku: 'UK-BED-0003-180', name: '1800mm wide', options: { width: '1800mm' }, naira: 640_000, stock: 5 },
      { sku: 'UK-BED-0003-220', name: '2200mm wide', options: { width: '2200mm' }, naira: 745_000, stock: 4 },
      { sku: 'UK-BED-0003-260', name: '2600mm wide', options: { width: '2600mm' }, naira: 860_000, stock: 2 },
    ],
  },
  {
    sku: 'UK-BED-0004',
    name: 'Lagos Bedside Table — Walnut',
    slug: 'lagos-bedside-table-walnut',
    category: 'bedside-dressers',
    description:
      'Two drawers on soft-close runners and an open shelf underneath for a book and a glass of water.',
    naira: 86_000,
    tags: ['bedside', 'walnut', 'soft-close'],
    specifications: { drawers: '2, soft-close', finish: 'Walnut veneer', assembly: 'Arrives assembled' },
    dimensions: { width: '450mm', depth: '400mm', height: '550mm' },
    weightGrams: 14_000,
    stock: 20,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-BED-0005',
    name: 'Egyptian Cotton Sheet Set — 400 Thread Count',
    slug: 'egyptian-cotton-sheet-set-400tc',
    category: 'bedding',
    description:
      'Fitted sheet, flat sheet and two pillowcases in long-staple Egyptian cotton. Sateen weave, which sits cool and gets softer with washing.',
    naira: 58_000,
    tags: ['bedding', 'cotton', 'sateen'],
    specifications: {
      material: '100% Egyptian cotton',
      threadCount: '400',
      weave: 'Sateen',
      includes: 'Fitted sheet, flat sheet, 2 pillowcases',
      pocketDepth: '400mm',
    },
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Unopened: 7 days. Opened bedding cannot be returned for hygiene reasons.',
    variants: [
      { sku: 'UK-BED-0005-D', name: 'Double', options: { size: 'Double' }, naira: 58_000, stock: 26 },
      { sku: 'UK-BED-0005-Q', name: 'Queen', options: { size: 'Queen' }, naira: 66_000, stock: 30 },
      { sku: 'UK-BED-0005-K', name: 'King', options: { size: 'King' }, naira: 74_000, stock: 18 },
    ],
  },

  // --------------------------------------------------- room decorations --
  {
    sku: 'UK-DEC-0001',
    name: 'Adire Canvas Triptych',
    slug: 'adire-canvas-triptych',
    category: 'wall-art',
    description:
      'Three stretched canvases printed from indigo adire cloth, hung as one piece. Supplied with a paper template so the spacing is right the first time.',
    naira: 72_000,
    tags: ['wall-art', 'adire', 'indigo', 'nigerian'],
    specifications: { panels: '3', print: 'Giclée on cotton canvas', frame: 'Stretched pine, ready to hang' },
    dimensions: { panelWidth: '400mm', panelHeight: '900mm', totalWidth: '1300mm with spacing' },
    weightGrams: 4_200,
    featured: true,
    newArrival: true,
    stock: 14,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-DEC-0002',
    name: 'Arched Brass Wall Mirror — 1200mm',
    slug: 'arched-brass-wall-mirror-1200',
    category: 'mirrors',
    description:
      'A full arch in a slim brushed-brass frame. 5mm silvered glass, which stays flat rather than bowing the reflection the way thin mirror does.',
    naira: 118_000,
    tags: ['mirror', 'brass', 'arched'],
    specifications: { glass: '5mm silvered', frame: 'Brushed brass on steel', fixings: 'Included, for masonry' },
    dimensions: { width: '600mm', height: '1200mm', depth: '30mm' },
    weightGrams: 11_500,
    stock: 9,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-DEC-0003',
    name: 'Kano Hand-Knotted Wool Rug',
    slug: 'kano-hand-knotted-wool-rug',
    category: 'rugs-carpets',
    description:
      'Hand-knotted wool in a geometric ground, dense enough to sit flat without underlay. Wool takes foot traffic and dust better than a synthetic pile and cleans up dry.',
    naira: 210_000,
    tags: ['rug', 'wool', 'hand-knotted', 'nigerian'],
    specifications: { material: '100% wool', construction: 'Hand-knotted', pileHeight: '12mm', backing: 'Cotton' },
    shippingInfo: 'Rolled and wrapped. Allow a few days for creases to settle.',
    returnInfo: STANDARD_RETURNS,
    variants: [
      { sku: 'UK-DEC-0003-S', name: '1600 × 2300', options: { size: '1600 × 2300' }, naira: 210_000, stock: 8 },
      { sku: 'UK-DEC-0003-M', name: '2000 × 2900', options: { size: '2000 × 2900' }, naira: 315_000, stock: 5 },
      { sku: 'UK-DEC-0003-L', name: '2400 × 3400', options: { size: '2400 × 3400' }, naira: 440_000, stock: 2 },
    ],
  },
  {
    sku: 'UK-DEC-0004',
    name: 'Blackout Eyelet Curtains — Deep Forest',
    slug: 'blackout-eyelet-curtains-forest',
    category: 'curtains-blinds',
    description:
      'A pair of triple-weave blackout panels that cut heat as well as light — worth having on a west-facing window in Lagos.',
    naira: 64_000,
    tags: ['curtains', 'blackout', 'thermal'],
    specifications: { construction: 'Triple-weave blackout', heading: '8 metal eyelets per panel', care: 'Machine washable at 30°C' },
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
    variants: [
      { sku: 'UK-DEC-0004-1', name: '1670 × 1830 (pair)', options: { size: '1670 × 1830' }, naira: 64_000, stock: 22 },
      { sku: 'UK-DEC-0004-2', name: '1670 × 2290 (pair)', options: { size: '1670 × 2290' }, naira: 78_000, stock: 16 },
    ],
  },
  {
    sku: 'UK-DEC-0005',
    name: 'Terracotta Vase Trio',
    slug: 'terracotta-vase-trio',
    category: 'vases-ornaments',
    description:
      'Three hand-thrown vessels in unglazed terracotta, sized to group on a console or a dining table without crowding it.',
    naira: 39_500,
    tags: ['vase', 'terracotta', 'handmade'],
    specifications: { pieces: '3', finish: 'Unglazed exterior, sealed interior', watertight: 'Yes' },
    dimensions: { tallest: '320mm', middle: '240mm', shortest: '160mm' },
    weightGrams: 5_800,
    stock: 17,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },

  // ----------------------------------------------------- women's fashion --
  {
    sku: 'UK-FSH-0001',
    name: 'Premium Ankara Atamfa — 6 Yards',
    slug: 'premium-ankara-atamfa-6-yards',
    category: 'atamfa',
    description:
      'Six yards of wax-print cotton, full six-yard measure rather than the short cut that turns up at five and a half.\n\nColour-fast to hand and machine washing. Sold as a single uncut piece.',
    naira: 34_000,
    tags: ['ankara', 'atamfa', 'wax-print', 'cotton', 'nigerian'],
    specifications: {
      material: '100% cotton wax print',
      length: '6 yards, uncut',
      width: '46 inches',
      care: 'Cold wash, dry in shade',
    },
    weightGrams: 900,
    featured: true,
    bestseller: true,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Uncut and unwashed: 7 days. Once cut, fabric is not returnable.',
    variants: [
      { sku: 'UK-FSH-0001-IND', name: 'Indigo bloom', options: { print: 'Indigo bloom' }, stock: 28 },
      { sku: 'UK-FSH-0001-OCH', name: 'Ochre geometric', options: { print: 'Ochre geometric' }, stock: 21 },
      { sku: 'UK-FSH-0001-EME', name: 'Emerald leaf', options: { print: 'Emerald leaf' }, stock: 0 },
    ],
  },
  {
    sku: 'UK-FSH-0002',
    name: 'Swiss Voile Lace — 5 Yards',
    slug: 'swiss-voile-lace-5-yards',
    category: 'lace',
    description:
      'Heavy Swiss voile with a dense embroidered motif, the weight that holds its shape in an agbada rather than collapsing at the shoulder.',
    naira: 126_000,
    compareAtNaira: 145_000,
    tags: ['lace', 'swiss-voile', 'embroidered', 'occasion'],
    specifications: {
      material: 'Cotton voile, embroidered',
      length: '5 yards',
      width: '52 inches',
      weight: 'Heavy',
      care: 'Dry clean recommended',
    },
    weightGrams: 1_400,
    featured: true,
    stock: 11,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Uncut and unwashed: 7 days. Once cut, fabric is not returnable.',
  },
  {
    sku: 'UK-FSH-0003',
    name: 'Cotton Damask Fabric — 5 Yards',
    slug: 'cotton-damask-fabric-5-yards',
    category: 'fabrics',
    description:
      'Woven damask in mercerised cotton with a self-coloured pattern that catches light at an angle. Takes starch well.',
    naira: 48_000,
    tags: ['damask', 'cotton', 'fabric'],
    specifications: {
      material: 'Mercerised cotton',
      length: '5 yards',
      width: '60 inches',
      care: 'Cold wash, warm iron',
    },
    weightGrams: 1_100,
    stock: 19,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Uncut and unwashed: 7 days. Once cut, fabric is not returnable.',
  },
  {
    sku: 'UK-FSH-0004',
    name: 'Tailored Boubou — Emerald',
    slug: 'tailored-boubou-emerald',
    category: 'ready-to-wear',
    description:
      'A ready-to-wear boubou in emerald crêpe with hand-finished neck embroidery, cut generously through the body and tapered at the sleeve.',
    naira: 95_000,
    tags: ['boubou', 'ready-to-wear', 'occasion', 'nigerian'],
    specifications: {
      material: 'Crêpe, lined bodice',
      embroidery: 'Hand-finished neckline',
      care: 'Dry clean only',
    },
    newArrival: true,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Unworn with tags attached: 7 days.',
    variants: [
      { sku: 'UK-FSH-0004-S', name: 'Small', options: { size: 'S' }, stock: 6 },
      { sku: 'UK-FSH-0004-M', name: 'Medium', options: { size: 'M' }, stock: 9 },
      { sku: 'UK-FSH-0004-L', name: 'Large', options: { size: 'L' }, stock: 7 },
      { sku: 'UK-FSH-0004-XL', name: 'Extra large', options: { size: 'XL' }, stock: 3 },
    ],
  },
  {
    sku: 'UK-FSH-0005',
    name: 'Beaded Gele & Ipele Set',
    slug: 'beaded-gele-ipele-set',
    category: 'accessories',
    description:
      'A stiffened aso-oke gele with a matching ipele, beaded along both edges. Holds a tie without wire.',
    naira: 42_000,
    tags: ['gele', 'aso-oke', 'beaded', 'occasion', 'nigerian'],
    specifications: { pieces: 'Gele and ipele', material: 'Aso-oke, stiffened', beading: 'Hand-applied glass beads' },
    weightGrams: 700,
    stock: 13,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Unworn with tags attached: 7 days.',
  },

  // ---------------------------------------------------- home electronics --
  {
    sku: 'UK-ELC-0001',
    name: '55" 4K Ultra HD Smart TV',
    slug: '55-inch-4k-smart-tv',
    category: 'televisions',
    description:
      'A 55-inch 4K panel with HDR and built-in streaming apps. Three HDMI inputs, one with eARC for a soundbar.',
    naira: 685_000,
    compareAtNaira: 780_000,
    tags: ['tv', '4k', 'smart', 'hdr', 'sale'],
    specifications: {
      screenSize: '55 inches',
      resolution: '3840 × 2160',
      hdr: 'HDR10',
      refreshRate: '60Hz',
      ports: '3 × HDMI (1 eARC), 2 × USB',
      warranty: '2 years',
    },
    weightGrams: 14_500,
    bestseller: true,
    stock: 8,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-ELC-0002',
    name: '2.1 Soundbar with Wireless Subwoofer',
    slug: 'soundbar-wireless-subwoofer',
    category: 'audio',
    description:
      'A soundbar and a wireless sub that pairs itself on power-up. HDMI eARC and optical in, so it works with a TV of any age.',
    naira: 215_000,
    tags: ['soundbar', 'audio', 'bluetooth'],
    specifications: {
      channels: '2.1',
      power: '300W total',
      connectivity: 'HDMI eARC, optical, Bluetooth 5.0',
      subwoofer: 'Wireless, 165mm driver',
    },
    weightGrams: 9_200,
    stock: 12,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-ELC-0003',
    name: '1.7L Cordless Kettle — Brushed Stainless',
    slug: 'cordless-kettle-1-7l',
    category: 'small-electronics',
    description:
      'A 2200W kettle with a concealed element and a washable limescale filter, on a 360° base that lifts off from either hand.',
    naira: 38_500,
    tags: ['kettle', 'stainless', 'kitchen'],
    specifications: {
      capacity: '1.7 litres',
      power: '2200W',
      element: 'Concealed stainless',
      features: 'Boil-dry protection, auto shut-off',
    },
    weightGrams: 1_300,
    stock: 34,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-ELC-0004',
    name: '3.5kVA Hybrid Inverter',
    slug: 'hybrid-inverter-3-5kva',
    category: 'power-backup',
    description:
      'A 3.5kVA/24V hybrid inverter with a built-in 100A MPPT charge controller, so it runs on mains, battery or solar without a separate controller.\n\nSized for a flat: lights, fans, a fridge and a television, with headroom.',
    naira: 1_150_000,
    tags: ['inverter', 'solar', 'power', 'mppt'],
    specifications: {
      capacity: '3.5kVA / 3500W',
      systemVoltage: '24V',
      chargeController: 'MPPT, 100A',
      maxPvInput: '4000W',
      transferTime: '10ms',
      warranty: '2 years',
    },
    weightGrams: 11_000,
    featured: true,
    stock: 5,
    shippingInfo: 'Delivered to your door. Installation by a qualified electrician is not included.',
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-ELC-0005',
    name: '200Ah Deep-Cycle Tubular Battery',
    slug: 'deep-cycle-tubular-battery-200ah',
    category: 'power-backup',
    description:
      'A 12V 200Ah tubular battery built for daily deep discharge rather than the short bursts a car battery is designed for.',
    naira: 420_000,
    tags: ['battery', 'tubular', 'power', 'deep-cycle'],
    specifications: {
      capacity: '200Ah',
      voltage: '12V',
      type: 'Tubular, flooded lead-acid',
      cycleLife: '1500 cycles at 50% depth of discharge',
      warranty: '18 months',
    },
    weightGrams: 62_000,
    stock: 3,
    lowStockThreshold: 4,
    shippingInfo: 'Delivered to your door. Heavy item — someone must be present to receive it.',
    returnInfo: APPLIANCE_RETURNS,
  },

  // --------------------------------------------------------- home living --
  {
    sku: 'UK-HOM-0001',
    name: 'Egyptian Cotton Towel Bale — 6 Piece',
    slug: 'egyptian-cotton-towel-bale',
    category: 'bath-laundry',
    description:
      'Two bath sheets, two bath towels and two hand towels at 600gsm — heavy enough to dry properly, light enough to dry out between uses.',
    naira: 46_000,
    tags: ['towels', 'cotton', 'bath'],
    specifications: { material: '100% Egyptian cotton', weight: '600gsm', pieces: '6', care: 'Wash at 40°C' },
    weightGrams: 3_400,
    stock: 25,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: 'Unopened: 7 days.',
  },
  {
    sku: 'UK-HOM-0002',
    name: 'Steam Mop & Hard Floor Cleaner',
    slug: 'steam-mop-floor-cleaner',
    category: 'cleaning',
    description:
      'Ready in 30 seconds and cleans tile, terrazzo and sealed wood on water alone — no chemical on a floor children sit on.',
    naira: 72_000,
    tags: ['cleaning', 'steam', 'floor'],
    specifications: { power: '1500W', tankCapacity: '400ml', heatUp: '30 seconds', pads: '2 microfibre included' },
    weightGrams: 2_800,
    stock: 16,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-HOM-0003',
    name: 'Rattan Patio Set — 4 Seater',
    slug: 'rattan-patio-set-4-seater',
    category: 'outdoor',
    description:
      'Two armchairs, a two-seater and a glass-topped table in UV-stable PE rattan over a powder-coated aluminium frame, which will not rust through a rainy season.\n\nCushions are removable with washable covers.',
    naira: 465_000,
    tags: ['outdoor', 'rattan', 'patio', 'weatherproof'],
    specifications: {
      frame: 'Powder-coated aluminium',
      weave: 'UV-stable PE rattan',
      seats: '4',
      table: 'Tempered glass top',
      cushions: 'Removable, washable covers',
    },
    weightGrams: 48_000,
    newArrival: true,
    stock: 4,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },

  // ---------------------------------------------------- kitchen utensils --
  {
    sku: 'UK-UTN-0001',
    name: 'Tri-Ply Stainless Cookware Set — 5 Piece',
    slug: 'tri-ply-cookware-set-5-piece',
    category: 'cookware',
    description:
      'An aluminium core between two layers of stainless, so the base heats evenly instead of scorching a ring where the burner sits.\n\nInduction-ready, oven-safe to 240°C, and the handles stay cool on a hob.',
    naira: 168_000,
    compareAtNaira: 195_000,
    tags: ['cookware', 'stainless', 'tri-ply', 'induction', 'sale'],
    specifications: {
      construction: 'Tri-ply, aluminium core',
      pieces: '2 saucepans, 1 casserole, 1 frying pan, 1 lid set',
      compatibility: 'Gas, electric, induction',
      ovenSafe: 'To 240°C',
      dishwasherSafe: 'Yes',
    },
    weightGrams: 6_800,
    featured: true,
    bestseller: true,
    stock: 21,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-UTN-0002',
    name: 'Damascus Knife Block Set — 8 Piece',
    slug: 'damascus-knife-block-set',
    category: 'knives-boards',
    description:
      'Six knives, shears and an acacia block. The blades are layered steel with a hardened core, so an edge survives more than one season of yam.',
    naira: 145_000,
    tags: ['knives', 'damascus', 'acacia'],
    specifications: {
      blades: '67-layer Damascus, VG-10 core',
      hardness: '60 HRC',
      handle: 'Pakkawood, full tang',
      pieces: "Chef's, santoku, bread, carving, utility, paring, shears, block",
    },
    weightGrams: 4_100,
    stock: 7,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-UTN-0003',
    name: 'Non-Stick Bakeware Set — 6 Piece',
    slug: 'non-stick-bakeware-set',
    category: 'bakeware',
    description:
      'Heavy-gauge carbon steel that will not warp at oven temperature, with a PFOA-free non-stick coating.',
    naira: 52_000,
    tags: ['bakeware', 'non-stick', 'carbon-steel'],
    specifications: {
      material: 'Carbon steel, 0.8mm',
      coating: 'PFOA-free non-stick',
      pieces: '2 round tins, 1 loaf, 1 square, 1 muffin tray, 1 baking sheet',
      ovenSafe: 'To 230°C',
    },
    weightGrams: 3_600,
    stock: 18,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-UTN-0004',
    name: 'Porcelain Dinner Set — 24 Piece',
    slug: 'porcelain-dinner-set-24-piece',
    category: 'tableware',
    description:
      'Service for six in vitrified porcelain with a matte rim: dinner plates, side plates, bowls and mugs. Chip-resistant and safe in a microwave.',
    naira: 88_000,
    tags: ['tableware', 'porcelain', 'dinner-set'],
    specifications: {
      material: 'Vitrified porcelain',
      service: '6 place settings',
      pieces: '6 dinner, 6 side, 6 bowls, 6 mugs',
      dishwasherSafe: 'Yes',
      microwaveSafe: 'Yes',
    },
    weightGrams: 12_400,
    stock: 10,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-UTN-0005',
    name: 'Borosilicate Food Storage Set — 10 Piece',
    slug: 'borosilicate-food-storage-set',
    category: 'food-storage',
    description:
      'Five glass containers with locking lids. Borosilicate goes from fridge to oven without cracking, and glass does not stain from stew the way plastic does.',
    naira: 36_500,
    tags: ['storage', 'glass', 'borosilicate', 'leakproof'],
    specifications: {
      material: 'Borosilicate glass',
      lids: 'BPA-free with silicone seal',
      pieces: '5 containers, 5 lids',
      ovenSafe: 'Containers to 400°C, lids no',
      leakproof: 'Yes',
    },
    weightGrams: 4_900,
    stock: 29,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },

  // ----------------------------------------------------------- appliances --
  {
    sku: 'UK-APP-0001',
    name: '5-Burner Gas Cooker with Electric Oven',
    slug: '5-burner-gas-cooker-electric-oven',
    category: 'cookers-hobs',
    description:
      'Five burners including a wok ring that will actually take a wide-based pot, over a 70-litre fan oven with a separate grill.\n\nFlame-failure cut-off on every burner and cast-iron pan supports.',
    naira: 585_000,
    tags: ['cooker', 'gas', 'oven', 'flame-failure'],
    specifications: {
      burners: '5, including wok ring',
      ovenCapacity: '70 litres',
      ovenType: 'Electric fan with grill',
      safety: 'Flame-failure device on all burners',
      panSupports: 'Cast iron',
      warranty: '2 years',
    },
    weightGrams: 58_000,
    featured: true,
    stock: 6,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-APP-0002',
    name: 'Double-Door Inverter Refrigerator — 400L',
    slug: 'double-door-inverter-fridge-400l',
    category: 'refrigeration',
    description:
      'An inverter compressor that varies its speed instead of cycling on and off, which draws less current and holds a steadier temperature — both of which matter on an unstable supply.',
    naira: 920_000,
    tags: ['fridge', 'inverter', 'frost-free'],
    specifications: {
      capacity: '400 litres total',
      compressor: 'Inverter',
      defrost: 'Frost-free',
      voltageRange: '140–260V',
      warranty: '2 years, 10 years on the compressor',
    },
    weightGrams: 72_000,
    bestseller: true,
    stock: 4,
    shippingInfo: 'Delivered and positioned. Let it stand upright for 4 hours before switching on.',
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-APP-0003',
    name: '8kg Front-Load Washing Machine',
    slug: '8kg-front-load-washing-machine',
    category: 'washing-machines',
    description:
      'An 8kg drum at 1200rpm with a quick 15-minute cycle and a dedicated cold wash. Inverter motor, so it is quiet enough to run in a flat at night.',
    naira: 640_000,
    tags: ['washing-machine', 'front-load', 'inverter'],
    specifications: {
      capacity: '8kg',
      spinSpeed: '1200rpm',
      motor: 'Inverter, direct drive',
      programmes: '14',
      warranty: '2 years, 10 years on the motor',
    },
    weightGrams: 66_000,
    stock: 7,
    shippingInfo: 'Delivered and positioned. Plumbing connection is not included.',
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-APP-0004',
    name: '30L Convection Microwave',
    slug: '30l-convection-microwave',
    category: 'microwaves-ovens',
    description:
      'Microwave, grill and convection oven in one 30-litre cavity, which earns its counter space in a kitchen without a built-in oven.',
    naira: 185_000,
    tags: ['microwave', 'convection', 'grill'],
    specifications: {
      capacity: '30 litres',
      microwavePower: '900W',
      grillPower: '1100W',
      convection: 'To 200°C',
      interior: 'Stainless steel',
    },
    weightGrams: 17_000,
    stock: 11,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },
  {
    sku: 'UK-APP-0005',
    name: '90cm Island Extractor Hood',
    slug: '90cm-island-extractor-hood',
    category: 'extractors',
    description:
      'A ceiling-mounted hood for an island run, moving 750 m³/h through washable aluminium baffles. Ducts out or recirculates through carbon filters.',
    naira: 295_000,
    tags: ['extractor', 'island', 'ducted', 'recirculating'],
    specifications: {
      width: '900mm',
      extractionRate: '750 m³/h',
      noise: '52dB at maximum',
      filters: 'Washable aluminium baffle',
      lighting: 'LED, dimmable',
      mode: 'Ducted or recirculating',
    },
    weightGrams: 24_000,
    stock: 5,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: APPLIANCE_RETURNS,
  },

  // ------------------------------------------------------------ furniture --
  {
    sku: 'UK-FUR-0001',
    name: 'Ajé 3-Seater Sofa — Bouclé',
    slug: 'aje-3-seater-sofa-boucle',
    category: 'sofas-seating',
    description:
      'A deep three-seater in textured bouclé on a kiln-dried hardwood frame, with feather-wrapped foam cushions that keep their shape.\n\nCovers are removable for cleaning.',
    naira: 780_000,
    tags: ['sofa', 'boucle', 'hardwood'],
    specifications: {
      frame: 'Kiln-dried hardwood',
      filling: 'Feather-wrapped high-resilience foam',
      upholstery: 'Bouclé, removable covers',
      seats: '3',
    },
    dimensions: { width: '2100mm', depth: '950mm', height: '840mm', seatHeight: '450mm' },
    weightGrams: 64_000,
    featured: true,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
    variants: [
      { sku: 'UK-FUR-0001-SND', name: 'Sand', options: { colour: 'Sand' }, stock: 4 },
      { sku: 'UK-FUR-0001-CLY', name: 'Clay', options: { colour: 'Clay' }, stock: 3 },
      { sku: 'UK-FUR-0001-FST', name: 'Forest', options: { colour: 'Forest' }, stock: 2 },
    ],
  },
  {
    sku: 'UK-FUR-0002',
    name: 'Oak Dining Table — 6 Seater',
    slug: 'oak-dining-table-6-seater',
    category: 'dining',
    description:
      'Solid oak on a tapered leg, finished in hardwax oil rather than lacquer — a scratch can be spot-repaired instead of resurfacing the whole top.',
    naira: 545_000,
    tags: ['dining', 'oak', 'solid-wood'],
    specifications: { material: 'Solid European oak', finish: 'Hardwax oil', seats: '6', assembly: 'Legs bolt on, tools included' },
    dimensions: { length: '1800mm', width: '900mm', height: '750mm' },
    weightGrams: 54_000,
    stock: 5,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-FUR-0003',
    name: 'Solid Walnut Writing Desk',
    slug: 'solid-walnut-writing-desk',
    category: 'tables-desks',
    description:
      'A writing desk with two shallow drawers and a cable port at the back edge, sized to take a monitor without dominating a bedroom corner.',
    naira: 325_000,
    tags: ['desk', 'walnut', 'home-office'],
    specifications: { material: 'Solid walnut', drawers: '2, soft-close', cableManagement: 'Rear grommet' },
    dimensions: { width: '1400mm', depth: '650mm', height: '750mm' },
    weightGrams: 32_000,
    newArrival: true,
    stock: 8,
    shippingInfo: ASSEMBLED_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-FUR-0004',
    name: 'Ergonomic Mesh Office Chair',
    slug: 'ergonomic-mesh-office-chair',
    category: 'office',
    description:
      'Adjustable lumbar support, a sliding seat pan and 4D arms. Mesh back, which matters more in this climate than a padded one.',
    naira: 198_000,
    tags: ['chair', 'office', 'ergonomic', 'mesh'],
    specifications: {
      back: 'Breathable mesh with adjustable lumbar',
      arms: '4D adjustable',
      seat: 'Sliding pan, 60mm travel',
      tilt: 'Synchro-tilt with 4 lock positions',
      maxLoad: '130kg',
      warranty: '5 years',
    },
    weightGrams: 19_000,
    bestseller: true,
    stock: 15,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },

  // ------------------------------------------------------------- lighting --
  {
    sku: 'UK-LGT-0001',
    name: 'Brass Sputnik Chandelier — 12 Arm',
    slug: 'brass-sputnik-chandelier-12-arm',
    category: 'ceiling-lights',
    description:
      'Twelve arms in solid brushed brass on an adjustable rod, so it hangs right over a dining table in a room with high ceilings.\n\nTakes E14 bulbs, which are not included — the right colour temperature is a decision for the room.',
    naira: 238_000,
    tags: ['chandelier', 'brass', 'ceiling'],
    specifications: {
      arms: '12',
      finish: 'Brushed brass',
      bulbFitting: 'E14, max 40W each',
      dropAdjustment: '400–1200mm',
      bulbsIncluded: 'No',
    },
    dimensions: { diameter: '800mm', minDrop: '400mm', maxDrop: '1200mm' },
    weightGrams: 7_600,
    featured: true,
    stock: 6,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-LGT-0002',
    name: 'Ribbed Glass Wall Sconce — Pair',
    slug: 'ribbed-glass-wall-sconce-pair',
    category: 'wall-lights',
    description:
      'Two sconces in fluted glass on brass backplates, which throw light up and down a wall rather than glaring straight out.',
    naira: 84_000,
    tags: ['sconce', 'glass', 'brass', 'wall'],
    specifications: { pieces: '2', glass: 'Ribbed clear', fitting: 'G9, max 25W', ipRating: 'IP20, indoor' },
    weightGrams: 3_200,
    stock: 12,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-LGT-0003',
    name: 'Ceramic Table Lamp — Clay',
    slug: 'ceramic-table-lamp-clay',
    category: 'lamps',
    description:
      'A hand-glazed ceramic base in clay with a linen drum shade and an inline switch on the flex.',
    naira: 58_000,
    tags: ['lamp', 'ceramic', 'linen'],
    specifications: { base: 'Hand-glazed ceramic', shade: 'Linen drum', fitting: 'E27, max 60W', switch: 'Inline on flex' },
    dimensions: { height: '520mm', shadeDiameter: '300mm' },
    weightGrams: 3_900,
    stock: 20,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-LGT-0004',
    name: 'LED Under-Cabinet Strip Kit — 3m',
    slug: 'led-under-cabinet-strip-kit-3m',
    category: 'under-cabinet',
    description:
      'Three metres of warm-white LED tape, cuttable every 50mm, with a driver and a touchless wave sensor for hands that are covered in flour.',
    naira: 46_500,
    tags: ['led', 'under-cabinet', 'sensor'],
    specifications: {
      length: '3 metres',
      colourTemperature: '3000K warm white',
      output: '900 lumens per metre',
      cuttable: 'Every 50mm',
      sensor: 'Touchless wave switch included',
      ipRating: 'IP20',
    },
    weightGrams: 900,
    stock: 26,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },

  // --------------------------------------------------- storage & organisation --
  {
    sku: 'UK-STO-0001',
    name: 'Modular Oak Shelving Unit',
    slug: 'modular-oak-shelving-unit',
    category: 'shelving',
    description:
      'Five bays in solid oak that bolt together, so the unit can grow sideways later instead of being replaced.\n\nSupplied with anti-tip wall fixings.',
    naira: 215_000,
    tags: ['shelving', 'oak', 'modular'],
    specifications: { material: 'Solid oak', bays: '5', maxLoadPerShelf: '25kg', fixings: 'Anti-tip wall bracket included' },
    dimensions: { width: '900mm', depth: '350mm', height: '1800mm' },
    weightGrams: 34_000,
    stock: 9,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-STO-0002',
    name: 'Pull-Out Pantry Organiser — 400mm',
    slug: 'pull-out-pantry-organiser-400mm',
    category: 'pantry-organisers',
    description:
      'A five-tier chrome pull-out on soft-close runners that turns a deep 400mm cupboard into something you can see the back of.',
    naira: 96_000,
    tags: ['pantry', 'pull-out', 'soft-close', 'chrome'],
    specifications: { cabinetWidth: '400mm', tiers: '5', runners: 'Full-extension, soft-close', maxLoad: '60kg' },
    dimensions: { width: '350mm', depth: '500mm', height: '1500mm' },
    weightGrams: 15_000,
    stock: 13,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-STO-0003',
    name: 'Wardrobe Drawer Insert Set',
    slug: 'wardrobe-drawer-insert-set',
    category: 'wardrobe-storage',
    description:
      'Three velvet-lined inserts for a wardrobe drawer — one divided for watches and cufflinks, two open for folded pieces.',
    naira: 54_000,
    tags: ['wardrobe', 'drawer', 'velvet'],
    specifications: { pieces: '3', lining: 'Velvet', compartments: '12 divided, 2 open' },
    weightGrams: 2_100,
    stock: 16,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
  {
    sku: 'UK-STO-0004',
    name: 'Woven Seagrass Basket Set — 3 Piece',
    slug: 'woven-seagrass-basket-set',
    category: 'baskets-boxes',
    description:
      'Three hand-woven seagrass baskets with cotton-rope handles, nesting for storage and sized for throws, toys or laundry.',
    naira: 34_000,
    tags: ['baskets', 'seagrass', 'handwoven', 'storage'],
    specifications: { pieces: '3, nesting', material: 'Seagrass with cotton rope handles', lined: 'No' },
    dimensions: { largest: '450 × 350mm', middle: '380 × 300mm', smallest: '300 × 250mm' },
    weightGrams: 3_100,
    stock: 23,
    shippingInfo: FLAT_PACK_DELIVERY,
    returnInfo: STANDARD_RETURNS,
  },
];

export interface SeedDeliveryZone {
  name: string;
  states: string[];
  /** Whole naira. */
  feeNaira: number;
  /** Whole naira. Orders at or above this ship free in this zone. */
  freeAboveNaira: number | null;
  minDays: number;
  maxDays: number;
  supportsPickup: boolean;
}

/**
 * Delivery zones covering every Nigerian state exactly once.
 *
 * The runner asserts that coverage: a state that belongs to no zone is a
 * checkout a customer cannot complete, and a state in two zones is a fee that
 * depends on row order. Both are caught here rather than at the till.
 */
export const SEED_DELIVERY_ZONES: SeedDeliveryZone[] = [
  {
    name: 'Lagos',
    states: ['Lagos'],
    feeNaira: 3_500,
    freeAboveNaira: 250_000,
    minDays: 1,
    maxDays: 2,
    supportsPickup: true,
  },
  {
    name: 'Abuja (FCT)',
    states: ['FCT - Abuja'],
    feeNaira: 7_500,
    freeAboveNaira: 400_000,
    minDays: 2,
    maxDays: 4,
    supportsPickup: true,
  },
  {
    name: 'South West',
    states: ['Ogun', 'Oyo', 'Osun', 'Ondo', 'Ekiti'],
    feeNaira: 6_500,
    freeAboveNaira: 400_000,
    minDays: 2,
    maxDays: 4,
    supportsPickup: false,
  },
  {
    name: 'South East',
    states: ['Abia', 'Anambra', 'Ebonyi', 'Enugu', 'Imo'],
    feeNaira: 9_500,
    freeAboveNaira: 600_000,
    minDays: 3,
    maxDays: 6,
    supportsPickup: false,
  },
  {
    name: 'South South',
    states: ['Akwa Ibom', 'Bayelsa', 'Cross River', 'Delta', 'Edo', 'Rivers'],
    feeNaira: 9_500,
    freeAboveNaira: 600_000,
    minDays: 3,
    maxDays: 6,
    supportsPickup: false,
  },
  {
    name: 'North Central',
    states: ['Benue', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Plateau'],
    feeNaira: 9_500,
    freeAboveNaira: 600_000,
    minDays: 3,
    maxDays: 6,
    supportsPickup: false,
  },
  {
    name: 'North West',
    states: ['Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Sokoto', 'Zamfara'],
    feeNaira: 12_500,
    freeAboveNaira: 800_000,
    minDays: 4,
    maxDays: 8,
    supportsPickup: false,
  },
  {
    name: 'North East',
    states: ['Adamawa', 'Bauchi', 'Borno', 'Gombe', 'Taraba', 'Yobe'],
    feeNaira: 12_500,
    freeAboveNaira: 800_000,
    minDays: 4,
    maxDays: 8,
    supportsPickup: false,
  },
];
