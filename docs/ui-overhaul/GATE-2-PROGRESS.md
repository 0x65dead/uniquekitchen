# Phase 2 — Home, and the gate that was dark

## Step 0 — turn the progressive-enhancement gate back on

`bad-day.spec.ts` could not run. Its setup needs a published, buyable product
**with variants**; this catalogue has 54 products, 52 archived, and the two
published ones have no variants between them. Four tests failed on the
precondition and twelve never ran — and it had been that way since before the UI
work started (verified at the `pre-phase-1` tag: identical 4 failed, 12 did not
run).

Per decision 3 the suite now brings its own product. `tests/support/fixtures.ts`
inserts one published product with three active variants and 40 units of stock
each, and takes it away afterwards. **No real product is published, unarchived or
edited.** Nothing below the fixture block in the spec changed — no assertion was
touched.

Two things were got wrong first and are worth recording:

- **The fixture was keyed per project.** `beforeAll` does not run once per
  project; with `fullyParallel` it runs in *every worker* that receives any of
  the file's tests, so two workers raced on the same SKU and one died on
  `duplicate key value violates unique constraint "products_sku_key"`. The key
  is now project **and** `parallelIndex`, which also stops two workers drawing
  down the same stock.
- **The zero-rows assertion was in the wrong place.** A worker cannot honestly
  assert "no fixture rows anywhere" while a sibling worker is still shopping. It
  moved to `global-teardown.ts`, which is the only thing that runs after every
  worker has finished. It also sweeps leftovers from a killed worker and throws
  if any survive.

Deleting the fixture is safe, and that was checked against the live schema rather
than assumed: `product_variants`, `inventory`, `cart_items`, `product_media`,
`product_delivery_options`, `reviews` and `wishlist_items` all cascade from
`products`, while **`order_items.product_id` is `ON DELETE SET NULL`**. The
orders `bad-day` really places keep their history and their own snapshot of what
was bought. Nothing deletes an order or an order item.

### What it caught within minutes: two Phase 1 regressions

| | Pre-phase-1 app | Phase 1 app |
|---|---|---|
| `losing the connection mid-purchase never claims a sale that did not happen` | pass | **fail** |
| `a refresh in the middle of shopping keeps the cart` | pass | **fail** |
| `a delivery state chosen before the JavaScript lands is not erased` | **fail** | **fail** |

Blame was assigned by running the *current* spec against a build of the
`pre-phase-1` tag on its own port, so the only variable was the application.

Both regressions were the **optimistic cart count**, and the second one is the
serious half:

- **Offline, a tap still moved the badge to 1.** Nothing had been added and
  nothing could be. The shop said otherwise.
- **On Slow 4G it lost real items.** The badge reached 1 while the POST was still
  in flight. A customer who believes the badge and navigates immediately cancels
  that request — the item is gone, having just been confirmed to them. The spec
  reloads at exactly that moment and the cart came back empty.

The second is why this was not fixed with a timeout or a cleverer
reconciliation. A predicted count tells someone an item is theirs before it is,
and acting on that belief is what destroys it. So the badge now shows the
server's count and nothing else: `CartProvider` is gone, `AddToCartForm` no
longer predicts, and `CartBadge` is a plain component with no hooks and no client
state — which means it reads correctly **before hydration**, which is the whole
point on this connection.

Instant feedback moved to where it can be honest: the button flips to "Adding…"
on the frame of the tap (13 ms measured) and the toast fires on a confirmed
success. The plan permits predicting counts; it does not require it, and the
evidence here says not to.

`bad-day` is now **14 passed, 2 failed** — byte-identical to the pre-phase-1
app, with the single remaining failure proven pre-existing.

### Still failing, pre-existing: the delivery state select

`a delivery state chosen before the JavaScript lands is not erased` fails on both
builds, waiting 90 s for `select[name="deliveryAddress.state"]`. It is checkout's
own, it predates this work, and **Phase 6 owns it** — that phase rebuilds the
state picker and must keep the native select as the no-JS path, which is exactly
what this test guards. It is fixed there, not patched here.
