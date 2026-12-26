# PMS architecture

The plugin follows the erxes PMS Architecture Standard. This page says how each rule of the
standard is kept, where the build differs, and what is not built yet.

## UI module layout

Each UI feature has a folder under `ui/src/modules/`. Put route screens in `pages/`, view pieces in
`components/`, React orchestration in `hooks/`, and state definitions in `states/`. Use `types/`,
`constants/`, and `utils/` for shared shapes, fixed choices, and pure helpers.

## What it owns

| Area         | Tables                                                             | API group                                                                 |
| ------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Properties   | `pms_properties`, `pms_room_types`, `pms_rooms`, `pms_room_blocks` | `property`, `roomType`, `room`                                            |
| Rates        | `pms_rate_plans`, `pms_rates`, `pms_rate_restrictions`             | `ratePlan`, `rate`, `restriction`                                         |
| Inventory    | `pms_holds` (availability itself is never stored)                  | `availability`, `accommodation`, `calendar`, `inventoryHold`              |
| Reservations | `pms_reservations`, `pms_reservation_guests`, `pms_customers`      | `reservation`, `guest`                                                    |
| Stays        | `pms_stays`, `pms_stay_rooms`                                      | `stay`                                                                    |
| Operations   | `pms_housekeeping_tasks`, `pms_maintenance_orders`                 | `housekeeping`, `maintenance`                                             |
| Services     | `pms_services`, `pms_service_orders`                               | `service`, `serviceOrder`, `/portal/v1/me` for guests' orders             |
| Folios       | `pms_folios`, `pms_folio_items`, `pms_folio_payments`              | `folio`, `payment`                                                        |
| Website      | `pms_website_access`, `pms_website_bookings`                       | `website`, `/portal/v1` for apps and servers, `/me` for guests            |
| Channels     | `pms_channel_*`                                                    | `channel`, `channelBooking`, `channelListing`, `/channels/v1` for Channex |
| MTO          | `pms_mto_links`                                                    | `mto`, `/api/mto-in/v1/provision` for MTO                                 |
| Devices      | `pms_push_devices`                                                 | `device`                                                                  |
| Other        | `pms_settings`                                                     | `settings`, `report`                                                      |

The staff app is a separate mobile app. It signs in with erxes (OAuth 2.1 and PKCE, client `pms`) and
calls `/api/v1` with the access token. Core allows only http(s) redirects, so `/mobile/callback` passes
the code on to the app's `erxespms://auth`.

## API module layout

Each API feature has a folder under `api/src/modules/`. Group oRPC handlers in `procedures/`, reads in
`queries/`, business operations in `services/`, and record shapes in `models/` or `types/`.
Create the folders a feature uses. The database tables stay in `api/src/db/schema/`.

## Property boundary

An organisation can run several properties. Every record a property owns carries its
`property_id`, and a member works in one property or in all of them.

- **Who works where.** Owners and admins work in every property. Anyone else works where their
  `pms_staff` row says: one property, or every property when it names none (Settings › Staff,
  `staff.assign`, `staff.unassign`). The row's PMS role (`pms_roles`, `role.*`) is their only
  source of `pms.*` rights, and `pms_staff_outlets` limits their POS work to those outlets
  (`inOutlet`, and `check.list` lists only theirs). A preset role is copied, not changed; a role
  a member holds is not deleted (`ROLE_IN_USE`). `accessOf` in
  `api/src/modules/access/services/access.ts` decides it.
- **Every procedure names its property.** A guard from `api/src/modules/access/scope.ts` runs
  before input validation: `inProperty()` for the input's `propertyId`, `ofRecord(kind, key)` for
  the property of the record the input names (`ofNote` for notes, `ofSubject` for a note's
  subject), and `acrossProperties` for what spans every property (creating a property, assigning
  staff, the reservation tag list, the Channex key, MTO). A member outside the property gets `PROPERTY_ACCESS`; a record of
  another property is `NOT_FOUND`, also when its id is sent with this property's `propertyId`.
  What every property shares is listed in `SHARED` (`api/src/modules/access/shared.ts`): the
  member's own access, the property list (limited to the member's properties), the reservation tag list (each
  tag's count limited to the member's properties),
  guests (core customers; their stays are filtered per property), the Channex account, core
  portals and the MTO pages. `api/src/__tests__/propertyScope.test.ts` walks the router and fails
  on a procedure with neither a guard nor a `SHARED` entry.
- **Links between records stay in one property.** A reservation, stay, folio, check, service
  order or channel mapping that names a room, room type, folio or reservation of another property
  is refused with `WRONG_PROPERTY` or `NOT_FOUND`. Idempotency keys and external references are
  the property's: the same key in A books A its own record and answers nothing of B.
- **Settings per property.** Each property has its own settings row (`pms_property_settings`):
  holds, arrivals and departures, tax, inspections, day close, guest details, payment methods,
  prefixes and counters. Settings › General edits the selected property only. A property with
  no eBarimt config of its own uses core's workspace default.
- **Background work runs per property.** Reminders, day close and channel pushes read each
  property's own settings and time zone; notifications go to members who work in the record's
  property, and their links name it; core's timeline asks the API, which refuses a member of
  another property.
- **The UI** keeps the selected property in the URL (`?property=`). A record link opens in the
  record's property; switching property drops cached data, closes an open record panel and asks
  first when a form has unsaved changes. A member of one property sees its name and no switcher.

## Plan tiers

An organisation on erxes.io starts on Free, and on new.erxes.io buys Starter; both then buy Plus
or Pro (core's `free`, `starter`, `plus`, `pro`).
`modules/access/services/tiers.ts` names the tier each paid permission needs; a member's role
grants a permission only when the tier includes it, so `settings.me` leaves it out, the UI hides
its pages, and the API answers 402 `PLAN_REQUIRED` with the tier needed.

- **Free and Starter:** properties, rooms, rates, reservations, front desk, guests, folios,
  payments, MTO. Starter holds 1 property. Free holds 1 property and 3 each of room types, rooms,
  rate plans and reservations, website bookings too. Archived and cancelled records count.
  Adding past that answers 402 `PLAN_LIMIT` with the current tier and the tier that holds more
  (`modules/access/services/limits.ts`).
- **Plus:** holds 5 properties; adds room service and reports.
- **Pro:** any number of properties; adds housekeeping, maintenance, the channel manager and
  restaurant.

Self-hosted installations get everything.

The MTO membership never locks PMS: what a SaaS organisation may use is set by its tier above,
including the free workspaces MTO creates for its members. The membership opens only the МТО
group's member pages. The staff app's token carries no tier, so PMS takes it
from core's plan with `access`.

## Rules the code keeps

- **A reservation is not a stay.** `pms_reservations` is the promise, `pms_stays` is the guest in
  the house. Check-in creates the stay; check-out ends it.
- **Room status is not availability.** A dirty room still sells. Only a room block (out of order
  or out of service), a reservation that keeps its room, or a live hold takes a night off sale.
- **Availability is computed, per room type and night, over `[checkIn, checkOut)`:**
  sellable rooms − blocked rooms − reservations that keep a room − live holds
  (`api/src/modules/inventory/queries/availability.ts`). The check-out day is free for the next guest.
- **No double booking, on the server.** Every change to inventory first locks the room type rows
  `FOR UPDATE` in id order, then counts, then writes. Two requests for the last room queue on that
  lock and the second one is refused with `NO_AVAILABILITY`. A named room is checked for overlap
  under the same lock (`ROOM_TAKEN`, `ROOM_BLOCKED`), and the exclusion constraint
  `pms_reservations_room_no_overlap` refuses two confirmed or checked-in reservations of one room
  on a night. Taking a room off sale (a block, a repair,
  not sellable, another room type) is refused with `NO_AVAILABILITY` when bookings without a room
  would need more rooms than are left.
- **Every hold ends.** A hold has `expires_at`; a pending reservation keeps its room only until
  `held_until`. Both stop counting the moment they pass, with no clean-up job.
- **Staff notes live in `pms_notes`.** One row per note, keyed by the record it is about
  (`subject_type`, `subject_id`), never copied to another record; a panel reads related records'
  notes through `note.forRecord`. The old `notes` columns are no longer read or written and stay
  in place.
- **A reservation needs no room number.** It books a room type; the room is assigned any time up
  to check-in.
- **A guest is a core customer.** The booker and every guest on a reservation are core customers,
  found or made with `customers.findOrCreate`. `pms_customers` keeps one row per customer PMS has
  seen: a copy of name, phone and email, and PMS's own fields (document, nationality, preferences).
  `core.customer.updated` refreshes the copy; `core.customer.merged` moves reservations and guest
  details to the customer core kept; `core.customer.deleted` drops the copy and the guest links,
  and its reservations and folios stay without a customer.
- **What PMS sells is a core product.** A room type is linked to one core product, and both sides
  keep one name (`core.product.updated`). A service charge on a folio names a core product; a fee
  needs none. Rate plans still price the nights.
- **PMS owns no payment.** A folio keeps charge lines and payment references. Online payments are
  core invoices (`payments.createInvoice`); core's `core.payment.*` events update the reference.
  Each property picks core's gateways, in order, and an eBarimt config (Settings › Payments for
  the sidebar's property; `properties.payment_gateway_ids`, `ebarimt_id`). Its invoices pass the
  gateway the desk picks among them, else the first; none picked: core's default gateway and
  config. PMS skips accounts that core has removed or disabled.
  For a payment requested without a receipt (`taxReceipt: false`), the property can
  pick one alternate account per provider. A QPay payment then uses the alternate QPay account.
  Providers with no active alternate use their usual account. With no gateway chosen or offered,
  a sole active alternate takes the payment, otherwise core chooses the default.
  An unpaid invoice is cancelled in core (the `void_invoices` job) once nothing is owed: the folio
  closes, the reservation ends, or the guest pays another way or through another invoice. Whatever leaves a closed folio unsettled reopens it: a late
  payment, a refund, nights taken off by an early check-out. Core's answers can arrive out of
  order; one older than what is kept changes nothing, and a paid invoice that was never kept
  here is kept when core reports it.
  Cash and card are recorded with the outside reference, once for one `idempotencyKey`. They may
  exceed the balance (a deposit is paid before the nights are posted at check-in); a negative
  balance shows as overpaid. Money handed back at the desk is recorded on its payment
  (`payment.refundRecorded`, up to what it holds, with a reason). A payment with a refund is kept;
  one entered by mistake, with none, is removed.
- **Accounting posts the folio.** An owner approves `accounting.posting.send` for PMS. In Accounting › Settings › Postings, set PMS's Sales, Advance received and Advance paid rules. Use the same guest ledger account for unpaid sales and both advances. Sales credit the revenue account for `room`, `restaurant`, `service`, `fee`, `adjustment` or `discount`. VAT and city tax rows split tax-inclusive amounts on taxed lines. Advances map `cash`, `card`, `bank_transfer`, `invoice`, `ota` and `other` to the cash, bank or settlement account.
  A folio day posts on the service date. Each payment and each refund gets its own voucher. Moving or voiding lines or removing a payment updates or cancels its voucher. PMS keeps the new version with the change and sends pending versions every minute. Installation or approval backfills earlier folios. If their earlier separate refund dates are unavailable, the accumulated refund uses the payment's last change. Accounting keeps documents awaiting a rule in Received documents for retry.
  Undoing an import sends a cancellation for each of its vouchers. A foreign-currency voucher
  uses the rate for the document date. When that rate is missing, enter it in core and retry the
  document in Accounting.
- **Goods leave core's stock.** PMS keeps no product or balance table: what it sells as goods
  (a core product of kind `goods`) moves stock through core's `stockMoves.replace`
  (`api/src/modules/stock`), once the owner approves `inventories:write`. Each outlet sells from
  one place, core's branch and department pair; with neither it sells from the organisation's
  only place, and once another outlet names a branch or department it waits for its own and
  sells no goods (`NO_STOCK_PLACE`). Outlets may share a place. Each row that moves goods saves
  the place its outlet had then, so moving an outlet moves only later goods. A check or service
  order open since before PMS kept its stock in core has none: its goods get their outlet's place
  before they go, unless core already took them from the empty place. A check is one
  document (its unvoided goods lines); a guest's QR order holds its goods while unpaid and gives
  them back when it lapses; a service order holds them at its kitchen and takes them when done;
  a goods charge on a folio names the outlet it came from (`STOCK_OUTLET_REQUIRED`). Adding a
  line, a guest order or a service order asks core first and refuses what the place lacks free
  (`NO_STOCK`: core leaves out reserved, expired and held lots); a minibar charge counts even
  below zero, since the guest already took it. The till shows what core has left of each goods
  line (`outlet.stock`) and can't pick a sold-out one; while core does not answer it shows no
  count and sells on. A give-back (a void, a lapsed order) is saved
  first. Each change queues the whole document at a new version (`stock_sync`), so a retry
  counts once; core's final refusals (a place it does not take) are logged, not retried. A
  give-back sends the document again, so core returns the goods to the lots it took them from.
  Accounting values the charges it gets as postings, each goods line at the place it left, and
  moves no stock for them.
- **A stay can split its bill.** Its main folio takes every charge by default. `folio.openSplit`
  opens another folio on the same stay, named for who pays it (a company, the guest's extras) and
  optionally for a payer customer. Each split folio claims routes: `room` (room nights at
  check-in and when the stay is extended), `restaurant` (checks charged to the room), `service` (service
  orders) and `extra` (manual charges and reservation fees). An explicit room route takes priority over group billing. A charge posted to the stay goes to the open folio
  that claims its route, else to the main folio; one route belongs to one folio. `folio.transfer`
  moves a whole charge, or part of its amount, between folios; payments stay where they were made.
  Send the current line total as `expectedAmount` when specifying an amount. A stale transfer fails.
  Drain old API instances before enabling splits. Older versions assume one folio per reservation.
  Each folio's payer gets its own invoices and eBarimt receipts. Check-out needs every folio of the
  stay settled (`BALANCE_DUE` names the folio that owes), then closes them all. `stay.checkOutQuote`
  says beforehand what each folio will owe, after an early departure reprices it, and changes nothing.
- **Core issues the eBarimt receipt.** When eBarimt is on in Settings › Integrations, core sends
  a receipt for each paid folio invoice, to the company or consumer number the request names
  (`taxBuyer`), and returns or replaces it on a refund. `receipt.*` lists a folio's receipts,
  changes who one is for, and prints or emails one in force in the print template set in core. "No eBarimt receipt" on a request (`taxReceipt: false`) asks core for
  none; turned off later, core returns an issued one. Cash, card and transfers recorded by hand
  get theirs through a job that sends them to core once the payment commits; with no eBarimt
  config on, the payment says so at once and asks core for nothing.
- **No other plugin's tables.** Core is reached through `@erxes/plugin-sdk`. Other plugins hear
  PMS through its events.
- **Tenancy is row-level security.** Every table has `org_id` and forced RLS; queries carry no
  organisation filter.
- **It runs alone.** Nothing needs TMS or a booking engine.
- **A guest sees only what they booked.** Core signs guests in; `/portal/v1/me` takes core's
  customer token with the portal token for the same portal and reads under its organisation. A guest sees reservations they are
  the booker of, but a website booking only when they were signed in while booking
  (`pms_website_bookings.customer_id`): an email or phone typed in on the website by someone
  else gives no access. Desk bookings show to the booker the desk chose. Guests pay and cancel
  only website bookings, and only while the website API and its booking group are on.
- **A service is ordered during the stay.** A property's menu (`pms_services`) sells core
  products at the property's own price; a line is turned off, never deleted. Adding a service
  with a name and a price makes its core product, and renaming it renames the product; its code and category are the product's too. A guest
  (`/portal/v1/me`) or the desk orders only while the reservation is `checked_in`, else
  `NOT_IN_HOUSE`. The order keeps the menu's price as it was. Its name follows the
  service, whatever the order's status. A wanted time is a
  request: no slot or staff is booked, but it falls in the stay and in the line's hours
  (`OUTSIDE_STAY`, `SERVICE_CLOSED`). A folio closes only once its stay's orders are settled. Marking an order done posts one folio charge whose source
  is the order (`service_order`), so doing it twice charges once, and a closed folio refuses it.
  A guest checks out only once every order is done or cancelled (`ORDERS_OPEN`), so a stay holds
  at most 20 open orders (`TOO_MANY_ORDERS`). A guest's app sends an `idempotencyKey`, so an order
  sent twice is one order. A guest may take back an order staff have not accepted; managers are
  told, since staff may have served it without accepting. Service staff find the guest with
  `serviceOrder.inHouse`, their only view of reservations.
- **Room service goes to the chosen kitchen.** The service menu can send orders to one
  outlet of the same property. The order keeps that outlet when the menu changes. A cook
  accepts it and marks it `ready` for delivery. The desk confirms delivery to post the
  service charge. A kitchen stays active while services route there or orders await delivery.
  A restaurant's own room service is a check instead: the POS opens one for an in-house guest
  (`check.open` with `roomReservationId`, `NOT_IN_HOUSE`), with no table, from the outlet's menu.
  It goes to the kitchen like any check, the ticket names the room, and it closes on that
  guest's folio or is paid at the door; the room stays on the check either way.
- **A check is a table's bill at an outlet.** A property's restaurants and bars (`pms_outlets`)
  each have a menu that sells core products at the outlet's price, as the service menu does. A
  check keeps each line at the menu's price when it was added; the same dish again, not sent yet,
  adds to its quantity. A check closes on a folio: an in-house guest's at the same property
  (`check.chargeToRoom`, `NOT_IN_HOUSE`), or a walk-in folio of its own with no reservation
  (`check.bill`), which takes payment as any folio does and closes itself once paid. `check.pay`
  bills it and records the cash or card handed over in one go; what is left is paid on that folio,
  by QR code for one. `pms.check.pay` alone asks for, polls and cancels that QR payment and
  issues, reads and prints its eBarimt, on a check's own folio at the member's outlets only
  (`access/checkFolio.ts`); any other folio takes `pms.payment.manage` or `pms.folio.view`. Each line posts once (`check_line`), at the property's tax, then the check's
  discount (a percent or an amount off the lines before tax, `pms.check.discount`) as one
  `discount` line. `check.get` quotes the same lines, so the bill shows what the folio will owe. An
  empty check is voided, not closed (`EMPTY_CHECK`). `check.split` moves lines, or part of one, to
  a new check at the same table. Restaurant staff find the guest with `check.inHouse`.
- **Lines go to the kitchen once.** `check.send` sends what is new; a sent line no longer changes,
  and comes off only with a reason kept in the audit log (`REASON_REQUIRED`). The kitchen screen
  shows a ticket per send, oldest first, and marks lines `ready` then `served`
  (`pms.kitchen.work`); billing serves what never went to the kitchen. A line stays on the screen
  until it is served, even once its check is paid; a voided check leaves it. What was handed over
  in the last hour is listed (`kitchen.served`), and a line served by mistake goes back to `ready`.
  A ticket's wait turns amber at 10 minutes and red, with a warning icon, at 20 or at its slowest
  dish's prep time when that is longer, so a slow dish is not called late before it can be ready.
- **Tables stand on a hall's floor plan.** An outlet's halls (`pms_outlet_halls`) are rooms drawn
  from above in grid units: walls corner by corner, doors, furniture and zones. `outlet.saveHall`
  saves a plan whole, tables with it, and refuses one made from an older plan (`PLAN_CHANGED`); a
  table outside the walls saves, and the editor warns. Drawing a plan is `pms.hall.manage`.
  `outlet.addTables` puts a batch on a hall's free floor (`NO_ROOM`). A table's QR code opens `https://<website domain>/t/<table id>`. A check sits at one
  table or none and keeps its name. A table or hall is turned off once no open check sits there
  (`TABLE_IN_USE`) and no booking still to come holds it (`TABLE_TAKEN`). An outlet keeps the notes a waiter adds with a tap (`quickNotes`).
- **Houses stand on a site plan.** A resort or camp has one plan of its land (`pms_site_plans`):
  landmarks, and a place for each room (`pms_room_places`), a house or a ger. `sitePlan.save` saves
  it whole and refuses one made from an older plan (`PLAN_CHANGED`). Drawing it is
  `pms.room.manage`. A room with no place is listed below the plan; an archived room leaves it.
- **A table booking holds tables at a time.** `pms_table_bookings` names tables of one hall, or the
  whole of a hall guests book whole (`bookable`), within the outlet's hours at the property's time
  zone (`SERVICE_CLOSED`). Two bookings that hold a table or the hall at once are refused
  (`TABLE_TAKEN`), the hall locked so they are checked one at a time. Seating the party opens its
  check at the first table. The floor marks a table booked within the hour. Hosts need
  `pms.table_booking.view` and `pms.table_booking.manage`.
- **A guest order is paid before anyone sees it.** `pms_guest_orders` keeps what a guest ordered from
  a table's QR code, on a walk-in folio of its own with core's invoice. Once the folio has the order's
  total, it becomes a check at the table, its lines sent to the kitchen, closed on that folio.
- A menu line copies its product's name, category and main image, so the point of sale lays the
  menu out by erxes category without calling core; product events refresh the copies. Its
  description, minutes to make and dietary tags are the dish's, the same on every outlet of the
  property that sells the product; another property keeps its own. `check.summary` adds up a property's day in its time zone: what closed checks
  sold before tax, and what their folios took by payment method.
- **The strictest restriction wins.** `pms_rate_restrictions` closes a rate plan, or all of them,
  for a room type, or all, on dates and weekdays: stop-sell, closed to arrival or departure, a
  shortest and a longest stay. Where rows overlap, the strictest value of each wins. The desk and
  the website are refused a stay they close (`CLOSED`, `STAY_LENGTH`); a price already agreed
  keeps. An `everywhere` row holds for everyone, a `channels` row only for the OTAs.
- **The OTAs sell through Channex.** An organisation keeps one Channex API key in core's vault
  (Settings › Integrations › Channex); `pms_channel_accounts` keeps its last four characters. A
  property connects once (`channel.connect`): `create` makes its Channex property, room types and
  rate plans from PMS, `link` maps one that exists. A member maps each Channex room and rate,
  checks the listing (`channelListing.validate`) and starts selling with `channel.activate`, which
  a script's token can't call. Channex's own screen (`channel.screen`) connects the OTAs.
  PMS reads the active OTA list when the property connects. After changing OTAs in Channex,
  a channel manager can select **Refresh OTA list** in the connection details (`channel.refreshChannels`).
- **PMS sends what an OTA should show.** An event that can change rooms left, prices or rules
  queues a `channel_push` job for the property's connection, one per 10-second window, since
  Channex takes 10 availability and 10 restriction calls a minute per property. A push sends 500
  days of rooms left, prices and restrictions, only the nights that differ from what it last sent
  (`pms_channel_ari`), and logs each call in `pms_channel_messages`. A paused connection sends no
  rooms. Every 10 minutes `channel_reconcile` sends what a push missed, pulls the bookings the
  webhooks missed and empties payloads and raw bookings after 30 days.
- **An OTA booking is never refused.** Channex posts each booking revision to
  `/channels/v1/channex/<org>/<connection>` with the connection's secret. PMS keeps the newest
  revision in `pms_channel_bookings` and makes one confirmed reservation per OTA room, at the
  OTA's price and terms, a group for several rooms, with what the OTA collected paid on its folio.
  It skips the availability check: a room sold that was not free is booked anyway and publishes
  `pms.inventory.oversold`. A changed revision changes the reservations; a cancelled one cancels
  them with the OTA's fee. A booking PMS can't apply (an unmapped room, a missing price) waits as
  `needs_attention` until a member fixes it and retries. PMS acknowledges a revision after its
  transaction commits, and a revision sent twice books once.
- **MTO gets the tourist counts.** A hotel that is a member of MTO, the tourism association,
  pastes the connection code MTO's staff made (`mto1_…`) into Settings › Integrations › MTO
  (`mto.connect`, `pms.settings.manage`). Core's vault keeps the code; `pms_mto_links` keeps its
  id, one link per organisation. PMS speaks MTO's network protocol v1 (the MTO plugin's
  `docs/network.md`; the schemas are copied in `modules/mto/models/protocol.ts`), only the
  push half: `connect`, then `PUT /stats` at once and from the hourly `mto_push` job when the
  counts' hash changed (otherwise `GET /status`), `disconnect` on `mto.remove`. It sends the
  last 13 months each time, an empty month too: each reservation checked in or out counts its
  adults and children in its check-in month, under the primary guest's nationality, else the
  booker's, else `Unknown`. Two letters are sent as an ISO code, other text as a name. A
  refused or failed push is kept as `lastError` and puts the tile in attention. `MTO_URLS` lists
  the MTO addresses PMS calls; unset, any outside production and none in production, where the
  API warns at start, since every MTO call and link is refused until one is listed.
  A workspace MTO makes on erxes.io for a member is linked by MTO itself:
  `POST /api/mto-in/v1/provision {orgId, code, member: {name}}`, with no session. PMS takes it
  only for a listed MTO (`403 UNTRUSTED_MTO`, before any call) whose `GET /status` for the code
  names this organisation as `expectedOrgId` (`401 INVALID_CODE`, `403 WRONG_ORGANIZATION`),
  while the organisation is linked with no other code (`409 ALREADY_LINKED`; the same code again
  is accepted). It then connects as `mto.connect` would, as `mto:provision`, under the member's
  name while there is no hotel, and answers `202`; `409 NOT_READY` until PMS is installed and
  `secrets:write` granted, `502 MTO_UNREACHABLE`.
  The hotel fills its MTO membership registration in PMS, never on MTO's website, and PMS draws
  the page itself (no frame). The sidebar's MTO group, for members with `pms.mto.registration`
  (its own group, MTO integration; no other permission includes it), holds Membership
  registration (`/pms/mto/registration`) on every tier and Job offers (`/pms/mto/jobs`). Each procedure sends MTO
  the call of the network protocol's "Members' pages" with the saved code (the schemas are copied
  in `modules/mto/models/memberPages.ts`): `mto.registration` (`GET /registration` in the UI's
  language: answers, review, payment, the form and the renewal form), `mto.startRegistration`
  (`POST /registration`: a company MTO connected by hand has none, so the page's Start
  registration has MTO start it as a draft of the company's membership type), `mto.submitRegistration`
  (`PATCH`), `mto.submitRenewal` (`PUT /registration/renewal`), `mto.uploadFile` (a PDF or image of
  at most 5 MB, sent as its bytes with `X-MTO-Filename`). The UI follows the form's `showWhen`, `hideWhen`, `otherOf`, location and
  repeat rules, checks required answers, eight-digit phones, emails and websites, and offers up to
  three branch associations when the answer to `branchAssociationJoin` is `Yes`. Sending first
  shows every answer read-only in a review dialog. The first time a member with
  `pms.mto.registration` opens `/pms` in a workspace connected to MTO, it moves them to the
  registration while it is a draft or not started; the browser keeps that per organisation and
  member (`pms:mto-first-visit:<orgId>:<userId>`), moved or not.
  Job offers are the company's own, which MTO shows on its website's job list once published;
  MTO's members apply there. The page lists them as records (`pms:mto_job`, opened in the side
  panel) with their applications: `mto.jobs` (`GET /my-jobs`), `mto.createJob` (`POST`),
  `mto.updateJob` (`PATCH /my-jobs/{id}`, also publish and unpublish), `mto.removeJob`
  (`DELETE`) and `mto.jobApplications` (`GET /my-jobs/{id}/applications`, asked each time the tab
  opens since its file links are short-lived).
  `mto.membership` sends MTO `GET /membership`; the UI asks every five minutes. Until MTO answers
  `active: true` Job offers shows a locked notice, also with no code or no answer.
  Refusals: `MTO_NOT_CONNECTED` (no code, or MTO has no `connect` yet), `MTO_NO_REGISTRATION`,
  `MTO_NOT_A_MEMBER`, `MTO_CONFLICT` (already sent, or no renewal due), `MTO_INVALID`,
  `MTO_NOT_FOUND`, `MTO_CODE_REFUSED`, `MTO_DOWN`.

## Lifecycles

- Reservation: `pending` → `confirmed` → `checked_in` → `checked_out`, or `cancelled`, `no_show`.
  Its cancellation terms are copied from the rate plan at booking and price every booked night
  given up, not only a full cancellation. Fewer nights on a confirmed reservation post a
  `Shortened stay fee`. A guest who leaves early always checks out and the room is free from
  that day; the nights not stayed come off the folio and the terms' arrival-day share of them is
  posted as an `Early departure fee`. `waiveFee` drops either fee and needs
  `pms.reservation.price_override`.
  The standard's `draft` is a pending reservation created with `hold: false`: it keeps no room.
- Hold: `active` → `confirmed` (became a reservation) or `released`; expired by time.
- Room: stored status `vacant_clean`, `vacant_dirty`, `occupied`, `inspected`. The state a member
  sees adds `out_of_order` and `out_of_service` from the block that covers today. The hourly
  `remind` job announces a block on its first day and releases one whose dates ran out; a block
  that had begun gives the room back dirty with a `deep_clean` task, unless the room has an open
  or in-progress task already. An occupied room stays occupied and gets no task.
- Housekeeping task: `open` → `in_progress` → (`awaiting_inspection`) → `done`, or `cancelled`.
  Whoever starts or completes a task becomes its assignee. Completing cleans a dirty room and
  leaves any other status alone. A new task without its own checklist copies its room type's
  cleaning checklist; the housekeeper ticks it off on completing. `housekeeping.mine` serves
  My rooms (`/pms/my-rooms`), the phone view: the member's open and in-progress tasks due by
  today, with unassigned ones for members who may clean and ones awaiting inspection for those
  who may inspect, ordered by priority, then a guest arriving today, then check-out cleans.
- Maintenance order: `open` → `in_progress` → `completed` → `closed`, or `cancelled`. Closing
  or cancelling it releases its block the same way: a dirty room and a cleaning task that
  names the order.
- A service order moves from `requested` to `accepted` to `done`. A desk service can go
  straight to `done`. A kitchen service must be `ready` before delivery. Guests can cancel a
  requested order. Staff can cancel any open order, including one ready for delivery.
- Folio: `open` → `closed`. It closes itself when a stay ends with a zero balance, or when a
  payment or refund brings it to zero after the stay ended; a walk-in folio, once it is paid or
  paid back.
- Check: `open` → `closed` (on a folio) or `voided`.
- Check line: `new` → `sent` → `ready` → `served`; billing serves a `new` line. The kitchen takes
  a line back from `ready` to `sent`, and from `served` to `ready` if it handed it over.
- Channel connection: `mapping` → `active` ⇄ `paused`. It is `failing` after 30 minutes of failed
  pushes, or at once when Channex refuses the key, and `active` again once a push gets through.
- OTA booking: `received` → `applied`, or `needs_attention` until a member retries it.

## Money

Amounts are integers in the currency's smallest unit. The price of a reservation is a snapshot
(`price`, one line per night) taken from the rate plan when it is made; a change of dates keeps the
nights already quoted. Room nights are posted to the folio at check-in, once each. A charge sent by
another system with `sourceType` and `sourceId` is posted once however often it is sent.

### Foreign cash

A folio stays in its property's currency. A property can take cash in other currencies, listed in
Settings › Payments (`cashCurrencies`). The desk picks the currency, types what the guest hands
over, and PMS converts it at core's rate for the day (Settings › Exchange rates); staff cannot
change the rate, and a day without one refuses the payment (`NO_EXCHANGE_RATE`). The payment keeps
the foreign amount and the rate, and credits the folio the converted amount less any change, which
is given in the property's currency. Only cash takes another currency (`FOREIGN_CASH_ONLY`). A
refund pays back in the payment's currency at the payment's rate, and the last one clears what is
left of it. Accounting gets the payment in its currency and the change as cash paid out in the
property's. A cash shift counts each currency on its own, at the open and the close.

### Reports

Forecast counts booked room nights over 7, 14, 30, 90, 180 or 365 nights from tomorrow, or between
two dates ahead of today, up to 366 nights. Pending reservations
(drafts and those whose hold has not run out) show apart as tentative nights and stay out of
occupancy. Rooms to sell is the calendar's free count per room type and night, negative when the
night is oversold.
Pickup and cancellations show changes in the past seven days. Booking pace compares the bookings held now with those held
at the same point a year earlier.

Occupancy counts a room sold for each night a guest occupies it: check-in to check-out, and
for a guest who stays past check-out, every night until they leave (through tonight while still
in house, as `heldUntilDay` holds the room). Those nights are overstays: the reports and the
night audit show their count, and they have no room revenue until the desk extends the stay.
ADR divides room revenue by the sold nights less overstays, so an unpriced night does not lower
it; RevPAR divides it by the nights available. A close keeps the overstays with the day's
figures, and a day that closed before they were kept shows none.

Sales groups posted charges by service date and the product's current core category. Room
charges, delivered services and billed restaurant items each count once. Charges without a
product category are grouped by kind: room nights, fees, discounts and adjustments each have a
row, and other services appear under No category. Outstanding balance lists open folios with a debit
or credit balance, oldest first, and requires permission to view folios.

### Automatic pricing

Rate managers open **Pricing rules** in PMS Settings › Prices. Each draft belongs to one property and one sale type. A member with rate publishing permission can activate it. **Try a price** checks the saved rule, even in draft, using the property's clock. The preview changes no orders.

Product selection uses the linked core product. Dish category selection uses the category on the menu item. An excluded product does not qualify. Every matching rule starts at the same base unit price. The lowest eligible price wins. A rule can set a fixed unit price, subtract an amount, or take a percentage off. Money is rounded in minor units and a price can reach zero. For example, three dishes at 10,000 with 10% off from three units cost 27,000 before additional tax. Quantity conditions count nights for a room, units of the same product in a restaurant basket, or units in one service request. The subtotal threshold uses the gross basket before discount and tax. Staff discounts are applied separately after automatic pricing.

A room rule can name who gets it: customers, customer tags, customer segments (core's saved customer views), companies, company tags or company segments. With none it prices every guest; otherwise the booking's customer, or a company they currently work at, must match one, so a booking with no customer, the website's search and channel rates get the public price. Excluded customer or company tags keep a guest out even when they match. PMS asks core for the customer's tags, current companies, their tags and segment membership only when an active rule needs them. Restaurant and service rules refuse these fields, since their orders have no booker.

A schedule can check order creation, checkout, or either instant. Window times use the hotel's zone. An overnight window belongs to the day it starts and excludes its end time. For rooms and services, the sale happens when the guest accepts the price. Unchanged reservation nights and placed service orders keep their agreed prices. A restaurant list shows last-saved ticket amounts; an open check is priced again for the bill. Settled checks and submitted QR orders keep the charge agreed for payment.

### Closing the day

Each property closes the day before once its closing hour has passed in its own time zone.
The hourly `day_close` job applies the property's closing hour and auto no-show rule, or their
workspace defaults. The default closing hour is 04:00 and the latest allowed hour is 12:00.
A close keeps the day's figures in
`pms_day_closes`: sellable rooms, rooms sold, room revenue, charges posted for that day, payments
taken, arrivals, departures and no-shows. Reports › Day close lists them. When `autoNoShow` is on,
it first marks each confirmed guest who has not checked in by then as a no-show and charges the
no-show fee on that day: the reservation's rate plan sets it (`noShowCharge`), or the property's
setting when the plan leaves it empty. A closed day is locked: its charges cannot be voided and
nothing new is posted on it, so a correction (an adjustment or discount) posts on an open day. A
property that missed closes catches up on its latest 7 days, oldest first.

Every close, by hand or by the job, runs the same checks on what stands open at the day's end.
Four block it: open cash shifts, guests due out who have not checked out, a night of an in-house
stay with no room charge (`room_night`, or a `room` charge the desk posted for that date), and
guests due in who have not checked in, unless `autoNoShow` will mark them. Pending payments,
folios of departed guests with a balance, failed receipts and restaurant checks opened before the
day ended and still open only warn. The close also reconciles
the day and stores it with the row: room charges posted against the rate's nights, restaurant
checks closed against what reached a folio or was paid, and payments by method against cash
shifts and their counts. Warnings and any difference are the day's exceptions; a member closes
only after acknowledging each of them, and the close keeps them.

Each attempt is kept in `pms_day_close_attempts`: who (empty for the job), when, and whether it
closed or which checks failed. The job stops a property's catch-up at the first day that fails,
so the business date never skips a day, and the night audit shows the job's failure reason.

The day close (`/pms/night-audit`, `pms.day.close`) closes the day after the last close, once
it has ended, and keeps who closed it. The day picker in the header opens any earlier day and the
business day, the first still open, and no later one. An open day is a checklist: what stops the
close comes first, then the warnings, then the exceptions to review, then what is clear, with
the count ready out of all. Each row carries its fix: an arrival is marked no-show or checked in,
a departure checked out or extended, a missing night posted, a shift closed, a check voided (with
`pms.check.work`), a folio, payment or receipt opened. Every arrival of the day is marked
no-show at once on the server (`reservation.noShowArrivals`), however many there are, skipping one
that changed meanwhile, and a member with `pms.folio.charge` posts every missing night of the day
at once (`day.postNights`), skipping and naming a stay whose price lacks the night; one night posts
with `day.postNight`, under the same `room_night` source as check-in, so none posts twice. A long
group pages its rows (`day.checkItems`, 50 at a time). The member ticks each exception once
reviewed, and only the ticked ones are sent as acknowledged; the one close button stays disabled
and says why until nothing stops the close and every exception is ticked, and a refused close
reloads the checklist. Below the checklist the open day shows its figures, reconciliation and
nights as they stand, the same parts as the report. A closed day shows its report: the day's
occupancy, ADR, RevPAR and restaurant sales, the reconciliation, the exceptions it kept, each
night's room charge against its rate (a missing or different charge, an overstay marked) and the
cash shifts, and downloads as CSV or prints. Reopening the
latest closed day is an approval (`approval.request` with `day.reopen`): a member with
`pms.day.reopen` asks with a reason and another member with `pms.approval.decide` approves. The
close row stays as history with both names, and the hourly job leaves a reopened day for a member
to close again.

### Cash shifts

A property turns on `cashShifts` in Settings to make each member answer for the money they take.
Off, nothing changes. On, a manager names the property's cash drawers (a front desk, a bar) and
its shift times (`Day 08:00–20:00`, `Night 20:00–08:00`), any length. The times only label a
shift and mark it overdue; no shift closes on its own.

A member opens a shift on a free drawer by counting the cash in it. The count is checked against
what the last shift left in that drawer, and a difference needs a reason. One drawer holds one
open shift, and one member holds one open shift in the workspace. While shifts are on, the front
desk and the restaurant refuse to record, refund or remove a payment until the member holds a
shift at that property (`NO_SHIFT`, `SHIFT_ELSEWHERE`).

Every money change lands on a shift as a row in `pms_drawer_movements`: a payment, a refund
(paid back by the method the member picks), a removal's reversal, cash in or cash out. A refund
counts on the shift of the member who refunds. A removal reverses on the shift that took the
payment if it is still open, else on the remover's. A gateway payment counts when core reports
the money: on the open shift of the member who asked for it, and not at all if that shift has
closed. Bank reconciliation, OTA prepayments and imports take no person's money, so they land on
no shift.

Closing counts the drawer again. The cash it should hold is the opening count plus the cash
movements, and a difference needs a reason. The member says how much stays in the drawer for the
next shift. Foreign cash is counted the same way, one count per currency the property takes or
the drawer holds (`COUNT_REQUIRED`), and never added to the property-currency total. A manager (`pms.shift.manage`) can close an absent member's shift with a reason.
Reports › Day close lists each day's shifts by the local date they opened, so a night shift sits
on the day it started.

## Events

All sixteen events of the standard are published through `core_publish_event` in the transaction
of the change: `pms.reservation.created/updated/confirmed/cancelled/no_show`,
`pms.inventory_hold.created/confirmed/released`, `pms.stay.checked_in/checked_out/room_moved`,
`pms.room.status_changed`, `pms.housekeeping.task_created/task_completed`,
`pms.maintenance.order_completed`, `pms.folio.balance_changed`. Reservation and stay events carry
the customer who booked as their subject. Four more feed the Activity tab:
`pms.maintenance.order_created` and `pms.property/room_type/rate_plan.changed`. Service orders
add `pms.service.ordered/done/cancelled`, with the stay's booker as their subject. Channels add
`pms.channel.connected/failing` and `pms.channel_booking.needs_attention` on the connection, and
`pms.inventory.oversold` on the reservation that took the room.

`api/src/manifest/activity.ts` lists each event's data fields. The manifest declares them, so core's
automation builder offers them in conditions and Insert data. `publishEvent` takes its payload
type from the list, so a missing key fails the type check; a test compares sent keys with it. A `*.changed` event sends the record's id and
`changed`, the names of the fields that changed.

Each event sits on one record's timeline (`pms.<record>`), which core shows in that record's
Activity tab. A stay's events sit on its reservation.

## Audit log

Every insert, update and delete on properties and their settings, room types, rooms, rate plans,
rates, restrictions, reservations, reservation guests, stays, folios, charges, payments, channel
bookings, day closes, approvals, restaurant checks and their lines, cash drawers, shifts and their
movements, and members' property assignments writes a row to
`pms_audit_log` from a database trigger, in the same transaction: the record, the action, the
before and after of each changed field, who did it and from where (the procedure's path, a job's
name, or `portal.*` for the website). `withOrg` sets `app.actor` and `app.source` from `asActor`,
which the procedure middleware, jobs and the portal set, so no write path can skip it. The table
has forced row-level security and refuses `UPDATE`, `DELETE` and `TRUNCATE`. `audit.list` reads it
by property, record, actor and time with `pms.audit.view`, which owners and revenue managers hold;
Settings › Staff › Audit log (`/pms/settings/audit-log`) shows it, as core keeps its own in Settings.
Core's `core_record_audit` still gets the few named actions it had (a void, a refund, a closed
order) for core's own Security log.

## Notifications

Settings › Notifications lists 25 things the team can hear about, in seven groups: reservations
(new, confirmed, changed, cancelled, no-show, paid but no room free), money (payment received,
refunded), availability (a room type running out or sold out on a night), rooms and work (room
out of order, cleaning given, room ready to inspect, maintenance opened, given, done), services
(a service ordered, a guest cancelling one), channels (a connection failing, an OTA booking
that needs attention, rooms oversold) and reminders (the day at the hotel, not arrived by 20:00, late check-out, cleaning overdue). Each is on
or off and goes to picked members, roles and, where it fits, the person responsible (who made the
reservation, the person given the task, who opened it). A notice not saved there keeps its
default. The member who did the action is never told. A notice for the person responsible goes
to owners and admins when there is nobody (overdue cleaning nobody was given).

Each notification carries its English text and values in `data.text`
(`api/src/modules/notifications/utils/words.ts`), and its Mongolian is in `api/src/manifest/translations.ts`,
so core shows it in the member's language. Guest messages are English only.

An event queues a `notify` job in its transaction (`api/src/modules/notifications/services/queue.ts`). The
job reads the rule, finds active members through core and sends core's notification, keyed so a
retry sends once. A failed send retries the job and never undoes the change. Each member chooses
in core whether they also get them by email.

Reminders come from the `remind` job, which core runs every hour for each organisation
(`api/src/modules/notifications/services/reminders/run.ts`). Each property uses its own time zone: the day at
the hotel from 7:00, not arrived from 20:00, late check-out after the check-out time, and a guest
reminder from 10:00 the day before arrival. Each reminder has one key per property and day (or per
task or booking), so the hourly runs send it once.

Guests can get five messages, each off until the hotel turns it on, by email, SMS or both:
booking confirmed, changed (new dates, room type, guests or price on a confirmed booking), cancelled
(with the refund due), payment receipt and arriving tomorrow. They go to the reservation's customer through core,
which uses the email or phone core has for them.

## Where it differs from the standard

- A group booking reserves several rooms and room types in one transaction. The desk books it
  by room-type lines with a quantity ("Standard × 20"), with no guest names or room numbers, as
  an inquiry (keeps no room), a hold until a deadline no later than check-out day, or a confirmed
  booking. A hold or confirmation gets every room or none: a shortage names the room type, night
  and counts. The organizer is every room's booker, never a room's guest. Each room has a
  reservation with the same `groupId`, and later its own primary guest, stay and personal folio.
  The desk can hold, confirm, assign guests and rooms, or check the group in or out together. A group may bill
  its room nights and discounts to one master folio. Extras stay on each guest's bill. The last
  departure settles the master under the property's checkout policy.
- `inventoryHold.confirm` makes a confirmed reservation from the hold; `reservation.create` with
  `holdId` does the same and can leave it pending.
- Property rules for holds, arrivals and departures, tax, inspections, day close and required
  guest details are each property's own (`pms_property_settings`).
- Properties can set prefixes for reservations, folios, maintenance orders and restaurant checks.
  Every counter belongs to the property: each property numbers its own reservations, folios,
  maintenance orders and checks, so the same number can appear in two properties but never twice
  in one. A number draw locks only that property's settings row. Reservation date tokens group
  the sequence by period. Existing numbers stay as issued; migration 0044 started each
  property's counters above the numbers it already held.
- Each property's settings choose the payment methods its desk takes (at least one).

## Deploying migrations 0069 to 0075

Deploy them outside service hours, with every old instance stopped first:

- All pending migrations run in one transaction (`api/src/db/migrate.ts`). It holds its locks on
  checks, folio items and payments until the last one is done, so no till can sell meanwhile.
- 0074 drops a table that instances of the version before it still read.

## Not built yet

- Channel managers other than Channex, and direct OTA connections. Sending the listing: PMS
  checks and packs it (`channelListing`), and the hotel copies it to each OTA.
- Allotments; overbooking at the desk; packages.
  A guest still in house after their check-out day keeps the room off sale for that night and
  counts in occupancy, and the late check-out reminder names them, but the extra nights are
  charged only when the desk extends the stay.
- Early check-in and late check-out fees (stays only flag them in event data); deposits taken by the desk (a website booking takes its rate plan's deposit online, or by a bank transfer staff record on its folio).
- City ledger and tax invoices.
- Booked time slots and staff capacity for services, and paying for a service when ordering: an
  order is a request, charged to the folio when done.
- Tips on a check.
- Sending a posting Accounting refused again by hand: it is resent only when its document changes.
- Deleting a room type or a rate plan (they are made inactive).

### Audit storage and access

Bank details stay out of the change history. Only the bank transfer switch is recorded.
Members with access to all properties can retrieve a deleted property's history by ID.
Core deliveries use their event type as the source. Writes without request context use
`database` and a null actor. Drain older workers before rollout to preserve member attribution.

Keep the audit log append-only. Monitor `SELECT pg_total_relation_size('pms_audit_log')`
alongside free database storage daily. Alert when projected growth would consume the remaining
space within 30 days. Expand storage before that point. Do not delete evidence to free space.

## Approval limits

A positive property limit requires a second member for refunds, voids and discounts above it.
On a folio the limit counts what members took off it without approval, so splitting a discount
or refund still asks once the parts pass it. Reopening a closed day always needs one. A member
approves their own request only when no other active member who works in the property may
decide; the audit log marks it `selfApproved`.
Use one `requestId` per `approval.request` and reuse it on retries. Core deduplicates gateway
refunds by approval ID. A refusal returns the request to pending. After a timeout the original
approver can retry. The cashier who approves a desk refund hands back the money.

Create an over-limit discounted reservation at its normal price first, then request its discount
through the reservation edit form. A waiver above the limit is refused. Post the fee and request
a folio discount instead. Restaurant and folio discounts include the tax the guest saves, at the
property's tax rate, so a folio's VAT falls with them.
