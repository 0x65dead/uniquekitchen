# Backend gaps — what the native app needs and the server does not have

Written while building the native Android app (Phase 0, 2026-10-13). Each item
is something the app's spec asks for that **cannot be built honestly against
today's backend**. Nothing here is faked in the app: where a capability is
missing, `GET /api/mobile/v1/config` reports it as false and the app omits the
control rather than showing a button that does nothing.

Ordered by what blocks the most user-visible behaviour.

---

## 1. Back-in-stock notifications ("Notify me") — BLOCKING a specified feature

**Spec:** the PDP must offer "Notify me" for an out-of-stock product, and a
sold-out PDP must replace the CTA with a disabled "Out of stock" plus notify
and similar-items actions.

**Today:** there is no table, no endpoint and no sender. `products` /
`inventory` record stock; nothing records *interest* in stock.

**Why it is not faked:** a button that accepts a tap and discards it is worse
than no button — the customer stops watching the product because they believe
they will be told. `config.capabilities.stockNotifications` is `false`, so the
app shows "Out of stock" with "See similar" and no notify affordance.

**Contract, if implemented.** Migration:

```sql
CREATE TABLE stock_notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id   uuid REFERENCES product_variants(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES users(id) ON DELETE CASCADE,
  email        citext,
  created_at   timestamptz NOT NULL DEFAULT now(),
  notified_at  timestamptz,
  -- One request per person per line. A customer who taps twice is one
  -- interest, not two emails.
  CONSTRAINT stock_notifications_identified
    CHECK (user_id IS NOT NULL OR email IS NOT NULL)
);
CREATE UNIQUE INDEX stock_notifications_user_line
  ON stock_notifications (
    product_id,
    coalesce(variant_id, '00000000-0000-0000-0000-000000000000'),
    user_id
  )
  WHERE user_id IS NOT NULL AND notified_at IS NULL;
```

Endpoints:

```
POST   /api/mobile/v1/products/{slug}/notify-me   {variantId?, email?}  → 202 {watching:true}
DELETE /api/mobile/v1/products/{slug}/notify-me   {variantId?}          → 200 {watching:false}
```

The send belongs on the **inventory write path**
(`src/server/catalogue-admin.ts`, wherever `inventory.quantity` rises above
`reserved`), queued through the existing `notifications.ts` outbox — never on a
sweep and never on a read. Then flip `capabilities.stockNotifications` to true
and the app's control appears with no further client change.

---

## 2. Which order events send a push — BLOCKING push notifications entirely

**Spec:** FCM order notifications, with deep links into the order.

**Today:** the device half is complete (`mobile_devices`,
`POST /api/mobile/devices`, token rotation) and the app can receive and route a
message. **Nothing sends one.** There is no FCM server credential path, no
sender, and no decision about which of the states in
`src/lib/order-state.ts` is worth interrupting somebody for.

That last part is a business decision before it is code. The honest default is
narrow:

| Event | Push? |
|---|---|
| `payment.paid` (webhook-confirmed) | yes — it is the one the customer is waiting for |
| `fulfilment → SHIPPED` | yes |
| `fulfilment → OUT_FOR_DELIVERY` | yes |
| `fulfilment → DELIVERED` | yes |
| `payment → FAILED` / `EXPIRED` | yes, carrying the retry action |
| `refund.settled` | yes |
| everything else (`CONFIRMED`, `PROCESSING`, `READY_TO_SHIP`) | no |

The trigger must be the existing ledger in `src/server/order-events.ts` — a
notification has to follow a real recorded state change, not a poll that
noticed a difference. Needs: an FCM server credential, a `push_outbox` table
(or reuse of the email outbox pattern), and a sender task alongside
`POST /api/tasks/send-emails`.

Until then the app requests `POST_NOTIFICATIONS` **only after sign-in** and
registers its token, so the device side is ready; it promises nothing in the UI.

---

## 3. No customer-facing order cancellation

**Spec:** the order detail screen shows "the next action".

**Today:** `customerCanCancel()` exists in `src/lib/order-state.ts` and is
*unused by any customer path*. The only cancel/refund entry point is
`requestRefundAction` in `src/app/_actions/admin.ts`, which is staff-only. The
website has the same gap, so this is not a regression — but it means the next
action on an unpaid order is "Pay" or nothing, and a customer who wants out has
to use WhatsApp.

If implemented: `POST /api/mobile/v1/orders/{orderNumber}/cancel`, guarded by
`customerCanCancel(...)`, writing through the same transition assertions and
releasing reserved stock the way the expiry sweep does.

---

## 4. A guest cannot attach photos to a kitchen enquiry

**Spec:** keep the fitted-kitchen questionnaire, including its photo step.

**Today:** `POST /api/media/signed-url` requires a session (`currentUser()`,
20 uploads/hour). The enquiry itself is deliberately open to guests — the
service is offered without an account — so a guest reaches step 7 and can
upload nothing. `kitchenEnquirySchema` accepts up to ten `mediaIds` a guest can
never obtain.

The app's honest behaviour: the photo step says photos need an account and
offers to continue without them. Either loosen the upload route for
`entityType = 'kitchen_request'` behind a stricter rate limit and a quarantined
visibility, or accept that photos are a signed-in feature and say so on the web
too.

---

## 5. Operational, not code: the catalogue is nearly empty

Recorded because it changes what can be *verified*, not what can be built:

| Table | Rows | Consequence |
|---|---|---|
| `products` (PUBLISHED) | 6 | rails and the PLP are thin; paging is untestable against real data |
| `product_variants` | 0 | the variant sheet, the "unresolved variant ⇒ no quick add" rule and sold-out-variant states have **no seeded data** — they are covered by unit tests and fixtures only |
| `delivery_zones` | 0 | every delivery quote returns `configured:false`. The app says "Delivery confirmed at checkout", which is honest, but no customer ever sees a fee |
| `reviews` | 1 | the PDP reviews block shows its empty state by default |

The zones row is a launch blocker for the web app as much as the native one: a
storefront that cannot quote delivery cannot quote a total.

---

## 6. Smaller contract notes

- **Guest order access survives only as long as the cookie.** Guest orders are
  reachable through the signed `uk_orders` cookie, which the app keeps in its
  own CookieJar. Clear the app's data or reinstall and a guest loses every
  order. The web has the same property. A lookup by order number + email +
  phone (rate-limited, with a uniform failure answer) would fix both; it does
  not exist.
- **`POST /api/mobile/v1/auth/sign-up` cannot sign the customer in.**
  `registerCustomer` deliberately creates no session, so that a duplicate
  address is indistinguishable from a new one. The app therefore shows "check
  your email" and a sign-in form rather than dropping the new customer straight
  into the shop. That is the correct trade; it is listed so it is not mistaken
  for a bug.
- **No payment-method list from the provider.** The three payins options the
  app offers are a list mirrored from
  `src/app/orders/[orderNumber]/pay/page.tsx` and verified in
  `docs/DLOCAL-VERIFIED.md`. dLocal is not asked what it has enabled, so a
  method disabled merchant-side fails at the provider rather than being hidden.
  For dLocal Go the app shows no chooser at all, which is correct — Go takes no
  method id.

---

## 7. The kitchen questionnaire's option lists are duplicated in Kotlin

**Added 2026-10-14, while building the native feature layer.**

`kitchenEnquirySchema` validates `layout`, `style`, `material` and `timeline`
against zod enums defined in `src/lib/kitchen.ts`. Nothing exposes those lists
over HTTP: `GET /api/mobile/v1/config` carries capabilities, the Nigerian state
list and the media ladder, but not these.

So the app transcribes them, in
`app-android/feature/design/src/main/java/com/uniquekitchen/app/feature/design/KitchenChoices.kt`,
with the labels and hints copied verbatim so both clients ask the same question
in the same words. That file is a second copy of a contract: a value added
server-side without being added there is an option the app never offers, and a
value *renamed* server-side becomes a 400 the customer cannot fix.

**Contract, if implemented.** Add to `GET /config`:

```json
{
  "kitchen": {
    "layouts":    [{"value": "L_SHAPE", "label": "L-shaped", "hint": "Two walls meeting at a corner."}],
    "styles":     [],
    "materials":  [],
    "timelines":  [],
    "appliances": ["Oven", "Hob"]
  }
}
```

`LAYOUT_CHOICES`, `STYLE_CHOICES`, `MATERIAL_CHOICES`, `TIMELINE_CHOICES` and
`APPLIANCE_CHOICES` already exist in `src/lib/kitchen.ts` in exactly that
shape — the serialiser is one spread each. The app would then render whatever
the server sends, and the Kotlin file could be deleted.

Until then the server's refusal is the backstop, and the app shows the
refusal's own wording rather than guessing.

---

## 8. `position` on a serialised category cannot express "absent"

Minor, and recorded because it cost a real bug in the native browse cache.

`listCategories` sorts (`ORDER BY c.position, c.name`) and `serialiseCategory`
sends `position`, so the wire order *is* catalogue order. But the client-side
DTO defaults the field to `0` when it is missing, which makes a genuine
first-position `0` and an absent value the same number. The native cache
initially stored `dto.position` directly with a fallback for "absent", two rows
tied, and `ORDER BY position` then chose between them arbitrarily — the home
screen's departments came back in a different order than the server sent.

The app now stores the response's own array index, which is unambiguous
precisely because the server already sorted. No server change is needed; it is
written down so the next client does not repeat it.
