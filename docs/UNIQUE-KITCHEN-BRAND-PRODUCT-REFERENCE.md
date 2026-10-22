# Unique / Unique Kitchen — Brand, Product & Empty-State Reference

**Purpose:** A shared factual reference for the Unique Kitchen brand, product offering, digital storefront and existing visual identity. This document provides context for the graphic design, app UI/UX and product design teams. It is reference material, not a task list or prescribed creative solution.

**Repository:** [0x65dead/uniquekitchen](https://github.com/0x65dead/uniquekitchen)  
**Web brand:** Unique Kitchen  
**Android launcher name:** Unique

---

## 1. Brand overview

Unique Kitchen is a Nigeria-focused commerce brand for kitchens, home products, furniture, décor, fashion, electronics, appliances and everyday household items. It combines a broad product marketplace with a made-to-measure kitchen enquiry service.

The established storefront tagline is:

> Home • Living • Fashion • More

The storefront communicates a simple shopping proposition: products across home and lifestyle categories, prices in Nigerian naira, and delivery across Nigeria. The marketplace supports browsing across departments as well as discovering products through recommendations, deals and curated selections.

### Brand naming

- **Unique Kitchen** is the web/storefront brand name.
- **Unique** is the Android app's launcher name, chosen to remain short and legible on a home screen.
- The app's application ID is `com.uniquekitchen.app`.

The word “Kitchen” does not limit the business to kitchenware. The marketplace includes many home and lifestyle categories beyond the kitchen.

## 2. Market and customer context

- **Primary market:** Nigeria.
- **Currency:** Nigerian naira (₦).
- **Delivery context:** The storefront describes delivery across Nigeria.
- **Shopping context:** Mobile-first product discovery and shopping, alongside the web storefront.
- **Product range:** Everyday retail goods, home furnishings, appliances, fashion items and made-to-measure kitchen projects.

The brand context is practical and home-centred: people furnishing, organising, decorating and equipping their homes, buying household essentials, and exploring fashion and lifestyle products.

## 3. Visual identity references

### Primary brand colour

The repository's design-token file identifies orange as the primary brand colour.

| Token / role | Value | Context |
|---|---|---|
| Primary orange | `#FB9600` | Main brand accent |
| Primary hover | `#E68700` | Hover state |
| Primary active | `#CC7800` | Active state |
| Primary soft | `#FFF0D9` | Soft orange surface |
| Primary ink | `#7A4300` | Dark orange-associated text |
| On-primary | `#171310` | Foreground used on primary orange |
| Brass | `#B08240` | Supporting decorative accent |
| Brass ink | `#855F26` | Darker brass text |
| Clay / terracotta | `#B8492B` | Supporting warm accent |
| Clay soft | `#F6E2DB` | Soft clay surface |
| Main ink | `#171310` | Main text |
| White surface | `#FFFFFF` | Surface |
| Sunken surface | `#F2EDE5` | Warm neutral surface |
| Divider | `#E5DDD1` | Fine dividers |

**Source of truth:** [src/styles/tokens.css](https://github.com/0x65dead/uniquekitchen/blob/main/src/styles/tokens.css)

The token file also includes light/dark theme values and contrast-conscious text and status colours. Orange is the primary brand colour; brass and terracotta are supporting colours, not replacements for the primary orange. The requested orange app-icon background is also `#FB9600`.

### Typography

The current web design tokens use:

- **Fraunces** for display typography, including expressive headings.
- **Figtree** for interface and body typography.
- System fallbacks so text remains legible when webfonts cannot load.

**Sources:** [src/styles/fonts.css](https://github.com/0x65dead/uniquekitchen/blob/main/src/styles/fonts.css) and [src/styles/tokens.css](https://github.com/0x65dead/uniquekitchen/blob/main/src/styles/tokens.css).

### Existing illustration language

The web storefront already contains clean, stylised, geometric line illustrations for product departments. These include simplified product forms, outlines, warm accent details, depth and ground shadows. The department illustrations are not photographic product cut-outs.

**Source:** [src/components/CategoryIllustration.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/components/CategoryIllustration.tsx).

The previously discussed empty-state direction includes playful mascots or characters to make otherwise blank screens feel friendlier. This is a recorded creative direction, not a claim that a complete mascot system already exists in the product.

## 4. Product catalogue — department overview

The repository's canonical catalogue taxonomy contains **11 top-level departments**, with subcategories underneath. Previous brand discussions have described the broader range as 61 categories; the list below is the current canonical top-level taxonomy and its recorded subcategory families.

### 4.1 Kitchens & Cabinets
Fitted kitchens, cabinetry and worktops built to measure for Nigerian homes.

Includes fitted kitchens; base cabinets; wall cabinets; worktops and surfaces including granite, quartz and solid surfaces; kitchen sinks and taps; kitchen islands and breakfast bars.

### 4.2 Beds & Bedroom
Beds and bedroom furniture finished to order.

Includes bed frames; mattresses; wardrobes; bedsides and dressers; bedding and linen such as sheets, duvets, pillows and throws.

### 4.3 Room Decorations
Decorative and finishing pieces that shape a room.

Includes wall art; mirrors; rugs and carpets; curtains and blinds; vases and ornaments.

### 4.4 Women's Fashion
Fashion items sourced and finished in Nigeria.

Includes Atamfa/Ankara wax; lace including cord, guipure, French and beaded lace; fabrics including Adire, aso-oke, silk, chiffon and cotton; ready-to-wear; accessories such as gele, bags and jewellery.

### 4.5 Home Electronics
Electronics for the home and everyday use.

Includes televisions; audio and sound equipment; small electronics such as fans, irons and kettles; power and backup products including inverters and stabilisers.

### 4.6 Home & Living
Household products for day-to-day living.

Includes bath and laundry products; cleaning tools and household supplies; outdoor and garden products.

### 4.7 Kitchen Utensils
Cookware and tools used for cooking, baking, serving and storage.

Includes cookware such as pots, pans and casseroles; knives and chopping boards; bakeware; tableware including plates, glassware, cutlery and serving pieces; food storage, containers and flasks.

### 4.8 Appliances
Large and small appliances, with installation where applicable.

Includes cookers and hobs; refrigerators and freezers; washing machines; microwaves and ovens; extractors and cooker hoods.

### 4.9 Furniture
Living, dining and office furniture.

Includes sofas and seating; dining tables, chairs and sideboards; tables, coffee tables, desks and consoles; office furniture including desks, task chairs and shelving.

### 4.10 Lighting
Lighting for rooms, workspaces and fitted kitchens.

Includes ceiling lights, chandeliers and pendants; wall lights and sconces; table and floor lamps; under-cabinet and strip lighting.

### 4.11 Storage & Organization
Storage and organising products for different rooms.

Includes shelving; pantry organisers, pull-outs, racks and jars; wardrobe storage; baskets and boxes.

**Canonical source:** [src/lib/taxonomy.ts](https://github.com/0x65dead/uniquekitchen/blob/main/src/lib/taxonomy.ts). Category records live in the database and administrators may add categories at runtime; this taxonomy is the repository's canonical seed/reconciliation list, not a claim that the catalogue can never change.

## 5. Made-to-measure kitchen service

The marketplace includes a separate enquiry flow for made-to-measure kitchens. It is a service as well as a retail category.

The customer-facing journey described by the website is:
1. The customer submits a kitchen enquiry using eight short questions.
2. A designer contacts the customer to discuss the information and arrange a visit.
3. The room is measured on site.
4. A layout is drawn around the room, appliances, doors and windows.
5. A written quote is provided.
6. The kitchen is built to the approved drawing and installed.

The site intentionally does not promise a fixed price or timeline before the details of the project are known.

**Source:** [src/app/kitchen-design/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/kitchen-design/page.tsx).

## 6. Digital products and shopping experience

### Web storefront

The website is the main hosted storefront. Its home page features a marketplace introduction, department navigation, lightning deals, customer picks/best sellers, free-delivery picks, top picks and recommendations. It also includes product search, category browsing, product detail pages and filtering. The storefront communicates prices in naira and delivery across Nigeria.

**Source:** [src/app/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/page.tsx).

### Android application

- App launcher name: **Unique**.
- Application ID: `com.uniquekitchen.app`.
- The Android app hosts the storefront in a WebView and reuses the web shopping experience.
- The Android shell provides mobile integration such as navigation, deep links, offline fallback and native sharing.

**Source:** [docs/ANDROID.md](https://github.com/0x65dead/uniquekitchen/blob/main/docs/ANDROID.md).

### Customer account and commerce features

The codebase includes customer-facing experiences for sign-in and account creation, account overview, order history and order status, saved delivery addresses, wishlist, cart and checkout, product reviews, and product availability, price and stock states. These experiences are part of the product context even when a customer has not yet added data or completed a transaction.

## 7. Empty-state context in the current product

An empty state is shown when a screen has no relevant content to display. In the current storefront, different empty situations already have different meanings and wording.

### Cart
**Current heading:** “Your cart is empty”  
**Context:** The customer has not added products to the cart. The accompanying copy refers to kitchens, bedroom, décor, fashion and electronics, with prices in naira and delivery across Nigeria.  
**Source:** [src/app/cart/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/cart/page.tsx)

### Search with no matches
**Current heading pattern:** “Nothing matched ‘[search term]’”  
**Context:** The search returned no matching products. The message varies depending on whether filters are also active.  
**Source:** [src/app/shop/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/shop/page.tsx)

### Filters return no products
**Current heading:** “No items match those filters”  
**Context:** Products may exist, but the selected filters exclude all current results.  
**Source:** [src/app/shop/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/shop/page.tsx)

### A department has no products yet
**Current heading:** “Nothing here yet”  
**Context:** The department is being stocked. The existing copy acknowledges that the catalogue may not yet contain items in that department.  
**Source:** [src/app/shop/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/shop/page.tsx)

### Wishlist
**Current message:** “Your wishlist is empty. Explore products.”  
**Context:** A signed-in customer has not saved any products to their wishlist.  
**Source:** [src/app/account/wishlist/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/account/wishlist/page.tsx)

### Orders
**Current message:** “No orders yet. Browse the shop.”  
**Context:** The customer account has no order history.  
**Source:** [src/app/account/orders/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/account/orders/page.tsx)

### Saved addresses
**Current message:** “No saved addresses yet.”  
**Context:** No delivery address has been saved to the customer's account. The page explains that saved delivery addresses appear after checkout.  
**Source:** [src/app/account/addresses/page.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/account/addresses/page.tsx)

### Empty-state component

The storefront has a reusable `EmptyState` component that renders a heading, optional description and optional link. It is distinct from an error state: an empty screen can simply mean there is no data yet, rather than something having failed.

**Source:** [src/components/EmptyState.tsx](https://github.com/0x65dead/uniquekitchen/blob/main/src/components/EmptyState.tsx).

## 8. Brand and product facts at a glance

| Item | Current reference |
|---|---|
| Brand name on web | Unique Kitchen |
| Android launcher name | Unique |
| Tagline | Home • Living • Fashion • More |
| Primary market | Nigeria |
| Currency | Nigerian naira (₦) |
| Primary colour | `#FB9600` |
| Supporting colours | Brass and clay / terracotta |
| Display typeface | Fraunces |
| Interface typeface | Figtree |
| Main product scope | Home, kitchen, furniture, décor, fashion, electronics, appliances, lighting, storage and household products |
| Additional service | Made-to-measure kitchens |
| Existing category art | Stylised geometric line illustrations |
| Previously discussed empty-state direction | Playful mascots / characters |
| Main digital experiences | Web storefront and Android app |

## 9. Repository references

- [Design tokens](https://github.com/0x65dead/uniquekitchen/blob/main/src/styles/tokens.css)
- [Typography / font setup](https://github.com/0x65dead/uniquekitchen/blob/main/src/styles/fonts.css)
- [Canonical product taxonomy](https://github.com/0x65dead/uniquekitchen/blob/main/src/lib/taxonomy.ts)
- [Category illustrations](https://github.com/0x65dead/uniquekitchen/blob/main/src/components/CategoryIllustration.tsx)
- [Reusable empty-state component](https://github.com/0x65dead/uniquekitchen/blob/main/src/components/EmptyState.tsx)
- [Storefront home page](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/page.tsx)
- [Shopping and search empty states](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/shop/page.tsx)
- [Cart](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/cart/page.tsx)
- [Wishlist](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/account/wishlist/page.tsx)
- [Order history](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/account/orders/page.tsx)
- [Saved addresses](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/account/addresses/page.tsx)
- [Made-to-measure kitchen service](https://github.com/0x65dead/uniquekitchen/blob/main/src/app/kitchen-design/page.tsx)
- [Android app overview](https://github.com/0x65dead/uniquekitchen/blob/main/docs/ANDROID.md)

---

*This document records brand and product context visible in the repository and previously established brand discussions. Catalogue contents and product features may evolve as the live application changes.*
