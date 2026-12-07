# Legacy hotel migration

Move a hotel from erxes 3.x MongoDB into erxes 4.0: rooms, rates and reservation history into PMS, the website into Content, and the inbox into Frontline (see [Website and inbox](#website-and-inbox)). Each workspace maps one legacy hotel's booking pipeline and rooms to a destination PMS property. A snapshot with multiple branches needs an explicit room mapping before import.

## Run

Install dependencies with `pnpm install --frozen-lockfile` from the plugin root. In `migration/`, provide a local `workspaces.json` with a key for each hotel. For example:

```json
{
  "hotel": {
    "orgId": "source-organisation-id",
    "kind": "pms",
    "currency": "MNT",
    "timezone": "Asia/Ulaanbaatar",
    "propertyCode": "HOTEL",
    "extraPipelineIds": [],
    "menuCategoryIds": ["<3.x product category of one restaurant, optional>"],
    "branchId": "<3.x PMS branch to move, when there are several>",
    "goodsCategoryIds": ["<3.x product categories sold as goods, optional>"],
    "fileUrl": "<3.x file address ending in read-file?key=, optional, for images>"
  }
}
```

Run the commands below from `migration/`, using the workspace key from that file. The exporter reads `MONGO_URL` from the environment. For a local dry run with an existing snapshot, start at the transform step.

```bash
set -a
. ~/.secrets/legacy-migration.env
set +a

pnpm run export hotel
pnpm run pms:transform hotel
pnpm run pms:load hotel
```

The transform reads the latest snapshot from `snapshot/<workspace>/`. Use `--snapshot <directory>` to select another snapshot of the same workspace. Use `--today YYYY-MM-DD` to reproduce an inventory as of a fixed date. Use the actual cutover date for the final plan. The load command previews the plan locally by default.

For cutover, pause legacy hotel writes, take the final export and check the regenerated plan. Set `ERXES_URL` for the destination organisation and sign in as a member of it with `ERXES_EMAIL` and `ERXES_PASSWORD` (the shared `migration@erxes.io` account; add `ERXES_SUBDOMAIN` when the address does not name the organisation, and `ERXES_2FA_CODE` when the account uses two-factor sign-in). An organisation key in `ERXES_API_KEY` works instead. Its PMS deployment must include `reservation.import`, `guest.import`, `reservation.importHistory`, `reservation.archive` and `room.remove`, and the organisation's PMS install must have granted core's `activities:write` scope. The member needs `pms.property.manage`, `pms.room.manage`, `pms.rate.manage`, `pms.rate.publish`, `pms.reservation.import`, `pms.reservation.manage`, the guest and outlet permissions, and core's product, product category, tag and file write. Apply the reviewed plan from the same directory.

```bash
pnpm run pms:load hotel --apply
```

Each destination keeps its own `out/<workspace>/pms-state.<host>.json` (`pms-state.<host>.<subdomain>.json` when `ERXES_SUBDOMAIN` picks an organisation on a shared host). A `pms-state.json` from the older loader stops the run until you rename it for its destination. A retry uses the recorded IDs for completed steps. Reservation imports also use a stable `externalReference`. Importing the same reference again returns the original reservation, including its original payments. Review any `failed` entries before reopening bookings.

### Undo a load

If a load went wrong and the hotel has not started working in 4.0 yet, take it back out and load again:

```sh
pnpm run pms:undo hotel           # prints what it would remove
pnpm run pms:undo hotel --apply
```

It removes the imported timeline lines, then the property with its rooms, reservations, stays and folios (`property.removeImported`, owner only). PMS refuses with `PROPERTY_NOT_IMPORTED` once the property has a reservation, payment, charge or order made in 4.0; undo then stops and leaves core untouched. Then it archives the products the load made (core only archives products), and deletes the dish and room photos, menu categories, tags and guests it made. A guest, tag or category that core already had before the load stays. Without `--apply` it asks PMS what the property removal would delete (`preview: true`), so the preview lists the products to archive. A state written before this script has no start time, so pass `--since <ISO time of the first applied load>`. When nothing fails, the state file is renamed to `.undone-<time>.json` so the next load starts fresh.

## What moves

- The hotel's branch becomes a property (`branchId` picks it when 3.x has several). Its room categories and room products become room types and rooms; a room category with subcategories gives one room type per subcategory. The lowest positive room price in each type sets its base rate.
- Deals come from the hotel's reservation pipeline and any `extraPipelineIds` in `workspaces.json`. Each room line becomes a reservation. Multiple rooms from one deal share a group name. Pending, unconfirmed and waitlisted deals become confirmed when a paid sales invoice with a positive amount identifies that deal alone. A deposit counts. Confirmation uses the first such payment time. Without that evidence they become cancelled at cutover, with the legacy stage and reason in their notes or cancellation reason. This rule applies to future dates too. A newly confirmed booking on a missing or deleted room is reported in `skipped` for room assignment. Explicit stages keep their meaning, including a guest marked in house. Regenerate the plan before loading. Reservations imported on an earlier run keep their saved status. An archived deal stays in its stage and is archived in 4.0 after the import once it has ended; one still in house, or ahead of its check-out, stays listed with `(архивласан)` in its notes. A finished or cancelled stay on a deleted room keeps that room, closed to sale, or the closed `LEGACY` room when the room is gone; those rooms are removed last, which archives a room with history. A booking that still holds a deleted room after its check-out ends: checked in becomes checked out, confirmed becomes no-show, and it is archived with a note. One still ahead on a deleted room is skipped until someone chooses its room. A deal's tags go into its notes (`Таг: Full payment`), since PMS reservations have no tags.
- A deal's 3.x activity log (created, stage moves, archived) goes onto each of its reservations' timelines at the original time, by the member who did it when a 4.0 member has their email; otherwise their name starts the line (`Web: Баталгаажаагүй → Цуцлагдсан`), and a line with no 3.x user has no author. Core writes these lines straight to the timeline, so no automation, webhook or notification fires, and a rerun adds none twice.
- Every 3.x customer becomes a guest; core matches one it knows by email or phone. A booking's guest comes from the deal or its customer links and is linked to that same guest, so a customer with no email or phone is not created twice. Each guest keeps the day 3.x first added them; a guest loaded before is moved back to that day on a rerun. The export includes room products and products used on those deals.
- With `menuCategoryIds`, each category becomes an outlet named after it: its subcategories become core product categories and its products become its dishes, at their 3.x price, each with its 3.x picture copied into core files (needs `fileUrl`). If distinct dishes share a product code ignoring case, the first successfully loaded dish keeps it. Other dishes are created separately without that code.
- Each room type's photos go onto its core product, which the booking website shows (`roomTypes[].images` on the portal): first the pictures of the 3.x website posts that name its rooms (cover first), then its room products' own pictures, up to 20, copied into core files (needs `fileUrl`).
- Customer, company and product tags become core tags of the same name and colour; a tag core has already is reused. A room's 3.x product tags become its floor (`Урд эгнээ`).
- With `goodsCategoryIds`, those categories, the ones under them and their active products become core goods products, with their tags and image.
- Imported stays retain their charges. A paid `sales:deal` or `sales:deals` invoice that identifies one eligible deal is credited once. When the deal has several rooms, the payment is split across their reservations by each room's amount, so every folio settles. The import records historical payments without charging the guest again.

## Website and inbox

Each part has its own export, transform and load, run from `migration/` with the same workspace key and the same `ERXES_*` sign-in as the PMS load. Each export reads Mongo only and writes `snapshot/<workspace>/<part>-<stamp>/`. Each load is a dry run until `--apply`. It keeps `out/<workspace>/<part>-state.<host>.json`, which maps every 3.x id to its 4.0 id, so a rerun creates nothing twice.

```bash
node cms/export.ts hotel && node cms/transform.ts hotel && node cms/load.ts hotel [--apply]
node frontline/export.ts hotel && node frontline/transform.ts hotel && node frontline/load.ts hotel [--apply]
node frontline-history/export.ts hotel && node frontline-history/transform.ts hotel && node frontline-history/load.ts hotel [--apply] [--refresh] [--channel <id> | --default-channel <id>]
```

- **Content (`cms/`)**: each 3.x client portal that holds content becomes a website. Its post types, categories, tags, pages, posts, custom field groups and menus go with it, along with their translations. Files are copied into core files. Posts and pages go through Content's `posts.import` and `pages.import`, which keep the 3.x id, dates, slug and view count and send nothing. A post keeps its author's name, and its author when a 4.0 member has the same email; a page keeps its maker the same way. Recent daily view figures do not move. Link each website to its portal by hand.
- **Inbox setup (`frontline/`)**: brings over channels and their members (matched by email), inbox tags, response templates, the knowledge base, lead forms with their fields, and ticket pipelines with their tickets. A brand that owns a knowledge base becomes a help center. Form submissions go through core's Import & export, so each keeps its original date. Tickets lose their number, creator and activity history.
- **Inbox history (`frontline-history/`)**: needs Frontline's owner-only `conversations.import`. It loads each conversation with its messages and keeps the original times, sending nothing to the customer. A conversation whose account is not connected in 4.0 goes into the channel's "Imported history" integration. Customers are matched by email or phone; one core does not know is made from their 3.x name, email and phone (most Facebook and Instagram customers have only a name). One with none of these, or matching two core customers, is skipped and counted. `--channel <id>` puts every conversation in that channel; `--default-channel <id>` puts only those whose 3.x channel has no 4.0 channel of the same name. Made customers and loaded conversations are kept in `out/<workspace>/frontline-history-state.<host>.<org>.json`, one per destination organisation. Message text that 3.x kept as its editor's JSON becomes plain text, and 3.x file links in a message (bot pictures) become its attachments. Every file is copied into core's storage, since 3.x's links stop working when it is switched off and Facebook's and Instagram's expire; one that no longer downloads keeps its old address. `--refresh` sends conversations loaded before again, and Frontline writes their messages' text and files again by id; it needs Frontline's import `refresh` (frontline-plugin #341).
- Connected accounts (Facebook, Instagram, messenger, email) need OAuth, so they can't be moved. The Frontline load lists them in `out/<workspace>/frontline-report.<host>.json` to reconnect by hand.

## Reconcile

Inspect `out/<workspace>/pms-plan.json`. Compare room and reservation counts, folio charges and credited payments. Check `skipped` for source deals without an importable room line, a recognised stage or a room on sale.

Review `invalidPaidSalesInvoiceIds` for paid sales invoices whose amount does not yield a positive payment. These are excluded from folios and cannot confirm a booking.

`unmatchedPaidSalesInvoices` counts paid sales invoices that cannot be assigned to a single importable PMS deal. This includes references to other departments, missing deals and ambiguous references. Tourism and POS invoices are outside this count. Unmatched sales invoices appear only as a count. The same rules apply to mixed snapshots exported before the scope changed.

Keep `snapshot/` and `out/` private. Both contain guest or payment data. Operator-specific plans and workspace settings stay local alongside these scripts.
