# Front desk shift handover implementation plan

Implement the approved [shared drawer design](../specs/2026-12-08-front-desk-shift-handover.md) through the existing PostgreSQL, Drizzle, oRPC and React stack. Each property tracks its own drawer after a receptionist opens it. Store counts and the movement history in minor currency units. Use the existing core member identity and property guard on every procedure.

## Storage and folio integration

- [x] Add `api/src/db/schema/drawer.ts` and a forward migration with forced RLS. Use a partial unique key for the current shift per property. Keep the opening, submitted and accepted counts with their actors and times. Record signed cash movements for both a working shift and a pending handover.
- [x] Connect the reception payment, refund and cancellation entry points to a transaction-scoped ledger in `api/src/modules/drawer/services/`. Distinguish the restaurant payment path. Keep retries from duplicating cash and book later cancellations against the original count.
- [x] Verify shared receipts, partial refunds, a correction after acceptance and a hotel that has never opened its drawer via the public APIs.

## Shift transitions

- [x] Expose `drawer.current/open/move/submit/accept` with the property guard in `api/src/router.ts`. Use one property lock for cash and handovers, and a revision checked with the count. First opening and movements carry a request ID. Submission and acceptance identify the outgoing shift.
- [x] Assign `pms.drawer.work` to reception and expose `pms.drawer.supervise` for authorized replacements. Record the actual submitter and replacement reason. A different member accepts.
- [x] Prove retries, racing receivers, changed counts, property access and the ₮1,000 shortage example. Inspect the next opening count and both signed records.

## Reception and reports

- [x] On the front desk, show the current holder and context-specific actions for opening, counting, explaining a variance, leaving a note and accepting. Keep guest service available while staff count. Display currency and time in the property's context.
- [x] Add `drawer.day({ propertyId, day })` with report scope. Expand a day from the existing report to show all overlapping shifts and handover intervals with their staff and full-shift amounts. Distinguish history before tracking began.
- [x] Exercise an overnight shift on both dates, a pending interval with a movement and the report on a past day. Verify the Mongolian member journey through the host and check the normal repo gates.
