# Cash Drawers and Shifts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members open and close counted shifts on named cash drawers; every desk payment and refund lands on a shift; a closed day lists its shifts.

**Architecture:** A new `api/src/modules/shifts` module owns drawers, shift periods, shifts and movements. The folio and restaurant procedures resolve the member's open shift and hand it to `recordPayment` / `refundPayment`, which write a movement beside the payment. Totals are sums over movements. The UI adds a settings section, a shift panel on the front desk and restaurant, a Shifts page and an expanding row in Reports › Day close.

**Tech Stack:** Express 5, oRPC, Drizzle on Postgres, zod; React, TanStack Query, erxes-ui; vite-plus test; Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-cash-shifts-design.md`

## Global Constraints

- Every table, index and constraint starts with `pms_`; every table has `org_id` with forced RLS (`pnpm check:rls`). Use the `schema-change` skill for the migration, `endpoint` for each procedure, `verify` before calling it done.
- Permissions start with `pms.`: `pms.shift.work`, `pms.shift.manage`.
- Shifts are off by default (`cashShifts = false`); with them off, no behaviour changes and no movement is written.
- A shift is never closed automatically. A closed shift's movements never change.
- One open shift per drawer; one open shift per member in the organisation.
- A drawer holds the property's currency. Money is minor units, signed on movements (in > 0, out < 0).
- Procedure names are public REST: name them once, as below.
- UI follows core's ui-patterns skill and CATALOG.md: lists and side panels, no hand-made cards, no dialog forms. Copy in English keys with Mongolian in `ui/src/i18n/mn.json`.
- `vp run check` after each edit; `vp run test` on real Postgres before each commit.

## Review Focus

1. A member with no open shift settles a restaurant check while shifts are on → refused with `NO_SHIFT` ("Open a shift first"), check stays unbilled. Test in Task 4.
2. A card payment refunded in cash → the drawer's expected cash drops by the refund. Test in Task 4.
3. A QPay invoice paid after its creator closed the shift → the closed shift's totals do not change; the payment is on no shift. Test in Task 5.
4. Two members try to open the same drawer at once → one wins, the other gets `DRAWER_TAKEN`. Test in Task 3.
5. A night shift opened 20:00 local and closed 08:00 next day → listed under the day it opened (local date of `openedAt`, the same rule day close uses for payments), shown overdue only after 08:00 next day. Test in Task 3 and Task 6.

---

### Task 1: Schema, settings flag and permissions

**Files:**

- Create: `api/src/db/schema/shifts.ts`
- Modify: `api/src/db/schema/property.ts` (`settingColumns`: add `cashShifts: boolean().notNull().default(false)`)
- Modify: `api/src/core.ts` (`PERMISSIONS.shiftWork = 'pms.shift.work'`, `shiftManage = 'pms.shift.manage'`, two `permission(...)` lines)
- Modify: `api/src/manifest/roles.ts` (`front_desk`, `restaurant_staff` get `shiftWork`; roles that hold `settingsManage` or `restaurant_manager` get both)
- Modify: settings procedure/service and its UI type so `cashShifts` reads and saves like `autoNoShow`
- Create: migration via `schema-change` skill, RLS lines in it
- Test: `api/src/modules/shifts/__tests__/settings.test.ts`

**Interfaces:**

- Produces tables (Drizzle names → SQL `pms_…`):
  - `cashDrawers` (`cash_drawers`): `propertyId`, `name`, `active` (default true), `createdBy`. Unique `(orgId, propertyId, lower(name))`.
  - `shiftPeriods` (`shift_periods`): `propertyId`, `name`, `startsAt` text `HH:MM`, `endsAt` text `HH:MM`, `sort` int.
  - `drawerShifts` (`drawer_shifts`): `propertyId`, `drawerId`, `periodName` text (copied at open; null when no period matched), `periodEndsAt` timestamptz null, `holderId`, `openedAt`, `openingExpected`, `openingCounted`, `openingReason` (default ''), `closedAt` null, `closedBy` null, `closingExpected` null, `closingCounted` null, `closingReason` (default ''), `leftInDrawer` null. Partial unique indexes: `pms_drawer_shifts_open_drawer_key (org_id, drawer_id) where closed_at is null`, `pms_drawer_shifts_open_holder_key (org_id, holder_id) where closed_at is null`.
  - `drawerMovements` (`drawer_movements`): `shiftId`, `kind` enum `MOVEMENT_KINDS = ['payment','refund','removal','cash_in','cash_out'] as const`, `method` (`FOLIO_PAYMENT_METHODS`), `amount` signed money, `paymentId` null, `note` (default ''), `createdBy`. Index `(org_id, shift_id)`.
  - FKs on `(orgId, propertyId)` / `(orgId, drawerId)` / `(orgId, shiftId)` like `pms_folio_payments_folio_fk`.

- [ ] **Step 1:** Test `cashShifts is off by default and saves per property`: `client.settings` get for a new `hotel()` returns `cashShifts: false`; saving `true` returns `true` for that property only.
- [ ] **Step 2:** Run `vp run test api/src/modules/shifts/__tests__/settings.test.ts` → FAIL (`cashShifts` unknown).
- [ ] **Step 3:** Add the column, tables, permissions and roles; generate the migration with the `schema-change` skill (stop the dev API first).
- [ ] **Step 4:** Run the test → PASS; `vp run check` and `pnpm check:rls` → green.
- [ ] **Step 5:** Commit `Add cash drawer and shift tables`.

### Task 2: Drawers and shift periods in settings

**Files:**

- Create: `api/src/modules/shifts/procedures/drawers.ts`, `api/src/modules/shifts/procedures/periods.ts`
- Modify: `api/src/router.ts` (`drawer: drawerProcedures`, `shiftPeriod: periodProcedures`)
- Test: `api/src/modules/shifts/__tests__/drawers.test.ts`

**Interfaces:**

- `drawer.list({ propertyId })` (reads `pms.shift.work`) → `{ items: { id, name, active, openShift: { id, holderId, openedAt } | null }[] }`
- `drawer.add({ propertyId, name })`, `drawer.edit({ id, name?, active? })` (writes `pms.shift.manage`, `ofRecord('drawer', 'id')`)
- `shiftPeriod.list({ propertyId })` → `{ items: { id, name, startsAt, endsAt, sort }[] }` sorted by `sort`
- `shiftPeriod.save({ propertyId, periods: { name, startsAt, endsAt }[] })` replaces the list (writes `pms.shift.manage`). `HH:MM` validated with the time schema day close uses; `startsAt === endsAt` refused.

- [ ] **Step 1:** Tests: `a manager adds and renames drawers; names are unique per property` (second `Reception` → `DUPLICATE`); `a drawer with an open shift cannot be turned off` (`DRAWER_IN_USE`); `front desk without shift.manage cannot add a drawer` (403 via `clientAs` with `STAFF` minus `pms.shift.manage`); `periods save in order and an overnight period is kept` (`Night 20:00–08:00` round-trips).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; register the `drawer` kind in `api/src/modules/access/scope.ts` so `ofRecord` resolves its property.
- [ ] **Step 4:** Run → PASS; `vp run check` (propertyScope test walks the router).
- [ ] **Step 5:** Commit `Name drawers and shift times per property`.

### Task 3: Open, count and close a shift

**Files:**

- Create: `api/src/modules/shifts/services/shifts.ts` (open, close, totals, period match)
- Create: `api/src/modules/shifts/procedures/shifts.ts`
- Modify: `api/src/router.ts` (`shift: shiftProcedures`)
- Test: `api/src/modules/shifts/__tests__/shifts.test.ts`

**Interfaces:**

- `openShiftOf(tx: Tx, member: PluginMember, propertyId: string): Promise<DrawerShiftRow | null>` — the member's open shift if `cashShifts` is on and it is on this property.
- `requireShift(tx, member, propertyId): Promise<DrawerShiftRow | null>` — null when `cashShifts` is off; throws `fail('NO_SHIFT', 'Open a shift first')` when on and none; throws `fail('SHIFT_ELSEWHERE', …)` when the open shift is on another property.
- `addMovement(tx, member, shift: DrawerShiftRow, m: { kind, method, amount, paymentId?, note? })`
- `shiftTotals(tx, shiftId): Promise<{ method, amount }[]>` and `expectedCash(tx, shift): Promise<number>` = `openingCounted + sum(amount where method = 'cash')`.
- `periodAt(periods, timezone, now): { name, endsAt: Date } | null` — the period whose local window contains now; an overnight window belongs to the day it starts and excludes its end.
- Procedures:
  - `shift.current({ propertyId })` (reads `shiftWork`) → the member's open shift with `expectedCash`, `totals`, `overdue: boolean` (`now > periodEndsAt`), or null.
  - `shift.open({ propertyId, drawerId, counted, reason })` (writes `shiftWork`) — `openingExpected` = last closed shift's `leftInDrawer` on that drawer, else 0; `counted !== expected` with empty `reason` → `REASON_NEEDED`; drawer taken → `DRAWER_TAKEN` (catch the partial unique index); member already holds one → `SHIFT_OPEN`; shifts off → `SHIFTS_OFF`; inactive drawer → `DRAWER_OFF`.
  - `shift.cash({ shiftId, direction: 'in' | 'out', amount, note })` (writes `shiftWork`, own open shift only; note required) — `cash_in`/`cash_out` movement; `out` beyond expected cash → `NOT_ENOUGH_CASH`.
  - `shift.close({ shiftId, counted, leftInDrawer, reason })` — holder, or a member with `shiftManage` (then `reason` required: `REASON_NEEDED`). `counted !== closingExpected` needs a reason; `leftInDrawer` in `0..counted`. Locks the shift row (`for update`) so a payment racing the close either lands before or is refused.
  - `shift.list({ propertyId, from, to, drawerId?, holderId? })` (reads `shiftWork`; without `shiftManage` only the member's own) → shifts with totals.
  - `shift.get({ id })` → the shift, totals and movements.

- [ ] **Step 1:** Tests: `a shift opens on a drawer with the period of now and closes with its count` (open 08:30 local with `Day 08:00–20:00` → `periodName: 'Day'`); `the next shift expects what the last one left` (close with `leftInDrawer: 50_000` → next open has `openingExpected: 50_000`); `a different count needs a reason`; `two members cannot hold one drawer` (parallel `shift.open` → one `DRAWER_TAKEN`); `a member holds one shift` (`SHIFT_OPEN`); `cash in and out move expected cash`; `a shift past its period's end is overdue and stays open`; `a supervisor closes an absent member's shift with a reason, and closedBy is the supervisor`; `a member without shift.manage sees only their own shifts`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS; `vp run check`.
- [ ] **Step 5:** Commit `Open, count and close cash drawer shifts`.

### Task 4: Desk payments, refunds and removals land on the shift

**Files:**

- Modify: `api/src/modules/folios/services/record.ts` — `ReceiptOptions` gains `shift?: DrawerShiftRow | null`; `recordPayment` and `refundPayment` write a movement when given one. `refundPayment` input gains `method?: Exclude<Method,'invoice'>` (default: the payment's method), stored on the refund movement.
- Modify: `api/src/modules/folios/procedures/payments.ts` — `record`, `refundRecorded`, removal call `requireShift` with the folio's property and pass it. `refundRecorded` input gains optional `method` (REST keeps working without it).
- Modify: `api/src/modules/restaurant/procedures/settle.ts` — `requireShift` before billing; pass the shift to each `recordPayment`.
- Removal: a `removal` movement of `-paidAmount` on the payment's shift if still open, else on `requireShift`'s shift.
- Unchanged and tested so: `bankReconciliation.ts`, `channels/services/prepaid.ts`, `reservations/procedures/import.ts` pass no shift.
- Test: `api/src/modules/shifts/__tests__/payments.test.ts`

**Interfaces:**

- Consumes: `requireShift`, `addMovement`, `expectedCash` (Task 3).

- [ ] **Step 1:** Tests: `with shifts off a payment needs no shift and writes no movement`; `with shifts on a desk payment without a shift is refused with NO_SHIFT`; `a cash payment raises expected cash, a card payment only the card total`; `a card payment refunded in cash lowers expected cash` (record card 100_000, refund 30_000 `method: 'cash'` → expected cash −30_000, card total unchanged); `a refund by another member lands on the refunder's shift`; `removing a payment reverses it on its still-open shift`; `removing it after that shift closed reverses it on the remover's shift and the closed shift's totals stay`; `restaurant settlement without a shift is refused and the check stays open`; `restaurant settlement lands every split payment on the shift`; `bank reconciliation and OTA prepaid payments write no movement with shifts on`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the new file and `api/src/modules/folios/__tests__` and `api/src/modules/restaurant/__tests__` → PASS (existing tests run with shifts off).
- [ ] **Step 5:** Commit `Put desk payments and refunds on the open shift`.

### Task 5: Gateway payments

**Files:**

- Modify: `api/src/modules/folios/services/invoices.ts` (`syncInvoice`)
- Test: `api/src/modules/shifts/__tests__/gateway.test.ts` (use `api/src/test/fake-payments.ts` like `folios/__tests__/gateway.test.ts`)

**Interfaces:**

- In `syncInvoice`, after the update: `delta = (saved.paidAmount − saved.refundedAmount) − (before.paidAmount − before.refundedAmount)`; if `delta !== 0` and `before.createdBy` holds an open shift on the folio's property (`openShiftOf` by holder id), add a `payment` (delta > 0) or `refund` (delta < 0) movement with method `invoice`. No shift: nothing written.

- [ ] **Step 1:** Tests: `a QPay invoice paid while its creator's shift is open adds to the invoice total`; `paid after the shift closed changes no shift`; `a gateway refund while open lowers the invoice total`; `a website invoice (no member) writes nothing`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `Count gateway payments on their creator's open shift`.

### Task 6: Shifts of a closed day

**Files:**

- Modify: `api/src/modules/days/procedures/days.ts` — add `shifts`.
- Test: `api/src/modules/shifts/__tests__/days.test.ts`

**Interfaces:**

- `day.shifts({ propertyId, day })` (reads `pms.report.view`, `inProperty()`) → `{ currency, shifts: { id, drawerName, holderId, closedBy, periodName, openedAt, closedAt, openingExpected, openingCounted, openingReason, closingExpected, closingCounted, closingReason, leftInDrawer, totals: { method, amount }[] }[] }` — shifts whose `openedAt` local date (property timezone) is `day`, ordered by `openedAt`. Open ones are included with null closing fields.

- [ ] **Step 1:** Tests: `a closed day lists its shifts with totals and differences`; `a night shift opened 20:00 local is listed on the day it opened, not the next`; `reportView is needed` (member without it → 403).
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit `List a day's shifts`.

### Task 7: Settings UI

**Files:**

- Modify: `ui/src/modules/settings/components/form/SettingsSections.tsx` (a `Cash shifts` section: the on/off switch)
- Create: `ui/src/modules/settings/components/shifts/DrawersList.tsx`, `ui/src/modules/settings/components/shifts/ShiftPeriods.tsx` (inside the section, shown when on and the member has `pms.shift.manage`)
- Modify: `ui/src/i18n/mn.json`

- [ ] **Step 1:** Component test (`ui/src/modules/settings/__tests__/shiftPeriods.test.tsx`, rendered page): `an overnight period shows "20:00 – 08:00 (next day)"`; `saving an equal start and end shows the error`.
- [ ] **Step 2–4:** Fail, implement, pass; `vp run check`.
- [ ] **Step 5:** Commit `Set drawers and shift times in settings`.

### Task 8: Shift panel, refund method and Shifts page

**Files:**

- Create: `ui/src/modules/shifts/` — `components/ShiftBar.tsx` (in the page header: drawer, holder, expected cash, overdue badge, Open / Cash in-out / Close actions opening side panels), `components/OpenShiftPanel.tsx`, `components/CloseShiftPanel.tsx` (per-method totals, count field, difference shown live, reason required when non-zero, left-in-drawer), `components/CashPanel.tsx`, `pages/ShiftsPage.tsx` (list with drawer/member/date filters; row opens the shift's movements), `hooks/useShift.ts` (`orpc.shift.current`).
- Modify: `ui/src/modules/frontdesk/pages/FrontDeskPage.tsx` and the restaurant page header: render `ShiftBar` when `cashShifts` is on.
- Modify: `ui/src/modules/folios/components/PaymentForms.tsx` — refund form gains "Paid back by" (default the payment's method).
- Modify: `ui/src/routes.tsx` (`/pms/shifts`), nav entry under front desk.
- Error `NO_SHIFT` in payment forms shows "Open a shift first" with an Open shift action.

- [ ] **Step 1:** Tests on the rendered page: `the close panel shows the difference and asks for a reason when counts differ`; `an overdue shift shows the overdue badge`.
- [ ] **Step 2–4:** Fail, implement, pass; `vp run check`.
- [ ] **Step 5:** Commit `Open and close shifts at the desk and restaurant`.

### Task 9: Day close report, docs and end-to-end

**Files:**

- Modify: `ui/src/modules/reports/components/ClosedDays.tsx` — a row expands to `day.shifts`: drawer, member, period, times, totals per method, differences with reasons.
- Modify: `docs/architecture.md` (`### Cash shifts` after `### Closing the day`: the rules from the spec, short).
- Create: `e2e/shifts.spec.ts` — owner turns shifts on, adds `Reception` drawer and `Day`/`Night` periods; receptionist A opens with ₮0, takes ₮100,000 cash, closes leaving ₮50,000; receptionist B (second browser context) opens expecting ₮50,000, counts ₮49,000 with a reason; Reports › Day close row shows both shifts and the ₮1,000 difference. Light and dark, axe.

- [ ] **Step 1:** Write the e2e spec; run it on the VPS stack (remote-dev-server skill) → FAIL on the report.
- [ ] **Step 2:** Implement the report row; run → PASS.
- [ ] **Step 3:** `vp run check`, `vp run test`, `pnpm check:rls`, `pnpm build`; then the `verify` skill on the 3500 stack.
- [ ] **Step 4:** Commit `Show shifts in the day close report`; open the PR with `gh pr create` as Zolb646.
