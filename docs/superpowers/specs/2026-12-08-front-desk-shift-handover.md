# Front desk shift handover

## Decision

The hotel passes one reception cash drawer to the next shift. The outgoing receptionist counts the drawer. The incoming receptionist acknowledges what they receive using their own account. The property’s automatic day close keeps its existing time and daily figures.

## What staff do

1. On **Front desk**, the first receptionist selects **Ээлж авах** and enters the cash physically present. This starts tracking for that property. Each subsequent shift starts with the amount its receptionist actually accepts.
2. During service, PMS records cash receipts and refunds at reception automatically. Staff can record cash added as change or removed for a safe deposit, with the amount and reason. Normal check-in, checkout and payment flows continue throughout a handover.
3. The outgoing receptionist selects **Ээлж хүлээлгэх**, enters the counted cash and can leave a short note for the next shift, such as a late arrival to follow up. PMS shows expected cash, counted cash and the difference. A difference requires a short explanation. Submitting records the member and the actual end of their shift.
4. The incoming receptionist sees who handed over, when, the cash and the note. **Ээлж авах** confirms the amount in their own session. If their count differs, they enter the actual amount and explain the difference. Both counts remain visible. Acceptance opens the next shift. An unattended interval stays visible between submission and acceptance.

Desk staff see this on their normal work screen with access to their assigned property. Guests continue using the existing booking and payment flows. A manager with report access can expand a day under **Тайлан → Өдрийн хаалт** to see the staff, actual shift times, handover state, counts, differences and notes. An overnight shift appears on both dates it overlaps with its full start and end times. Its cash totals are labelled for the whole shift. The daily report keeps its own totals.

## What the cash figures mean

Expected cash starts with the accepted opening count. Add cash received at the desk and change added. Subtract cash refunded at the desk and cash removed. Attribute each movement to its actual time and the member who recorded it. A colleague can receive cash into the same drawer. A refund of yesterday’s payment belongs to the drawer that pays it out today. Retain individual movements, including partial refunds.

For example, a shift starts with ₮100,000, takes ₮250,000 and refunds ₮20,000. Staff expect ₮330,000. If both count ₮329,000, the outgoing shift shows a ₮1,000 shortage and the incoming shift opens at ₮329,000. This creates one variance. Each number can be explained from the drawer record.

A movement belongs to reception according to where the physical cash moved. Capture that at the payment or refund entry point. Restaurant till payments use the same folio service and belong to their own till. Cards, transfers, gateways, OTA settlements and historical imports do not move reception cash. An outlet charge posted to a room counts once if the guest later settles it in cash at reception.

Removing an erroneous recorded payment corrects the shift where staff entered it. While that shift is open, update its expected cash. After a count, keep the signed figures and add a dated correction with its reason and effect on the original variance. The receiving cashier’s opening count still equals the cash they accepted.

## Timing and access

- Store the submission time and acceptance time separately, using the server clock. The property time zone determines the dates and times shown. Eight hours is a possible shift length. Early, late and overnight handovers follow the same steps.
- Keep one open shift or pending handover per property, including across concurrent requests. Two independent member sessions confirm a transfer. Repeating a submission or acceptance after a lost response returns the original result. Record reception cash movements in the same transaction as the payment or refund.
- While a handover is pending, keep subsequent movements against the drawer in that interval. Show them to the receiver. Their expected cash equals the outgoing count plus those movements. If a movement arrives while the receiver is counting, refresh the figures and ask them to confirm again. Preserve the outgoing count and any variance.
- If the holder is unavailable, a supervisor authorized for that property may count and submit on their behalf, with a reason. The record names the holder, the supervisor who counted and the person who accepted. The person who submits still needs a different member to accept.
- Enforce property access on the server. Give reception staff permission to work with their drawer independently of report access. Reports stay read-only. Before the first opening, historical days display that shift tracking had yet to begin. Guest operations and existing scripts continue to work at properties that have never opened a drawer.

## Approaches considered

The local `feat/shift-close` draft reconciles each employee’s own takings. Its count and variance display is reusable. That model fits individual tills. The hotel chose a shared drawer, so the balance follows the drawer across people. Adding employee names to the daily report alone would show activity but could not identify who accepted the cash. The proposed handover records that event directly.

## Acceptance

Walk a morning and evening receptionist through a transfer on separate accounts. Verify the variance example above, a refund taken from another shift, and a cash movement during the interval before acceptance. Repeat across midnight while the day closes, with two receivers trying to accept, and with a member from another property. Reload each screen and verify that the same people, counts and times appear. Leave the exact database layout and component choices to implementation.
