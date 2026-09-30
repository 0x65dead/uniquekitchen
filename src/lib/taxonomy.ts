/**
 * The Unique Kitchen catalogue taxonomy.
 *
 * This is the canonical list of departments the business sells into. It drives
 * the seed data, the navigation menu and the category landing pages, so the
 * three can never drift apart.
 *
 * Categories live in the database — this file is the source used to seed and
 * reconcile them, not a hard-coded substitute for the table. Admins can add
 * further categories at runtime.
 */

export interface CategorySeed {
  slug: string;
  name: string;
  description: string;
  children?: CategorySeed[];
  /** Surfaced in the primary navigation rather than only in "All departments". */
  featured?: boolean;
}

export const CATEGORY_TAXONOMY: CategorySeed[] = [
  {
    slug: 'kitchens-cabinets',
    name: 'Kitchens & Cabinets',
    description:
      'Fitted kitchens, cabinetry and worktops, built to measure for Nigerian homes.',
    featured: true,
    children: [
      {
        slug: 'fitted-kitchens',
        name: 'Fitted Kitchens',
        description: 'Complete kitchen builds designed around your room.',
      },
      {
        slug: 'base-cabinets',
        name: 'Base Cabinets',
        description: 'Floor-standing cabinets, drawer units and corner solutions.',
      },
      {
        slug: 'wall-cabinets',
        name: 'Wall Cabinets',
        description: 'Overhead storage in matching finishes.',
      },
      {
        slug: 'worktops',
        name: 'Worktops & Surfaces',
        description: 'Granite, quartz and solid-surface worktops cut to size.',
      },
      {
        slug: 'kitchen-sinks-taps',
        name: 'Sinks & Taps',
        description: 'Stainless, granite and ceramic sinks with matching taps.',
      },
      {
        slug: 'kitchen-islands',
        name: 'Islands & Breakfast Bars',
        description: 'Freestanding islands, prep counters and seating.',
      },
    ],
  },
  {
    slug: 'beds-bedroom',
    name: 'Beds & Bedroom',
    description: 'Beds, wardrobes and bedroom furniture finished to order.',
    featured: true,
    children: [
      { slug: 'bed-frames', name: 'Bed Frames', description: 'Upholstered, panelled and platform frames.' },
      { slug: 'mattresses', name: 'Mattresses', description: 'Foam, spring and hybrid mattresses.' },
      { slug: 'wardrobes', name: 'Wardrobes', description: 'Sliding, hinged and walk-in wardrobe systems.' },
      { slug: 'bedside-dressers', name: 'Bedsides & Dressers', description: 'Nightstands, chests and dressing tables.' },
      { slug: 'bedding', name: 'Bedding & Linen', description: 'Sheets, duvets, pillows and throws.' },
    ],
  },
  {
    slug: 'room-decorations',
    name: 'Room Decorations',
    description: 'Wall art, mirrors, rugs and finishing pieces that set a room.',
    featured: true,
    children: [
      { slug: 'wall-art', name: 'Wall Art', description: 'Prints, canvases and framed pieces.' },
      { slug: 'mirrors', name: 'Mirrors', description: 'Wall, floor and vanity mirrors.' },
      { slug: 'rugs-carpets', name: 'Rugs & Carpets', description: 'Area rugs, runners and floor coverings.' },
      { slug: 'curtains-blinds', name: 'Curtains & Blinds', description: 'Window dressing in made-to-measure sizes.' },
      { slug: 'vases-ornaments', name: 'Vases & Ornaments', description: 'Sculptural pieces and table decoration.' },
    ],
  },
  {
    slug: 'womens-fashion',
    name: "Women's Fashion",
    description: 'Atamfa, lace, fabrics and ready-to-wear, sourced and finished in Nigeria.',
    featured: true,
    children: [
      {
        slug: 'atamfa',
        name: 'Atamfa',
        description: 'Printed Ankara wax in full and half pieces.',
      },
      {
        slug: 'lace',
        name: 'Lace',
        description: 'Cord, guipure, French and beaded lace by the yard.',
      },
      {
        slug: 'fabrics',
        name: 'Fabrics',
        description: 'Adire, aso-oke, silk, chiffon and everyday cottons.',
      },
      {
        slug: 'ready-to-wear',
        name: 'Ready-to-wear',
        description: 'Finished pieces, tailored and ready to collect.',
      },
      {
        slug: 'accessories',
        name: 'Accessories',
        description: 'Gele, bags, jewellery and finishing pieces.',
      },
    ],
  },
  {
    slug: 'home-electronics',
    name: 'Home Electronics',
    description: 'Televisions, audio and everyday electronics for the home.',
    children: [
      { slug: 'televisions', name: 'Televisions', description: 'Smart and standard screens.' },
      { slug: 'audio', name: 'Audio & Sound', description: 'Soundbars, speakers and home audio.' },
      { slug: 'small-electronics', name: 'Small Electronics', description: 'Fans, irons, kettles and daily-use devices.' },
      { slug: 'power-backup', name: 'Power & Backup', description: 'Inverters, stabilisers and backup power.' },
    ],
  },
  {
    slug: 'home-living',
    name: 'Home & Living',
    description: 'Everything else that makes a house work day to day.',
    children: [
      { slug: 'bath-laundry', name: 'Bath & Laundry', description: 'Towels, baskets and laundry care.' },
      { slug: 'cleaning', name: 'Cleaning', description: 'Cleaning tools and household supplies.' },
      { slug: 'outdoor', name: 'Outdoor & Garden', description: 'Patio furniture and outdoor living.' },
    ],
  },
  {
    slug: 'kitchen-utensils',
    name: 'Kitchen Utensils',
    description: 'Cookware, knives and the tools that get used every day.',
    featured: true,
    children: [
      { slug: 'cookware', name: 'Cookware', description: 'Pots, pans and casseroles.' },
      { slug: 'knives-boards', name: 'Knives & Boards', description: 'Knife sets, blocks and chopping boards.' },
      { slug: 'bakeware', name: 'Bakeware', description: 'Tins, trays and baking tools.' },
      { slug: 'tableware', name: 'Tableware', description: 'Plates, glassware, cutlery and serving.' },
      { slug: 'food-storage', name: 'Food Storage', description: 'Containers, flasks and preservation.' },
    ],
  },
  {
    slug: 'appliances',
    name: 'Appliances',
    description: 'Large and small appliances, installed where installation applies.',
    children: [
      { slug: 'cookers-hobs', name: 'Cookers & Hobs', description: 'Gas, electric and dual-fuel.' },
      { slug: 'refrigeration', name: 'Fridges & Freezers', description: 'Fridge-freezers, chest freezers and coolers.' },
      { slug: 'washing-machines', name: 'Washing Machines', description: 'Front and top loaders.' },
      { slug: 'microwaves-ovens', name: 'Microwaves & Ovens', description: 'Built-in and countertop.' },
      { slug: 'extractors', name: 'Extractors & Hoods', description: 'Chimney, island and integrated extraction.' },
    ],
  },
  {
    slug: 'furniture',
    name: 'Furniture',
    description: 'Living, dining and office furniture built to last.',
    featured: true,
    children: [
      { slug: 'sofas-seating', name: 'Sofas & Seating', description: 'Sofas, armchairs and sectionals.' },
      { slug: 'dining', name: 'Dining', description: 'Dining tables, chairs and sideboards.' },
      { slug: 'tables-desks', name: 'Tables & Desks', description: 'Coffee tables, consoles and workspaces.' },
      { slug: 'office', name: 'Office Furniture', description: 'Desks, task chairs and shelving.' },
    ],
  },
  {
    slug: 'lighting',
    name: 'Lighting',
    description: 'Ceiling, wall and task lighting, including fittings for fitted kitchens.',
    children: [
      { slug: 'ceiling-lights', name: 'Ceiling Lights', description: 'Chandeliers, pendants and flush fittings.' },
      { slug: 'wall-lights', name: 'Wall Lights', description: 'Sconces and picture lights.' },
      { slug: 'lamps', name: 'Lamps', description: 'Table and floor lamps.' },
      { slug: 'under-cabinet', name: 'Under-cabinet & Strip', description: 'Task lighting for worktops and shelving.' },
    ],
  },
  {
    slug: 'storage-organization',
    name: 'Storage & Organization',
    description: 'Shelving, racks and organisers for every room.',
    children: [
      { slug: 'shelving', name: 'Shelving', description: 'Wall and freestanding shelves.' },
      { slug: 'pantry-organisers', name: 'Pantry Organisers', description: 'Pull-outs, racks and jars.' },
      { slug: 'wardrobe-storage', name: 'Wardrobe Storage', description: 'Hangers, boxes and inserts.' },
      { slug: 'baskets-boxes', name: 'Baskets & Boxes', description: 'Woven baskets and storage boxes.' },
    ],
  },
];

/** Flatten the tree into parent/child pairs for seeding and lookups. */
export function flattenTaxonomy(
  nodes: CategorySeed[] = CATEGORY_TAXONOMY,
  parentSlug: string | null = null,
): Array<{ node: CategorySeed; parentSlug: string | null; depth: number }> {
  const out: Array<{ node: CategorySeed; parentSlug: string | null; depth: number }> = [];
  const walk = (list: CategorySeed[], parent: string | null, depth: number) => {
    for (const node of list) {
      out.push({ node, parentSlug: parent, depth });
      if (node.children) walk(node.children, node.slug, depth + 1);
    }
  };
  walk(nodes, parentSlug, 0);
  return out;
}

export function featuredCategories(): CategorySeed[] {
  return CATEGORY_TAXONOMY.filter((category) => category.featured);
}

export function findCategory(slug: string): CategorySeed | null {
  return flattenTaxonomy().find((entry) => entry.node.slug === slug)?.node ?? null;
}

/** Ancestor chain for breadcrumbs, root first. */
export function categoryPath(slug: string): CategorySeed[] {
  const flat = flattenTaxonomy();
  const entry = flat.find((e) => e.node.slug === slug);
  if (!entry) return [];
  const path: CategorySeed[] = [entry.node];
  let parent = entry.parentSlug;
  while (parent) {
    const parentEntry = flat.find((e) => e.node.slug === parent);
    if (!parentEntry) break;
    path.unshift(parentEntry.node);
    parent = parentEntry.parentSlug;
  }
  return path;
}

/**
 * Nigerian states, used by the address form and delivery zones.
 * The 36 states plus the Federal Capital Territory.
 */
export const NIGERIAN_STATES = [
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'FCT - Abuja',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Lagos',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Oyo',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
] as const;

export type NigerianState = (typeof NIGERIAN_STATES)[number];

export function isNigerianState(value: string): value is NigerianState {
  return (NIGERIAN_STATES as readonly string[]).includes(value);
}

/**
 * Department code for each top-level category, used to build SKUs.
 *
 * This is the single authoritative mapping. `products.sku` is derived from the
 * department a product sits in — `UK-FUR-0006` is the sixth thing filed under
 * Furniture — so the prefix has to be decided in exactly one place or two
 * products in the same department end up with different codes.
 *
 * Keys are the ROOT category slugs above. Products attach to leaf categories
 * ("dining-tables"), so the prefix is resolved by walking up to the root first;
 * every leaf under Furniture is FUR, which is what makes the code mean
 * something to someone reading a packing list.
 *
 * Codes are permanent. Renaming a department is a label change; changing its
 * code would orphan every SKU already printed, quoted or filed against it.
 */
export const CATEGORY_SKU_PREFIX: Record<string, string> = {
  'kitchens-cabinets': 'KIT',
  'beds-bedroom': 'BED',
  'room-decorations': 'DEC',
  'womens-fashion': 'FSH',
  'home-electronics': 'ELC',
  'home-living': 'HOM',
  'kitchen-utensils': 'UTN',
  appliances: 'APP',
  furniture: 'FUR',
  lighting: 'LGT',
  'storage-organization': 'STO',
};

/**
 * Prefix used when a product's department has no code of its own.
 *
 * Admins can create categories at runtime, and a new department will not be in
 * the map above until someone adds it. Filing those under a general code is
 * the lesser evil: refusing to allocate a SKU would block product creation
 * outright, and inventing a code from the slug would risk two departments
 * silently colliding on the same three letters.
 */
export const FALLBACK_SKU_PREFIX = 'GEN';

/**
 * The department code for a root category slug.
 * Unknown slugs resolve to FALLBACK_SKU_PREFIX rather than throwing.
 */
export function skuPrefixForRootSlug(rootSlug: string | null | undefined): string {
  if (!rootSlug) return FALLBACK_SKU_PREFIX;
  return CATEGORY_SKU_PREFIX[rootSlug] ?? FALLBACK_SKU_PREFIX;
}
