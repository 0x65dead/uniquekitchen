# Design system, accessibility and content honesty

Measured by me directly, with `scripts/contrast-check.py` (committed, rerunnable).
This replaces a sub-agent audit that produced nothing in 41 minutes on a
heavily-oversubscribed box.

---

## 1. The existing token system is good, and already solved the hard problem

`src/styles/tokens.css` is a real design-token system with a full light and dark
palette, spacing, radius, shadow, type scale and z-index layers — not ad-hoc
values. Two comments in it deserve quoting, because they show the author hit the
same wall I did and solved it the same way:

```css
--uk-brass-ink: #855f26;     /* brass, darkened until it passes AA on chalk */
--uk-on-dark-accent: #f0d9b4; /* brass, lightened until it passes AA on forest */
```

That is exactly the finding recorded independently in [DECISIONS.md](../DECISIONS.md)
D2: the literal logo brass cannot carry text and must be darkened for light
grounds and lightened for dark ones. It was already done here, and done
correctly — `brass-ink` measures **5.73:1** on white and `on-dark-accent`
measures **9.57:1** on forest.

**Consequence: D2 is revised.** I am not replacing this palette. Swapping in my
own would be a lateral move that breaks a working, tested system for no
accessibility gain — and brief §2.3 says protect what works. I will fix the two
genuine failures below and keep everything else.

## 2. Measured contrast — three real failures, all now fixed

Full output for all 28 pairs is reproducible via `python3 scripts/contrast-check.py`.

### A11Y-1 · P1 — `--uk-ink-subtle` fails AA in both themes — **RESOLVED (db3cc3e)**

| Theme | Pair | Measured | Required |
|---|---|---|---|
| Light | `#8d827a` on `#ffffff` | **3.75:1** | 4.5:1 |
| Dark | `#82766b` on `#1d1916` | **3.95:1** | 4.5:1 |

This is not theoretical. It is used as a `color:` in **12+ stylesheets**:
`ProductCard.module.css:72,130`, `Price.module.css:31`,
`Breadcrumbs.module.css:45`, `Pagination.module.css:53,62`,
`FilterPanel.module.css:111`, `CartLineControls.module.css:43`,
`orders/[orderNumber]/page.module.css:132`, `.../pay/page.module.css:143`,
`.../pay/return/page.module.css:68`, `browse.module.css:188`.

Among the text it carries: the SKU on a product card, and the struck-through
compare-at price in `Price.module.css`. So the least readable text on the site
includes a price.

On a mid-range Android screen in Nigerian daylight — the exact target user —
3.75:1 is the difference between reading a SKU and giving up.

*Fix:* darken to **≥4.5:1** in both themes. Light needs roughly `#736962`;
dark needs roughly `#9a8d81`. One token, two values, no markup changes.

### A11Y-2 · P1 — `--uk-forest` as a foreground fails badly in dark mode — **RESOLVED (db3cc3e)**

| Theme | Pair | Measured | Required |
|---|---|---|---|
| Light | `#16362c` on `#ffffff` | 13.14:1 | 4.5:1 — fine |
| **Dark** | `#2c6a56` on `#1d1916` | **2.75:1** | 4.5:1 |

Used as a text or border colour in `TapBarNav.module.css:40`,
`SiteHeader.module.css:62`, `FilterPanel.module.css:26`,
`p/[slug]/page.module.css:57`, `ProductImage.module.css:39`.

The worst instance is concrete and easy to picture: `TapBarNav.module.css:40` is
`.tab[data-current]`, the **active tab indicator in the bottom bar**, against
`.bar { background: var(--uk-surface) }` (line 11). In dark mode a phone user
cannot tell which tab they are on — at 2.75:1 the "current" state is nearly
invisible. Dark mode is automatic (`prefers-color-scheme`), so this hits every
user whose phone is set to dark, which in this market is a lot of them.

*Fix:* the palette already contains the right answer. Dark mode should use a
lighter forest for foregrounds — the existing `--uk-brass-ink` dark value
(`#e2bb86`, 9.72:1) or a new `--uk-forest-fg` lightened to pass. `--uk-forest`
stays as-is for *backgrounds*, where it is correct.

### A11Y-3 · P1 — every form control boundary fails 1.4.11 — **RESOLVED (this pass)**

**This finding is a correction to my own audit.** The section below originally
recorded `--uk-line-strong` as a non-failure on the grounds that 1.4.11 does not
cover decorative separators. That reasoning is right for separators. It is wrong
here, because I never checked what else the token painted: `--uk-line-strong` was
also the 1px border of **every form control in the app**.

| Theme | Pair | Measured | Required |
|---|---|---|---|
| Light | `#d3c8b8` on `#ffffff` | **1.65:1** | 3:1 |
| Dark | `#453a2e` on `#1d1916` | **1.58:1** | 3:1 |

1.4.11 exempts a control whose boundary is not needed to identify it. That
exemption does not apply, and the proof is in the fills: the checkout form card
is itself `--uk-surface` (`CheckoutForm.module.css:32`) and so are the inputs
inside it, so the fill contrast between a field and its own container is
**1.00:1**. The border is the *only* visual telling a customer where the field
is. On the checkout page that means name, phone, address and delivery state.

Affected, all now on a compliant token:

| Site | Control |
|---|---|
| `globals.css:327` | `.uk-input` / `.uk-select` / `.uk-textarea` — the six checkout fields |
| `globals.css:257` | `.uk-button--secondary` — fill is `transparent`, so the border is all there is |
| `AddToCartForm.module.css:24` | quantity and variant selects |
| `FilterPanel.module.css:53` | filter select and text input |
| `FilterPanel.module.css:162` | `.sort:hover` |
| `CartLineControls.module.css:15` | cart quantity stepper |
| `pay/page.module.css:84` | `.method:hover` — payment-method choice |

*Fix applied:* a new `--uk-line-control` (`#a38c6b` light 3.22:1, `#7a6751` dark
3.23:1) carries control boundaries. `--uk-line` and `--uk-line-strong` keep their
soft values for dividers and container edges, so the design does not turn into a
spreadsheet — which was the legitimate half of the original note.

### Still not a failure — recorded so it is not "fixed" later

`--uk-line` (1.35:1) and `--uk-line-strong` (1.65:1) remain far below 3:1 **where
they draw dividers and container edges, and that is correct.** 1.4.11 covers the
boundary of a control, not a hairline rule between blocks of content. Two uses
were checked and deliberately left alone:

- `cart/page.module.css:99` — `.line[data-available='no']`. A container, not a
  control; the out-of-stock state is carried by `--uk-surface-sunken` and the
  text, not by the border.
- `EmptyState.module.css:7` — a dashed decorative border.

An automated axe run will still surface these two. Acting on them would be a
mistake.

`--uk-ink-inverse on --uk-forest` also fails in dark (2.94:1), but
`--uk-ink-inverse` appears **only in `tokens.css`** and is never used in any
component — re-verified this pass with a full-tree grep: zero `var()`
references. Theoretical, not a defect. Worth deleting or wiring correctly.

### How all three survived a green test suite

`tests/unit/tokens.test.ts` checked token *integrity* — that no component
references an undeclared property — and never once checked *legibility*. Both
kinds of bug are invisible in review; only one of them was tested for. The suite
now carries a contrast table and a check that the two dark blocks agree, and
both assertions were mutation-tested: reverting each token to its old value
turns the suite red with the measured ratio in the message.

## 3. Components, dark mode and tap targets

**Client/server split:** only 2 of 18 components are client components
(`AddToCartForm`, `TapBarNav`), both justified. This is a good ratio and needs
no change.

**Tap targets:** the bottom tab bar measures **72 × 60px** per tab
(`--uk-tapbar-height: 60px`, `tokens.css:162`; five tabs across 360px). Well
above the 44 × 44 minimum. The label is `0.66rem` (~10.5px), which is small, but
it sits under an icon with a 60px target — acceptable, and standard practice.

**The fixed bar does not cover content.** `layout.module.css:7` reserves
`calc(var(--uk-tapbar-height) + env(safe-area-inset-bottom, 0px))` and releases
it at the breakpoint where the bar hides (line 12); the bar itself also honours
`env(safe-area-inset-bottom)` (`TapBarNav.module.css:13`). That is exactly right,
iPhone home-indicator included. *I initially suspected an overlap from a
full-page screenshot where the fixed bar renders mid-page — that was a capture
artifact, not a bug.*

## 4. TODO — not yet verified

Honest gaps, so nothing here is mistaken for a clean bill of health:

- Heading order per page (`h1` uniqueness, skipped levels)
- Form labels, `aria-describedby` on errors, `aria-live` regions
- `:focus-visible` coverage and any `outline: none` without replacement
- `prefers-reduced-motion` handling
- Full hard-coded-hex count outside the token system
- Keyboard traps
- Mobile-first vs desktop-first media-query audit

## 5. Content honesty

Complete, and it found three live defects. Written up in full in
[AUDIT.md §9](../AUDIT.md) — summarised here:

- **H-1 · P1** — "What Nigerian homes are buying most" over a hand-set
  `is_bestseller` flag, on a shop where no payment has ever completed.
- **H-2 · P1** — invented strike-through prices on six products; the homepage
  renders one live.
- **H-3 · P0** — invented delivery windows, a 7-day returns period and six
  warranty claims across the **entire** catalogue.

Confirmed clean: no fabricated reviews, star ratings, testimonials, countdown
timers, "only N left", "X people viewing", or invented trust badges anywhere.

---

## Top risks

1. **P0 · H-3** — the whole catalogue makes delivery, returns and warranty
   promises nobody agreed to. Legally binding representations from seed data.
2. **P1 · A11Y-2** — the active tab indicator is invisible in dark mode
   (2.75:1). Phone users cannot tell where they are.
3. **P1 · A11Y-1** — `ink-subtle` fails AA in both themes across 12+
   stylesheets, including a price.
4. **P1 · H-2** — live strike-through discounts that never happened.
5. **P1 · H-1** — a bestseller claim on a shop that has sold nothing.
