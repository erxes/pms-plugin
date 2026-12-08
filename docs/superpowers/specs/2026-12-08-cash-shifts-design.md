# Cash drawers and shifts

## Why

Day close today is a timed job: at the closing hour it snapshots the day's figures. It knows
nothing about people. A hotel cannot answer "who held the money, how much, and did it match"
when staff change, and the closed day does not show who worked. Shifts are 8 or 12 hours or
anything else, set by the manager. It must fit a guesthouse with one desk and a resort with
two front desks, a restaurant and a bar.

## Goals

- Every payment and refund a member takes belongs to their open shift on a cash drawer.
- A shift is opened and closed by its holder, with a cash count at both ends. Any difference
  needs a reason. Non-cash methods show the totals to check against the card terminal or bank.
- The manager names the property's drawers and its shift times in settings.
- A closed day lists the shifts that started in it: drawer, member, times, totals per method,
  counts and differences.

## Non-goals

- Payroll, timesheets, rosters of who should work when.
- Safe and bank deposit tracking beyond "amount taken out of the drawer at close".
- Card terminal or bank statement matching (bank reconciliation exists separately).
- Foreign currency in the drawer: a drawer holds the property's currency only.

## Anti-goals

- A hotel that does not turn shifts on sees no change at all.
- Never close a shift automatically. Money is counted by a person.
- No second way to record a payment: the existing payment and refund paths gain the shift,
  nothing beside them.

## Approaches

1. **Drawers and shifts (picked).** A drawer is one box of cash. One shift is open on a drawer
   at a time; one member holds at most one open shift. A small hotel has one drawer that the
   front desk and the restaurant share; a large one adds a drawer per desk or outlet.
2. Shifts per person, no drawer. Simpler, but two people on one box of cash cannot be told
   apart, so it fails the large hotel.
3. Each member carries their own drawer everywhere (Opera). Extra steps a small hotel does not
   need.

The user picked 1: one model serves both sizes; a larger hotel only adds drawers.

## Design

### Settings (property)

- `cashShifts` on/off, off by default, with the workspace default pattern the other property
  settings use.
- Drawers: name, active. Turned off, never deleted. At least one when shifts are on.
- Shift times: a list of named periods with a local start and end ("Day 08:00–20:00",
  "Night 20:00–08:00", or three 8-hour ones). An end before the start runs past midnight.
  They name a shift and say when it is overdue; they do not limit when one can open.

### A shift

- **Open:** the member picks a drawer with no open shift. The shift period is the one whose
  window contains now. The member counts the cash in the drawer. Expected opening cash is what
  the drawer's last shift left (zero for a new drawer). A different count needs a reason.
- **During:** each payment and refund the member records lands on their shift. Cash in and
  cash out (change from the safe, petty cash paid out) are recorded with a note.
- **Close:** the holder counts the cash. Expected cash = opening count + cash payments − cash
  refunds + cash in − cash out. A difference needs a reason. They enter how much stays in the
  drawer for the next shift; the rest is taken out (to the safe or a manager).
  Non-cash methods show their totals, nothing to count.
- **Overdue:** past the period's end the open shift shows as overdue on the desk and in the
  shifts list. Nothing closes it.
- **Absent holder:** a member with the manage permission closes it for them, with the count and
  a reason. The record says who closed it.

### Money landing on a shift

- When shifts are on, recording a desk payment (`recordPayment`) or a desk refund
  (`refundPayment`) needs the member's open shift; without one it is refused with
  "Open a shift first". This covers front desk and restaurant settlement alike, since a check
  settles through a folio payment.
  The check sits in the desk payment and refund procedures and restaurant settlement, not in
  the shared service: bank statement reconciliation and OTA prepaid sync record payments with
  no one at a drawer, so they stay off shifts and write no movement.
- A drawer belongs to one property. A member holds one open shift in the whole organisation,
  and a payment needs it to be on the folio's property.
- A gateway invoice (QPay and the like) lands when its money arrives: on the shift of the member
  who created it if that shift is still open, otherwise on no shift (it never reopens a closed
  shift). Gateway money is never in the drawer, so it only adds to totals. Website and portal
  payments have no member and no shift.
- A desk refund takes the method the money went back by, defaulting to the payment's method,
  so a card payment refunded in cash leaves the drawer. The refund's input gains this optional
  field; existing callers keep working.
- Removing a hand-recorded payment puts a reversal on the shift it landed on if that shift is
  still open, otherwise on the remover's open shift (needed when shifts are on). A closed shift
  never changes.
- Storage: a movements table (`pms_drawer_movements`) with shift, kind
  (payment, refund, removal, cash_in, cash_out), method, signed amount, payment id, note,
  member. Shift totals are sums over it. Refunds today only update the payment row, so the
  movement row is what tells which shift paid the money back.

### Day close and reports

- Day close is unchanged: same hour, same figures.
- Reports › Day close: a closed day expands to its shifts (those opened on that local date, the
  same rule day close uses for payments): drawer, member, period, opened/closed times, totals per method, opening and
  closing difference with reasons.
- A Shifts page under the front desk lists open and recent shifts with filters for drawer,
  member and date, and opens one to show its movements.

### Permissions

- `pms.shift.work`: open and close one's own shift, record cash in and out.
- `pms.shift.manage`: drawers and shift times in settings, close another member's shift, see
  every shift. Reports keep their existing permission.

## Left to the builder

- Table and column names beyond the movements table, following `pms_` and RLS rules.
- Exact UI placement of the shift panel on the front desk and in the restaurant.
- Events and audit entries, following the folio payment pattern.
