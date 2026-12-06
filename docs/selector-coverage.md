# Selector coverage

Every picker that chooses a room, a room type or another limited resource, the rule that decides
what it offers, whether one value may be picked more than once, and what proves it.

## Shared rules

- **Unique resources** (a room, a table): one booking per resource per night. Stays are
  half-open, `[checkIn, checkOut)`, so a room freed on a check-out day can be sold for an arrival
  that day.
- **Capacity resources** (a room type): a type stays on offer while rooms of it remain after the
  other lines of the same form take theirs.
- **The server decides.** `availability.rooms` returns each sellable room of a property with the
  intervals that keep it busy (bookings that hold a room by the same rule the writers use, and
  open blocks). Pickers ask it once per form, for the active property and stay, and pass the
  reservations being edited in `except`. `availability.search` takes `exceptReservationId` for
  the same reason. The writers still check every room (`assertRoomFree`) and every type
  (`lockRoomTypes`), so a picker that is out of date is refused, never trusted.
- **Unsaved state counts.** A row's pick hides that room from the other rows of the same form
  for overlapping nights (`pickedElsewhere`, `roomChoicesOf` in
  `ui/src/modules/rooms/utils/roomChoices.ts`), and a type's rooms are counted against the other
  lines (`typesTakenElsewhere`, `typesLeftOf`, `lineRoomsOf` in
  `ui/src/modules/reservations/utils/groupLines.ts`). Changing or removing a row gives its room
  back to the others.
- **Editing keeps its own.** The edited reservation is left out of the busy count, so its own room
  stays on offer when it still fits. Its own room type, and the type a group line shows, always
  stay on offer.
- **Lost to another desk.** `ROOM_TAKEN` and `ROOM_BLOCKED` carry `roomId` and `room`. The form
  says which room went (`error-ROOM_TAKEN`), refreshes the room choices (`useLostRoom`) and drops
  only that pick (`withoutRoom`); every other field and row stays as typed. A picker that stops
  offering its room clears it through `onChange` and names it (`room-lost`).
- **Empty pickers say why**: no room of the type (`no-rooms-of-type`), all booked or blocked for
  the dates (`no-rooms-booked`), taken by other rows (`no-rooms-picked`), none ready now
  (`no-rooms-ready`), no type with rooms left (`no-room-type-left`), dates out of order
  (`rooms-need-dates`), or the room query's error.

## Unique resources

| Selector                    | Component                                                         | Eligibility rule                                                                                                                                | Reuse allowed?             | Verification                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| New reservation room        | `RoomSelect` in `reservations/components/booking/BookingRows.tsx` | sellable room of the booked type, not busy for `[checkIn, checkOut)`                                                                            | No                         | `api/src/modules/inventory/__tests__/room-choices.test.ts` (new reservation, turnover), `ui/src/modules/rooms/__tests__/roomChoices.test.ts` |
| Assign room                 | `RoomForm` in `reservations/components/ReservationForms.tsx`      | as above for the reservation's stay, `except` the reservation; its own room stays                                                               | No                         | `room-choices.test.ts` (room assign), `roomChoices.test.ts`                                                                                  |
| Room move                   | `MoveForm` in `frontdesk/components/StayForms.tsx`                | sellable room of the stay's type, ready now, not busy from today to check-out, not the current room                                             | No                         | `room-choices.test.ts` (room move), `roomChoices.test.ts`                                                                                    |
| Rooming list                | `GroupRoomingList` in `reservations/components/groups/`           | per row: room of the row's type, not busy for the row's stay (the group's own rooms excepted), not picked by another row for overlapping nights | No, for overlapping nights | `roomChoices.test.ts` (rows, turnover), `ui/src/modules/rooms/__tests__/lostRoom.test.ts`                                                    |
| Group draft line room (new) | `LineRoom` in `reservations/components/groups/GroupRoomDraft.tsx` | a one-room line: room of the line's type, not busy for the group's dates, not named by another line                                             | No                         | `ui/src/modules/reservations/__tests__/groupLines.test.ts` (202 → 203), `e2e/room-choices.spec.ts` (typecheck)                               |
| Check-in room               | `RoomChoice` in `frontdesk/components/CheckInForm.tsx`            | `stay.checkInRooms`, unchanged: type or own, sellable, ready, free, capacity                                                                    | No                         | `api/src/modules/stays/__tests__/check-in-rooms.test.ts`                                                                                     |
| Calendar assign             | `CalendarGrid` in `calendar/components/`                          | `calendar.assignableRooms`, unchanged: the full server rule for a booking without a room                                                        | No                         | `api/src/modules/inventory/__tests__/calendar.test.ts`                                                                                       |
| Table booking               | `TablePicker` in `restaurant/components/bookings/`                | `tableBooking.free`, unchanged: taken tables disabled, own tables kept                                                                          | No                         | `e2e/halls.spec.ts`                                                                                                                          |
| Check table                 | `TableRows` in `restaurant/components/CheckForms.tsx`             | outlet tables; the server refuses `TABLE_IN_USE` / `TABLE_TAKEN`, unchanged                                                                     | No                         | existing restaurant tests                                                                                                                    |

## Capacity resources

| Selector                            | Component                                                    | Eligibility rule                                                                                           | Reuse allowed?          | Verification                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Room type offers, new reservation   | `Offers` via `hooks/booking/useReservationDraft.ts`          | `availability.search`: bookable offer, `available` per type                                                | n/a (one room)          | existing `availability.test.ts`                                                                                                                  |
| Group line room type                | `GroupRate` in `reservations/components/groups/`             | bookable type with rooms left after the other lines (`typesLeftOf`), or the line's own; names "N left"     | Yes, while rooms remain | `groupLines.test.ts` (8 free, 6 taken → 2; removing restores)                                                                                    |
| Group line quantity                 | `GroupRoomDraft`                                             | `lineRoomsOf`: up to the type's free rooms less the other lines, and the group limit                       | Yes                     | `groupLines.test.ts`                                                                                                                             |
| Group auto-plan                     | `GroupRoomSetup`                                             | plan within `available`, unchanged                                                                         | n/a                     | existing                                                                                                                                         |
| Modify stay room type               | `PlanRows` in `reservations/components/ReservationForms.tsx` | active or own type with a room left for the new dates, the reservation itself excepted (`typesWithRoomOf`) | Yes                     | `ui/src/modules/reservations/__tests__/options.test.ts`, `free-rooms.test.ts` (`exceptReservationId`), `room-choices.test.ts` (reservation edit) |
| Rate plan (group line, modify stay) | `GroupRate`, `PlanRows`                                      | offers of the chosen type / active plans, unchanged                                                        | Yes                     | existing                                                                                                                                         |

## Left alone on purpose

Reuse is allowed or the choice is not inventory, so hiding repeats would be wrong:

| Selector                                                                      | Why                                                                     |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Maintenance order room (`maintenance/components/OrderForm.tsx`)               | many orders per room                                                    |
| Housekeeping task room (`housekeeping/components/TaskNew.tsx`)                | many tasks per room                                                     |
| `GuestField` (booker, guests, rooming guest, organizer)                       | one guest may book many stays                                           |
| `MemberField` assignees                                                       | staff take many tasks                                                   |
| Products, menu and service items                                              | charge and cart lines repeat                                            |
| `StayList` charge targets                                                     | a stay takes many charges                                               |
| Folio move target                                                             | already excludes its own folio and other currencies                     |
| Parent rate plan                                                              | already excludes itself and its children                                |
| Channel mapping                                                               | already exclusive (`ui/src/modules/channels/__tests__/mapping.test.ts`) |
| Tags, enum selects, restriction / rate / pricing rule forms, settings pickers | not inventory                                                           |

## Proving a change

- API: `DATA_TEST_URL=postgres://erxes:erxes_local_dev@127.0.0.1:5434/postgres pnpm exec vp test run api/src/modules/inventory/__tests__/free-rooms.test.ts api/src/modules/inventory/__tests__/room-choices.test.ts`
- UI logic: `pnpm exec vp test run ui/src/modules/rooms ui/src/modules/reservations`
- Browser: `e2e/room-choices.spec.ts` (a room leaves the other rows and comes back; a room lost to another desk is named and replaced without re-entering the draft).
