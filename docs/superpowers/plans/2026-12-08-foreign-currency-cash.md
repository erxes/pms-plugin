# Foreign-currency cash payments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The desk takes cash in a foreign currency (USD, EUR…) on a folio kept in the property's currency, at core's rate for the day, and splits a bill across currencies.

**Architecture:** `pms_folio_payments` gets `currency`, `foreignAmount`, `foreignRefunded`, `rate` and `changeGiven`; `amount`/`paidAmount`/`refundedAmount` stay in the folio's currency, so balances, receipts and reports are unchanged. The rate comes from core (`exchangeRates.getActiveRate`). Drawer movements carry a currency and shifts count each currency. Accounting gets the payment as a voucher in its own currency.

**Tech Stack:** Express 5, oRPC, Drizzle, Postgres, zod, React (Module Federation remote), `@erxes/plugin-sdk`.

**Spec:** `docs/superpowers/specs/2026-12-08-foreign-currency-cash-design.md`

## Global Constraints

- Every table, index and constraint starts with `pms_`; migrations come from the schema (`schema-change` skill), `pnpm check:generated` must pass.
- Amounts are integers in the currency's smallest unit; digits come from `digitsOf(currency)` in `api/src/lib/money.ts`.
- Only `cash` takes a foreign currency. Staff never type a rate.
- A property with no foreign currencies turned on behaves exactly as today.
- No `any`, cast or `!`; parse input with zod. Run `vp run check` after each edit.
- Tests call the typed client (`clientAs(org)`) and assert what it answers, on real Postgres (`vp run test`).
- UI copy has Mongolian translations; pages pass axe in light and dark.

## Review Focus

- Guest hands over $100 for a ₮300,000 bill at 3,450: folio gets ₮300,000, drawer +$100 and −₮45,000 change, balance 0 (Task 3 test `gives change in tugrik`).
- No rate entered in core for today: the payment is refused with `NO_RATE`, nothing is recorded (Task 3).
- Full refund of a foreign payment after a partial one: the last refund takes exactly what is left in tugrik, no rounding remainder (Task 4 test `refunds the rest exactly`).
- Closing a shift that took dollars without counting dollars: refused with `COUNT_REQUIRED` (Task 6).
- Same idempotency key pressed twice with a rate change in between: one payment at the first rate (Task 3).

---

### Task 1: Foreign cash currencies in property settings

**Files:**

- Modify: `api/src/db/schema/property.ts` (`settingColumns`)
- Modify: `api/src/modules/settings/procedures/settings.ts:140-170`
- Create: migration via `pnpm db:generate`
- Test: `api/src/modules/settings/__tests__/settings.test.ts`

**Interfaces:**

- Produces: `settingsFor(tx, propertyId).cashCurrencies: string[]` (ISO 4217, upper case, default `[]`).

- [ ] **Step 1: Write the failing tests** — `it('turns on foreign cash currencies')`: `settings.update({ propertyId, cashCurrencies: ['USD', 'EUR'] })` then `settings.get` answers `cashCurrencies: ['USD', 'EUR']`. `it('refuses the property currency as a foreign one')`: `['MNT']` on an MNT property rejects with code `SAME_CURRENCY`. A code that is not three letters fails input validation.
- [ ] **Step 2: Run** `vp run test api/src/modules/settings` — Expected: FAIL.
- [ ] **Step 3: Implement** `cashCurrencies: text().array().notNull().default([])` in `settingColumns`; input `cashCurrencies: z.array(z.string().regex(/^[A-Z]{3}$/)).max(10).optional()` with duplicates removed; refuse the property's currency.
- [ ] **Step 4: Generate the migration** with `pnpm db:generate`, then `pnpm check:generated` and `pnpm check:rls` — Expected: PASS.
- [ ] **Step 5: Run** the tests — Expected: PASS. **Commit** `Let a property accept foreign currencies in cash`.

### Task 2: Rate from core and the quote

**Files:**

- Modify: `api/src/core.ts` (scopes: add `'exchange_rates:read'` with a comment naming `modules/folios/services/foreign.ts`)
- Create: `api/src/modules/folios/services/foreign.ts`
- Modify: `api/src/lib/money.ts`
- Modify: `api/src/test/fake-core.ts`, `api/src/test/fake-org-data.ts` (rates per org)
- Modify: `api/src/modules/folios/procedures/payments.ts` (new `quote`)
- Test: `api/src/modules/folios/__tests__/foreign-cash.test.ts`

**Interfaces:**

- Produces: `convert(foreignMinor: number, from: string, rate: number, to: string): number` in `money.ts` — `Math.round(foreignMinor / 10**digitsOf(from) * rate * 10**digitsOf(to))`.
- Produces: `rateFor(tx: Tx, orgId: string, folio: FolioRow, currency: string): Promise<number>` in `foreign.ts` — checks `currency` is in `cashCurrencies` (else `CURRENCY_OFF`), calls `core.forOrg(orgId).exchangeRates.getActiveRate({ date: new Date().toISOString(), rateCurrency: currency, mainCurrency: folio.currency })`; null → `fail('NO_RATE', "Enter today's <CUR> rate in Settings › Exchange rates")`.
- Produces: test helper `setRate(org: string, currency: string, rate: number | null)` in `fake-core.ts`.
- Produces: procedure `payment.quote({ folioId, currency, amount })` → `{ currency, amount, rate, converted }` (reads, `paymentManage`).

- [ ] **Step 1: Write the failing tests** — `quote` with `setRate(org, 'USD', 3450)` and `amount: 10000` (USD 100.00) answers `converted: 34500000`, `rate: 3450`; with no rate set answers `NO_RATE`; with USD not in `cashCurrencies` answers `CURRENCY_OFF`. JPY (0 digits) `amount: 1000`, rate 23.5 → `converted: 2350000`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `convert`, `rateFor`, the fake rates and `quote`.
- [ ] **Step 4: Run** — Expected: PASS. **Commit** `Quote foreign cash at core's rate`.

### Task 3: Record a foreign cash payment

**Files:**

- Modify: `api/src/db/schema/folios.ts` (`folioPayments`), `api/src/db/schema/shifts.ts` (`drawerMovements.currency`)
- Modify: `api/src/modules/folios/services/record.ts`, `api/src/modules/folios/procedures/payments.ts` (`record`)
- Modify: `api/src/modules/shifts/services/shifts.ts` (`addMovement`, `shiftTotals`)
- Test: `api/src/modules/folios/__tests__/foreign-cash.test.ts`

**Interfaces:**

- Consumes: `rateFor`, `convert` (Task 2), `cashCurrencies` (Task 1).
- Produces columns on `folioPayments`: `currency: text()` (null = folio's), `foreignAmount: money()`, `foreignRefunded: money().notNull().default(0)`, `rate: numeric({ precision: 18, scale: 6, mode: 'number' })`, `changeGiven: money().notNull().default(0)`. Check constraint `pms_folio_payments_foreign_check`: currency, foreignAmount and rate are all null or all set.
- Produces `drawerMovements.currency: text()` (null = property's; `amount` is in that currency). `shiftTotals` returns `{ method, currency: string | null, amount }[]`; `expectedCash` sums only `currency === null`.
- Produces `payment.record` input: optional `currency` and `change` (`Money`, default 0). With `currency`, `amount` is the foreign minor amount received.

- [ ] **Step 1: Write the failing tests**
  - `records dollars on a tugrik folio`: rate 3450, record `{ method: 'cash', currency: 'USD', amount: 10000 }` → payment `amount: 34500000`, `foreignAmount: 10000`, `currency: 'USD'`, `rate: 3450`; folio balance drops by 34500000.
  - `gives change in tugrik`: balance 30000000, `amount: 10000, change: 4500000` → payment `amount: 30000000`, `changeGiven: 4500000`, balance 0; with cash shifts on, the shift's totals hold `{ cash, USD, 10000 }` and `{ cash, null, -4500000 }`.
  - `splits a bill`: $50 then the rest in card → two payments, balance 0.
  - `refuses a foreign card payment`: `method: 'card', currency: 'USD'` → `FOREIGN_CASH_ONLY`.
  - `refuses change worth the whole payment`: `change >= converted` → `CHANGE_TOO_MUCH`.
  - `refuses without a rate`: no rate → `NO_RATE`, folio has no payments.
  - `keeps the first rate for one key`: record with key K at 3450, `setRate(org,'USD',3500)`, record K again → one payment, `rate: 3450`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the columns and migration; in `recordPayment`, when `currency` is set and differs from `folio.currency`: refuse non-cash, get the rate, `amount = convert(...) - change`; save the foreign fields; the shift gets `+foreignAmount` in `currency` and, when `change > 0`, `-change` in the property currency (both `kind: 'payment'`, same `paymentId`). The idempotency lookup runs before the rate is fetched. Audit `changes` include `currency`, `foreignAmount`, `rate`.
- [ ] **Step 4: Run** `vp run test api/src/modules/folios api/src/modules/shifts` — Expected: PASS, existing tests unchanged. **Commit** `Record cash in a foreign currency`.

### Task 4: Refund a foreign cash payment

**Files:**

- Modify: `api/src/modules/folios/services/record.ts` (`refundPayment`), `api/src/modules/folios/procedures/payments.ts` (`refundRecorded`)
- Test: `api/src/modules/folios/__tests__/foreign-cash.test.ts`

**Interfaces:**

- For a payment with `currency`, `refundRecorded.amount` is in that currency; `method` other than `cash` is refused with `FOREIGN_CASH_ONLY`. The folio amount is `convert(amount, currency, payment.rate, folio.currency)`, except when `foreignRefunded + amount === foreignAmount`, which takes exactly `paidAmount - refundedAmount`. Over what is left → `REFUND_TOO_MUCH` with `left` in the foreign currency.

- [ ] **Step 1: Write the failing tests** — `refunds dollars at the payment's rate`: $100 at 3450, refund 4000 → `foreignRefunded: 4000`, `refundedAmount: 13800000`, shift movement `-4000` USD. `refunds the rest exactly`: $100 at 3450.123 paid, refund 3333 then 6667 → `refundedAmount === paidAmount`, status `refunded`. A payment with `changeGiven` caps the foreign refund at `foreignAmount` and the folio refund at `paidAmount`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** in `refundPayment`.
- [ ] **Step 4: Run** — Expected: PASS. **Commit** `Refund foreign cash in its currency`.

### Task 5: Accounting vouchers in the payment's currency

**Files:**

- Modify: `api/src/modules/accounting/documents.ts` (`paymentsOf`)
- Test: `api/src/modules/folios/__tests__/ledger-payments.test.ts`

**Interfaces:**

- A payment with `currency`: its `folio_payment` document has `currency: payment.currency` and `payments: [{ type: 'cash', amount: majorAmount(foreignAmount, currency) }]`; each refund document likewise in the foreign currency, from the change in `foreignRefunded`. `changeGiven > 0` adds an `advanceOut` document `docType: 'folio_refund'`, `docId: '<paymentId>:change'`, in the folio's currency, dated with the payment.

- [ ] **Step 1: Write the failing test** — `posts dollars as a USD voucher`: $100 with ₮45,000 change → postings hold `{ operation: 'advanceIn', document.currency: 'USD', payments: [{ type: 'cash', amount: 100 }] }` and `{ operation: 'advanceOut', currency: 'MNT', payments: [{ type: 'cash', amount: 45000 }] }`; a $40 refund posts `advanceOut` USD 40.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** in `paymentsOf`; refund diffing uses `foreignRefunded` for foreign payments (the previous-refund map keys on the doc id as today).
- [ ] **Step 4: Run** — Expected: PASS. **Commit** `Post foreign cash to Accounting in its currency`.

### Task 6: Count each currency on a cash shift

**Files:**

- Modify: `api/src/db/schema/shifts.ts` (`drawerShifts.foreignCounts`)
- Modify: `api/src/modules/shifts/services/shifts.ts`, `api/src/modules/shifts/procedures/shifts.ts`, `api/src/modules/shifts/models/model.ts`
- Test: `api/src/modules/shifts/__tests__/shifts.test.ts`

**Interfaces:**

- `drawerShifts.foreignCounts: jsonb().$type<ForeignCount[]>().notNull().default([])`, `ForeignCount = { currency: string; openingExpected: number; openingCounted: number; closingExpected: number | null; closingCounted: number | null; leftInDrawer: number | null }`; the `Shift` schema overrides it with a zod schema of that shape.
- `leftInDrawers` answers `(drawerId) => { cash: number; foreign: { currency: string; amount: number }[] }`.
- `expectedForeign(shift, totals): { currency: string; amount: number }[]` — opening counts plus movements per currency.
- `describeShifts` adds `expectedForeign`.
- `shift.open` input adds `foreign: { currency, counted }[]` (default `[]`); `shift.close` adds `foreign: { currency, counted, leftInDrawer }[]`. Required currencies: the property's `cashCurrencies` plus any with a non-zero expected amount; a missing one → `COUNT_REQUIRED` with `currency`. A differing count without reason → `REASON_REQUIRED`.
- `shift.moveCash` adds optional `currency` (must be in `cashCurrencies`); `NOT_ENOUGH_CASH` checks that currency.

- [ ] **Step 1: Write the failing tests** — `counts dollars at close`: open with `foreign: [{ USD, 0 }]`, take $100, close with `foreign: [{ USD, counted: 10000, leftInDrawer: 0 }]` → `foreignCounts[0].closingExpected: 10000`; the next shift's opening expects USD 0. `refuses a close without the dollar count` → `COUNT_REQUIRED`. `asks why dollars are short` → `REASON_REQUIRED`. `leaves dollars for the next shift`: leftInDrawer 5000 → next open expects 5000.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**; announcements (`services/announce.ts`) mention a foreign difference like the tugrik one.
- [ ] **Step 4: Run** — Expected: PASS. **Commit** `Count foreign cash on shifts`.

### Task 7: UI — settings, payment form, payment list, refund

**Files:**

- Modify: the property settings payments section in `ui/src/modules/settings` (where `paymentMethods` is edited)
- Modify: `ui/src/modules/folios/components/PaymentForms.tsx` (`RecordPaymentForm`), `PaymentDone.tsx`, `FolioPayments.tsx`, `PaymentReturns.tsx`
- Modify: `ui/src/modules/folios/utils/paymentValues.ts`
- Test: the folio UI tests next to these components (rendered page)

**Interfaces:**

- Consumes: `settings.cashCurrencies`, `payment.quote`, `payment.record` (`currency`, `change`), payment fields from Task 3, `refundRecorded` (Task 4).

- [ ] **Step 1: Write the failing tests** — the cash form on a property with USD on shows a currency select (MNT, USD); choosing USD and typing 100 shows "345,000₮" and change "45,000₮" against a ₮300,000 due (quote mocked); submitting sends `{ currency: 'USD', amount: 10000, change: 4500000 }`. The payment list shows `$100.00 · 3,450`. With no currencies on, no select renders.
- [ ] **Step 2: Run** `vp run test ui/src/modules/folios` — Expected: FAIL.
- [ ] **Step 3: Implement** per core's ui-patterns skill (no hand-made cards or dialog forms); the currency select only for `cash`; change defaults to `max(0, converted − due)` and is editable; a `NO_RATE` error shows its message with a link to core's Settings › Exchange rates. Settings: a multi-select of currency codes. Refund form takes the amount in the payment's currency. Add Mongolian translations.
- [ ] **Step 4: Run** tests and `vp run check` — Expected: PASS. **Commit** `Take foreign cash at the desk`.

### Task 8: UI — shift counts per currency

**Files:**

- Modify: `ui/src/modules/shifts/components/OpenShiftPanel.tsx`, `CloseShiftPanel.tsx`, `CashPanel.tsx`, `ShiftBar.tsx`, `ShiftMovements.tsx`

- [ ] **Step 1: Write the failing tests** — opening and closing panels show one count field per currency in `cashCurrencies` plus any expected; the close panel shows expected USD; cash in/out has a currency select; movements show their currency.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**, with translations.
- [ ] **Step 4: Run** — Expected: PASS. **Commit** `Count each currency in the drawer`.

### Task 9: Docs and verify

**Files:**

- Modify: `docs/architecture.md` (payments and cash shifts sections)

- [ ] **Step 1:** Add to `docs/architecture.md`: cash in a currency the property accepts is converted at core's rate for the day; the payment keeps currency, amount and rate; change goes back in the property's currency; refunds go back in the payment's currency at its rate; shifts count each currency; Accounting gets the voucher in that currency.
- [ ] **Step 2:** Run `vp run check`, `vp run test`, `pnpm check:rls`, `pnpm build` — Expected: all PASS.
- [ ] **Step 3:** Use the `verify` skill: on the remote dev server, set a USD rate in core, turn USD on, take $100 on a ₮300,000 folio with change, refund $40, close the shift counting dollars; check the Accounting postings.
- [ ] **Step 4: Commit** `Document foreign cash payments`.
