# Where each panel takes its notes from

Every PMS record panel shows **Notes** first. Notes live in `pms_notes`, one row per note,
keyed by the record they are about. A panel shows its own record's notes, then the notes of
related records (group, reservation, room, guest), important notes first.

- Who may read and write: `RIGHTS` in `api/src/modules/notes/services/subjects.ts`. Read needs
  the right that opens the record; **Add note**, edit and delete need a right that edits it. Related
  notes show only when the member may view that kind of record.
- What is related: `relatedOf` in `api/src/modules/notes/services/related.ts`. "Reservation
  chain" means the reservation, its group, its room (the stay's room while in house) and its
  guests.
- Top: the notes sit in `WithActions top` (`ui/src/components/Actions.tsx`), above the action
  buttons and above an open action form such as Check out. First: the notes are the first
  section of the panel, above the record's form.

## Panels

Files are under `ui/src/modules/`. Tests are under `api/src/modules/notes/__tests__/` unless a
path is given. No panel was opened in a browser: there is no core stack on this machine, and
`e2e/notes.spec.ts` was only typechecked.

| Panel                                                                          | Record              | Notes shown                                                                                                           | Where                            | Read / write                                                           | Tests                                                        |
| ------------------------------------------------------------------------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| `reservations/components/ReservationPanel.tsx`                                 | `reservation`       | own, group, room, guests                                                                                              | top                              | `pms.reservation.view` / `pms.reservation.manage` or `pms.stay.manage` | `notes.test.ts`, `relations.test.ts`, `writers.test.ts`; e2e |
| `reservations/components/groups/GroupPanel.tsx`                                | `group`             | a section of the reservation panel: the group's notes show there as related; this section only has **Add group note** | inside the reservation panel     | `pms.reservation.view` / `pms.reservation.manage`                      | `notes.test.ts`, `relations.test.ts`                         |
| `folios/components/FolioPanel.tsx`                                             | `folio`             | own, reservation chain; a group's master folio: the group                                                             | top                              | `pms.folio.view` / `pms.folio.charge` or `pms.payment.manage`          | `notes.test.ts`, `relations.test.ts`; e2e                    |
| `rooms/components/RoomPanel.tsx`                                               | `room`              | own only                                                                                                              | top                              | `pms.property.view` / `pms.room.manage`                                | `removal.test.ts`, `writers.test.ts`                         |
| `housekeeping/components/TaskPanel.tsx`                                        | `housekeeping_task` | own, room, stay's reservation chain                                                                                   | top                              | `pms.housekeeping.view` / `pms.housekeeping.manage` or `.work`         | `relations.test.ts`                                          |
| `housekeeping/pages/MyRoomsPage.tsx` (each task card)                          | `housekeeping_task` | own, room, stay's reservation chain                                                                                   | in the card, under the checklist | `pms.housekeeping.view` / `pms.housekeeping.manage` or `.work`         | none (UI only; same query as the task panel)                 |
| `maintenance/components/OrderPanel.tsx`                                        | `maintenance_order` | own, room                                                                                                             | top                              | `pms.maintenance.view` / `pms.maintenance.manage` or `.work`           | `record-types.test.ts`                                       |
| `services/components/orders/OrderDetailContent.tsx` (`ServiceOrderDetail.tsx`) | `service_order`     | own, reservation chain                                                                                                | top                              | `pms.service.view` / `pms.service.manage` or `.work`                   | `record-types.test.ts`                                       |
| `restaurant/components/CheckPanel.tsx`                                         | `check`             | own, reservation chain when charged to a room                                                                         | top                              | `pms.check.view` / `pms.check.work`                                    | `record-types.test.ts`                                       |
| `restaurant/components/bookings/BookingPanel.tsx`                              | `table_booking`     | own, reservation chain when linked                                                                                    | first                            | `pms.table_booking.view` / `pms.table_booking.manage`                  | `record-types.test.ts`                                       |
| `channels/components/ChannelBookingPanel.tsx`                                  | `channel_booking`   | own, chain of each reservation it made                                                                                | top                              | `pms.channel.view` / `pms.channel.manage`                              | `channel-notes.test.ts`                                      |
| `channels/components/ChannelPanel.tsx`                                         | `channel`           | own only                                                                                                              | top                              | `pms.channel.view` / `pms.channel.manage`                              | `channel-notes.test.ts`                                      |
| `properties/components/PropertyPanel.tsx`                                      | `property`          | own only                                                                                                              | first                            | `pms.property.view` / `pms.property.manage`                            | `removal.test.ts`                                            |
| `properties/components/RoomTypePanel.tsx`                                      | `room_type`         | own only                                                                                                              | first                            | `pms.property.view` / `pms.property.manage`                            | `record-types.test.ts`                                       |
| `rates/components/RatePlanPanel.tsx`                                           | `rate_plan`         | own only                                                                                                              | first                            | `pms.property.view` / `pms.rate.manage`                                | `record-types.test.ts`                                       |
| `rates/components/RestrictionPanel.tsx`                                        | `rate_restriction`  | own only                                                                                                              | first                            | `pms.property.view` / `pms.rate.manage`                                | `record-types.test.ts`                                       |
| `pricing/RulePanel.tsx`                                                        | `pricing_rule`      | own only                                                                                                              | first                            | `pms.property.view` / `pms.rate.manage`                                | `record-types.test.ts`                                       |
| `services/components/menu/ServicePanel.tsx`                                    | `service`           | own only                                                                                                              | first                            | `pms.service.view` / `pms.service.manage`                              | `record-types.test.ts`                                       |
| `restaurant/components/OutletPanel.tsx`                                        | `outlet`            | own only                                                                                                              | first                            | `pms.property.view` / `pms.outlet.manage`                              | `record-types.test.ts`                                       |
| `restaurant/components/floor/HallPanel.tsx`                                    | `outlet_hall`       | own only                                                                                                              | first                            | `pms.property.view` / `pms.hall.manage`                                | `record-types.test.ts`                                       |
| `restaurant/components/MenuItemPanel.tsx`                                      | `outlet_item`       | own only                                                                                                              | first                            | `pms.property.view` / `pms.outlet.manage`                              | `record-types.test.ts`                                       |
| `restaurant/components/menu/CategoryPanel.tsx`                                 | none                | no Notes: a menu category is a core product category, with no PMS row to hold notes                                   | —                                | —                                                                      | —                                                            |
| `guests/components/GuestSection.tsx` (core customer panel)                     | `guest`             | own only                                                                                                              | first in the section             | `pms.guest.view` / `pms.guest.manage`                                  | `notes.test.ts`, `removal.test.ts`, `writers.test.ts`        |

`record-types.test.ts` and `channel-notes.test.ts` make a real record of each kind and check
that its panel shows its own note and the note of the record it hangs on, that a member without
the write permission is refused, and that another organisation's record or an unknown id is
refused. Every test in the list calls the API through the typed client on Postgres.
`ui/src/lib/__tests__/notes.test.ts` covers the order: important first, own before related,
newest first.

Notes on panels:

- A customer that is not a PMS guest yet shows **Add as guest** and no Notes. Notes appear once
  it is added.
- A room panel shows only room notes, not the notes of the reservation staying in it.
- The POS page (`restaurant/pages/PosPage.tsx`, `restaurant/components/pos/PosTicket.tsx`) shows
  a check but is a page, not a panel, and has no Notes. Its button opens the check panel, which
  has them.
- **My rooms** shows each task's notes in its card: the task's, its room's, and the stay's
  reservation, group and guests' when the member may view reservations. The housekeeper role
  cannot, so a housekeeper sees task and room notes only. The task's own **Work notes** field is
  the log written when the task is completed or inspected; it is not a note.

## Marks on the calendar and the front desk

A booking with notes gets a note icon; a ringed one when a note is important. Only the
reservation's own notes and its group's notes mark it. Room and guest notes do not.

- Calendar bars and the booking lists: `calendar.grid` returns `noteMarks`
  (`api/src/modules/notes/services/marks.ts`), shown by `calendar/components/CalendarBarLink.tsx`.
- Front desk rows (`frontdesk/components/desk/DeskRow.tsx`) and the overview's Today board
  (`overview/components/TodayBoard.tsx`): `note` on each `stay.board` row.
- Tests: `api/src/modules/inventory/__tests__/calendar-notes.test.ts`,
  `ui/src/modules/calendar/__tests__/reservationBars.test.ts`. A note change refetches every PMS
  query (`ui/src/hooks/useNotes.ts`), so marks update without a reload; no test covers that.

## The two examples

**"Company pays room charges. Guests pay extras."** on a group is one `group` note. It shows as
**Group notes** in the reservation panel and folio of every room of the group, and stays above
the Check out form, which opens inside the reservation panel.

- `notes.test.ts` "shows one group note on every room and a room note only on its own room": the
  note is on both rooms' folios and on the first room's reservation.
- `calendar-notes.test.ts` "marks only room 202 …": the group note marks both rooms on the
  calendar and the front desk.
- `e2e/notes.spec.ts`: a note stays in view after Check out opens (reservation note; typecheck
  only).

**"Late arrival after 23:00"** on room 202's reservation shows on that reservation, its folio
and its checkout, not on room 203's.

- `notes.test.ts`, same test: on room 202's reservation and folio, not on room 203's folio.
- `calendar-notes.test.ts`, same test: marks room 202 only.

The test hotel's rooms are numbered 102 and 103; the tests call them room 202 and 203.
