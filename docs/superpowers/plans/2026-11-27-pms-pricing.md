# Property pricing rules implementation plan

## Goal and scope

Port the Loyalty pricing behavior demonstrated at Ekh Terelj to the Postgres PMS. A hotel can publish automatic prices for rooms, restaurant dishes and guest services. The desk and guest website must agree on the price. No production records or data migration are needed. Ekh Terelj had no existing plans to copy.

Legacy Tourism selected separate Loyalty plans for rooms, extra products and appointments. Here a hotel owns its rules and selects the applicable sale type. Core supplies product identities and the hotel supplies its currency and time zone. The current plugin SDK has no Loyalty pricing contract. Keeping the rules inside PMS avoids a synchronous dependency on another tenant or a Mongo installation.

## Rules and boundaries

- A named rule starts in draft and can be activated or archived. It targets one property and one of room, restaurant or service. Optional product selection narrows it; dishes also support their menu category. An excluded product never qualifies.
- A fixed final unit price, amount off or percentage off applies before tax. Alternatives compete on final price; choose the best eligible discount and apply it once. Floor percentage discounts to the smallest currency unit and keep prices nonnegative. Staff discounts remain separate and retain their existing permissions.
- Support quantity thresholds (including a minimum such as three and exact/every groups), a minimum pre-discount basket amount, optional validity dates, and a recurring property-local schedule with weekday, day-of-month and month filters. Compare order creation, pricing at checkout, or either. Overnight windows belong to their starting day. Calendar exclusions and the end of a time window have explicit boundaries.
- A room sale uses the stay length and the pre-discount stay subtotal. Test the booking clock for a promotion; existing seasonal nightly tariffs continue to use the date of the stay. An order for a service has one sale timestamp. On QR orders that timestamp is submission for payment. For open staff checks use the check creation time and the current pricing time; settlement freezes the charged price.
- Use property-wide or linked-product rules for rooms and services. Category rules use the restaurant menu category recorded in PMS. External Loyalty segments, brokers, POS/pipeline precedence, bundles, stock expiry, bonus-product fulfillment and sale-condition registries need data and workflows outside PMS. They are a separate integration scope. Do not create controls that cannot affect a sale.

## Implementation order

1. **Rules, persistence and administration API.** Add an org-isolated pricing-rules table, property foreign key, additive migration, typed settings, permission-checked member procedures and a deterministic evaluator. Use the existing pms.rate.manage permission. Publishing, archiving or editing an active price also requires pms.rate.publish. A read-only preview checks a saved draft against sample amounts and times. Query eligible rules once per property and sale type per operation. Test draft/active/archive, tenant isolation, property isolation, overlap, quantity and money boundaries, and time-zone rollover. Own paths: api/src/modules/pricing, api/src/db/schema/pricing.ts, api/src/router.ts, api/drizzle.
2. **Rooms.** Use the evaluator in rates/services/quote.ts and rates/services/fromPrice.ts; feed the same pricing context to searches and bookings. Keep stored nightly amounts on unchanged nights. Test rates, public availability, booking, a later expiry of the offer and unchanged historical amounts.
3. **Restaurant.** Quote complete baskets using original menu/check-line amounts, including split quantities of the same dish. Preserve original unit prices for open checks so repeated evaluation never compounds. Recompute after meaningful changes, before billing/settling, and on both sides of a split. Use the same pricing for QR orders, freeze it for payment/fulfillment and handle a free order without creating a zero-value gateway payment. Verify staff settlement, QR totals, idempotency and taxes. Reject a changed amount before settlement when a caller supplies the total it showed the customer.
4. **Guest services.** Resolve the single-unit public menu price and requested-quantity order price from the same evaluator. Persist the agreed unit price on the service order and let the folio consume that snapshot. Cover member and portal behavior, including a stale unit price supplied with the order.
5. **Member UI.** Make Pricing rules accessible from PMS, scoped to the chosen property and permission. Use translated, human-readable controls for scope, adjustments, thresholds and schedules. Allow a member to create a draft, edit, activate, archive or remove it. Keep the difference between a base rate and a promotional rule visible. Add practical examples and timing boundaries to docs/architecture.md and docs/public-api.md.
6. **Verification.** Run vp run check, tests against real Postgres, the migration/RLS checks, the production build and real Core/Playwright checks with synthetic data. Verify a saved rule after reload, a member denied access, and prices before and after activation. Keep evidence under .scratch.

## Review focus

- Property/tenant boundaries and the correct currency when fixed amounts are used.
- An order that crosses midnight, a weekly boundary or a blackout date.
- Repeated edits, invoice retries, split checks and promotions that make the balance zero.
- No double discount or second calculation of a price agreed on a booking or paid ticket.
- Old rows with no pricing rules and room types with no linked product continue to sell correctly.
