# Property scope coverage

Every PMS module works inside one property. This records, for each module, which guard each
procedure has, which test proves that Property A's work leaves Property B alone (acceptance 1),
and how mismatched ids, cached navigation, search, reports, exports and jobs are handled
(acceptance 4). The rules are in `docs/architecture.md`, section Property boundary.

- Guards: `api/src/modules/access/scope.ts`. `property` = `inProperty()` on the input's
  `propertyId` (`id` for the property procedures); `record(kind)` = `ofRecord(kind)`, the record
  supplies its property and a `propertyId` sent with it must match; `subject` = `ofSubject`;
  `across` = `acrossProperties`, only members who work in every property; `shared` = listed in
  `SHARED` (`api/src/modules/access/shared.ts`).
- Matrix: `api/src/__tests__/propertyScope.test.ts` walks the router (243 procedures: 73
  property, 148 record, 2 subject, 8 across, 12 shared) and, for each guard, checks that a member
  of B is refused on A with `PROPERTY_ACCESS` before the input is read, that a property guard
  refuses a missing `propertyId` with `BAD_REQUEST`, that across procedures refuse an assigned
  member, and that every record procedure answers `NOT_FOUND` for B's record named with A's
  `propertyId`. A procedure with neither a guard nor a `SHARED` entry fails it.
- Test paths are under `api/src/modules/<module>/__tests__/` unless a path is given. "scope"
  means that folder's `scope.test.ts`, built on the two-property fixture `api/src/test/estate.ts`.
- Cached navigation is the UI's: switching property drops every cached query of the old
  property (`keptOnSwitch`, `ui/src/lib/propertyChoice.ts`) and closes open panels, so it holds
  for every module at once and is not repeated per row. Search and list filters never take a
  property: `api/src/__tests__/propertyFilter.test.ts` and `api/src/__tests__/lists.test.ts`.

## Modules

| Module                 | Procedures and scope                                                                                                                                         | Two-property test (acceptance 1)                                                                                         | Mismatched ids / cache / search / report / export / job (acceptance 4)                                                                                               | Outcome  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Properties             | `property.*`: property (`id`); `property.create` across; `property.list` shared, limited to the member's properties                                          | properties scope: update, bank transfer, payments, archive and remove on A leave B                                       | `property.get` of B refused to A staff; list shows an assigned member only their property                                                                            | Verified |
| Room types             | `roomType.*`: property, record(roomType)                                                                                                                     | rates scope "room types of B are not reached through A"                                                                  | matrix: B room type with A `propertyId` is `NOT_FOUND`; inventory scope: room of A takes no B room type (`WRONG_PROPERTY`)                                           | Verified |
| Rooms and blocks       | `room.*`: property, record(room), record(roomBlock)                                                                                                          | inventory scope: room list per property, blocks of B not reached through A                                               | `room.get` of B with A is `NOT_FOUND`; `room.create` with a B room type refused; `room.list` without `propertyId` refused                                            | Verified |
| Rate plans             | `ratePlan.*`: property, record(ratePlan)                                                                                                                     | rates scope: plan list per property                                                                                      | B parent plan refused on an A plan                                                                                                                                   | Verified |
| Rates                  | `rate.*`: record(ratePlan), record(rate)                                                                                                                     | rates scope "a price of B is not changed through A"                                                                      | A plan with a B room type refused                                                                                                                                    | Verified |
| Restrictions           | `restriction.*`: property, record(restriction)                                                                                                               | rates scope "restrictions of B are not reached through A"                                                                | matrix `NOT_FOUND`                                                                                                                                                   | Verified |
| Pricing rules          | `pricingRule.*`: property, record(pricingRule)                                                                                                               | rates scope "pricing rules of B are not reached through A"                                                               | matrix `NOT_FOUND`; automatic pricing drafts are per property                                                                                                        | Verified |
| Availability and quote | `availability.search`, `accommodation.quote`, `inventory.get`: property; `service.quote`: record(service)                                                    | inventory scope "inventoryHold.create in A leaves B availability unchanged"                                              | matrix only (refusal before input; missing `propertyId` is `BAD_REQUEST`)                                                                                            | Verified |
| Calendar               | `calendar.grid`: property; `calendar.*` by reservation: record(reservation)                                                                                  | inventory scope "calendar.grid for A shows no Property B rooms or holds"                                                 | A staff cannot read B's calendar                                                                                                                                     | Verified |
| Holds                  | `inventoryHold.*`: property, record(hold)                                                                                                                    | inventory scope: a hold of B is not reached through A                                                                    | an idempotency key used in B answers no B hold through A; hold expiry job: `api/src/modules/settings/__tests__/saruul.test.ts`                                       | Verified |
| Oversold               | `inventory.oversold`, `waiting.counts`: property                                                                                                             | inventory scope (lists per property)                                                                                     | matrix only                                                                                                                                                          | Verified |
| Days                   | `day.list`: property; day close job                                                                                                                          | `days/__tests__/close.test.ts` "uses each property's hour and auto no-show choice"                                       | job: `api/src/__tests__/jobs-scope.test.ts` "the day_close job closes each property at its own dayClosesAt"                                                          | Verified |
| Reservations           | `reservation.*`: property, record(reservation); `reservation.listTags` shared (the organisation's tags)                                                      | reservations scope: list for A never returns B; a B reservation is not changed through A                                 | get of B with A is `NOT_FOUND`; create in another property refused; B room refused; idempotency keys and external references per property; search: `lists.test.ts`   | Verified |
| Groups                 | `reservation.*Group*`, `stay.*Group*`: record(group), named only with `propertyId`                                                                           | reservations scope "a group of B is named within B only"                                                                 | a group key used in B returns nothing of B to A; a group of A books no B room type; matrix: missing `propertyId` is `BAD_REQUEST`                                    | Verified |
| Stays                  | `stay.*`: property, record(stay), record(reservation), record(group)                                                                                         | stays scope "stay.checkOut in A leaves B's board unchanged"                                                              | move and check-in refuse a B room; a stay or group of B is not read or changed through A                                                                             | Verified |
| Guests                 | `guest.*`: shared (core customers); their stays are filtered per member                                                                                      | guests scope: an assigned member reads a shared guest but lists only their stays                                         | `guest.list` filter on B refused for A staff; the same core company books both properties (reservations scope)                                                       | Verified |
| Notes                  | `note.forRecord`, `note.add`: subject; `note.*` by id: record(note) via `ofNote`; guest notes kept at no property                                            | notes scope "note.forRecord omits related notes from B"                                                                  | `note.add` on a B reservation with A is `NOT_FOUND`; a guest note stays editable for A staff                                                                         | Verified |
| Folios                 | `folio.*`: property, record(folio), record(folioItem)                                                                                                        | folios scope "Property A staff reach no Property B folio, charge, payment or receipt"                                    | transfer to a B folio refused; moving a B charge refused; `folio.list` needs a property                                                                              | Verified |
| Payments               | `payment.*`: property, record(payment), record(folio)                                                                                                        | folios scope                                                                                                             | `payment.record` on a B folio with A is `NOT_FOUND`; a key used on a B folio records a new payment in A, never B's                                                   | Verified |
| Receipts               | `receipt.*`: record(folio), record(payment)                                                                                                                  | folios scope                                                                                                             | email or print of another property's receipt is `NOT_FOUND`; eBarimt: a property without its own config uses core's workspace default                                | Verified |
| Bank reconciliation    | `payment.reconcileBankTransfers`: property                                                                                                                   | folios scope "payment.reconcileBankTransfers for A matches only A folios"                                                | matrix                                                                                                                                                               | Verified |
| Reports and CSV export | `report.*` (overview, summary, channels, forecast, sales, categorySales, staff): property                                                                    | reports scope "report.sales for A excludes B charges"                                                                    | a report needs a property its reader works in; CSV is built from one property's report (`ui/src/modules/reports/__tests__/csv.test.ts`)                              | Verified |
| Housekeeping           | `housekeeping.*`: property, record(housekeepingTask), record(room)                                                                                           | housekeeping scope "completing an A task leaves B's room status unchanged"                                               | `mine` shows only the selected property; a list needs its property; tasks go only to someone who may open the property                                               | Verified |
| Maintenance            | `maintenance.*`: property, record(maintenanceOrder)                                                                                                          | maintenance scope "an order of Property B is out of reach from Property A"                                               | create with a B room refused; assignee must work in the property                                                                                                     | Verified |
| Services               | `service.*`: property, record(service)                                                                                                                       | services scope "a Property B service or order is out of reach from Property A"                                           | `service.list` without `propertyId` refused; search within one property (`services/__tests__/menu.test.ts`)                                                          | Verified |
| Service orders         | `serviceOrder.*`: property, record(serviceOrder), record(reservation)                                                                                        | services scope                                                                                                           | `serviceOrder.create` with a B service is `WRONG_PROPERTY` (`serviceId`)                                                                                             | Verified |
| Outlets                | `outlet.*`: property, record(outlet)                                                                                                                         | restaurant scope "a member of A reaches none of B"                                                                       | `outlet.setActive` with a B outlet refused; every restaurant list needs its property                                                                                 | Verified |
| Halls                  | `outlet.*Hall*`: record(hall), record(outlet)                                                                                                                | restaurant scope                                                                                                         | `tableBooking.create` with a B table refused; matrix `NOT_FOUND`                                                                                                     | Verified |
| Menu                   | `outlet.menu`: property; `outlet.*Item*`: record(item), record(outlet)                                                                                       | restaurant scope "a dish is described per property"                                                                      | matrix `NOT_FOUND`                                                                                                                                                   | Verified |
| Kitchen                | `kitchen.*`: record(outlet)                                                                                                                                  | restaurant scope                                                                                                         | `kitchen.mark` with a B line refused; room orders routed only to active outlets of the property (`restaurant/__tests__/roomOrders.test.ts`)                          | Verified |
| Checks                 | `check.*`: property, record(check), record(outlet), record(checkLine)                                                                                        | restaurant scope "check.summary for A excludes B checks"                                                                 | `check.chargeToRoom` to a B reservation refused                                                                                                                      | Verified |
| Table bookings         | `tableBooking.*`: property, record(tableBooking), record(outlet), record(hall)                                                                               | restaurant scope                                                                                                         | create with a B table refused                                                                                                                                        | Verified |
| Channels               | `channel.*`: property, record(connection); `channel.saveKey` across; `channel.account`, `channel.properties` shared (the organisation's one Channex account) | channels scope "a member of A sees and works on A"                                                                       | `channel.map` with a B room type refused; a Channex revision for A touches only A; connection lists need their property; push job per property                       | Verified |
| Channel bookings       | `channelBooking.*`: record(connection), record(channelBooking)                                                                                               | channels scope "channelBooking.list lists one connection the member works at"                                            | a member of A cannot read or retry B                                                                                                                                 | Verified |
| Channel listings       | `channelListing.validate`, `channelListing.pack`: property                                                                                                   | channels scope                                                                                                           | matrix                                                                                                                                                               | Verified |
| Website and portal     | `website.*`: property; `website.portals` shared, hiding portals of other properties                                                                          | website scope "a member of A reads and changes only A"                                                                   | the portal of A cannot read or book a B room type (`website/__tests__/portal-scope.test.ts`); B staff cannot take A's portal (`BAD_REQUEST`)                         | Verified |
| MTO                    | `mto.get`, `connect`, `sync`, `remove`: across; `mto.formSession`, `mto.membership`: shared                                                                  | channels scope "MTO spans every property"                                                                                | a member of one property with `pms.mto.registration` opens the form; connecting is refused (`propertyScope.test.ts`)                                                 | Verified |
| Settings               | `settings.get`, `update`, `usage`: property; `settings.me`: shared                                                                                           | `settings/__tests__/settings.test.ts` "settings.update for A leaves B unchanged"                                         | matrix: `settings.get` without `propertyId` is `BAD_REQUEST`; numbers per property (`reservations/__tests__/number.test.ts`, `settings/__tests__/lockOrder.test.ts`) | Verified |
| Staff                  | `staff.list`, `staff.assign`: across                                                                                                                         | `access/__tests__/staff.test.ts` "staff.assign moves a member and null takes them off"                                   | an assigned member is refused (`PROPERTY_ACCESS`); unknown or archived property refused                                                                              | Verified |
| Notifications          | sent from events, no procedure                                                                                                                               | notifications scope "a notification about A is not sent to B staff, and its link names A"                                | a custom role with every-property access still gets them                                                                                                             | Verified |
| Jobs                   | day close, reminders, hold expiry, channel push                                                                                                              | `api/src/__tests__/jobs-scope.test.ts` "the remind job uses each property's guest messages"                              | each property's own time zone and settings                                                                                                                           | Verified |
| Timelines              | core asks `POST /api/timelines`, checked per record                                                                                                          | `api/src/__tests__/timelines-access.test.ts` "refuses a member assigned to B for an A reservation; the owner is allowed" | a request core did not sign is refused                                                                                                                               | Verified |

"Verified" means by API tests against Postgres with row-level security, run in the gates below.
Nothing was checked in a browser.

## Saruul House (acceptance 2)

`api/src/modules/settings/__tests__/saruul.test.ts`: Saruul House holds for 20 minutes and the
other property for 30; each property's settings answer its own value. Changing Saruul House to
45 minutes gives only its new holds 45 minutes: existing holds keep their deadline and the other
property stays at 30. The settings screen shows the selected property's name in its heading
(`ui/src/modules/settings/__tests__/settingsHeader.test.ts`) and saves to that property
(`settingsValues.test.ts`). In the browser this is `e2e/property-scope.spec.ts` "Saruul House
settings show 20 and the other property 30": typechecked only.

## Switching property (acceptance 3)

`ui/src/lib/__tests__/propertyChoice.test.ts` and `unsaved.test.ts`: a switch drops the old
property's cached queries, keeps the link's other parameters, and a form with unsaved changes
is registered so the switch asks first ("Discard unsaved changes and switch property?"); the
API refuses a save that names a property the member does not work in, and a record of the old
property sent with the new property's id is `NOT_FOUND`. In the browser this is
`e2e/property-scope.spec.ts` ("switching with an unsaved settings edit asks first", "switching
closes the open reservation panel", "an assigned member has no switcher", "a record link opens
in its own property"): typechecked only.

## Portal and webhook routes

The router walk covers member procedures only. Routes without a member session take their
property from the token or a stored record, tested per family:

- `/portal/v1` (and the old `/public/v1`, `/customer`): the portal token names the portal, so
  the property. `website/__tests__/portal-scope.test.ts` reads `/api/openapi/portal.json` and
  fails on an operation that is not in a family, then checks the portal of A against B for
  each family: catalog and availability, booking (holds, lookup, cancel, pay), restaurant
  (tables, orders) and the signed-in guest (`/me/*`).
- `/channels/v1` (Channex webhook): the connection comes from the URL id and its secret;
  channels scope "a Channex revision for A's connection books only into A" and
  `channels/__tests__/intake-take.test.ts` (a revision for another property is dropped).
- `/api/timelines/access`: kind and property come from the record core names;
  `api/src/__tests__/timelines-access.test.ts`.
- Payment events (`/api/events`): the folio comes from the invoice's server-set `referenceId`.
- Exempt: `/public/images` serves room photos the website shows to anyone, and the MTO inbound
  route belongs to the organisation's MTO connection, which spans every property by design.

## Known limits

- Folio numbers are counted per property, so two properties can send the same folio number to
  core accounting. Core must tell them apart by property.
- A property without its own eBarimt config uses core's workspace default config (decided by
  the owner): receipts of such properties share one eBarimt merchant.
- Guests, reservation tags, the Channex account and the MTO connection belong to the
  organisation by design.

## Gates

Run on 2026-12-07 on this branch:

- `pnpm exec vp run check`: pass.
- Whole suite (`pnpm exec vp test run --maxWorkers=4` against local Postgres): 247 files,
  2457 tests pass.
- `pnpm db:check`: pass. `pnpm check:rls`: pass. `pnpm build`: pass.
- `pnpm exec tsc -p e2e`: pass.

`e2e/property-scope.spec.ts` was typechecked only (`pnpm exec tsc -p e2e`): there is no core
stack on this machine, so no browser run was made.
