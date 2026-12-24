# api

Node 26 runs the TypeScript directly; imports carry `.ts` and `#/` is `src/`.

- `src/main.ts` starts in this order: migrations, `core.registerManifest(manifest)`,
  then the server. Core installs the plugin itself in development
  (`PLUGINS_AUTO_INSTALL`).
- `src/core.ts` holds the core client and the manifest. Every permission, event
  and kind in the manifest starts with `pms.`. A new scope waits for the
  owner's approval, so ask for one only when a procedure needs it.
- `src/server.ts` verifies the session token on `/api/rpc/*` and `/api/v1/*`
  (the same procedures as REST, documented at `/api/openapi/member.json`) and hands
  procedures `context.member` (`PluginMember`: `orgId`, `userId`, `can()`,
  `canChange()`).
- A member's `can()` is their PMS role's (`access/services/rights.ts`
  `withPmsRights`): their `pms_staff` row names the role, the property (none for
  every property) and the outlets. Core's owners, admins, plugins and organisation
  API keys keep their token's rights; an agent acting for a member gets what both
  its key and their role allow. Nobody grants, by a role or `staff.assign`, an action
  they lack, or changes their own role or row (`access/services/grants.ts`). The
  `roles_import` job builds, on deploy, the roles of members core made before roles
  moved (`access/services/legacy.ts`). A procedure on a check, line or outlet adds
  `inOutlet()`; a list of checks filters by `outletsOf()`.
- `src/orpc.ts`: build every procedure on `reads(action)` or `writes(action)`.
  Both check the permission and run the handler in `withOrg(member.orgId)`, so
  row-level security shows `context.tx` one organisation's rows. Queries carry
  no org filter; only an insert sets `orgId`, from `context.member`.
- Every procedure declares its property with a guard from
  `src/modules/access/scope.ts`, in `.use()` before `.input()`: `inProperty()`
  (the input's `propertyId`), `ofRecord(kind, key)` (the record's property;
  `ofNote` for a note), `ofSubject` (a note's subject) or `acrossProperties`
  (only members who work in every property). One that serves what every property shares goes in
  `SHARED` (`src/modules/access/shared.ts`) instead, and limits property data
  to `accessibleProperties`. `src/__tests__/propertyScope.test.ts` walks the
  router and fails on a procedure with neither.
- Call core (`core.forOrg(orgId)...`) outside a transaction. A procedure that
  needs core is built on `callsCore(action)`: it calls core first, then writes
  in `withOrg(member.orgId, ...)`.
- People and products are core's. Get a customer with `resolveGuests` or
  `customerOf` (`src/modules/guests/link.ts`) and a product with `getProduct`
  (`src/modules/sync/core-products.ts`); store core's id.
- Goods move core's stock (`src/modules/stock`). A change that sells goods runs through
  `takeFirst` (`take.ts`), which asks core with `requireStock` before it writes; any other
  change to a stock document calls `touchDoc` (`documents.ts`) in its transaction, which
  queues the whole document for the `stock_sync` job. `lines.ts` reads each kind of document.
  A row that moves goods saves its outlet's place (`placeAt`, `places.ts`): a branch and
  department pair, taken whole, so moving an outlet never moves goods already sold.
- `src/events.ts` takes the events core delivers (`POST /api/events`, verified
  with `verifyCoreEvent`): a paid, refunded or expired core invoice updates its
  folio payment, a changed, merged or deleted customer and a changed product
  update PMS's copy (`src/modules/sync/copies.ts`).
- Tables are in `src/db/schema/` by area. `src/db/outbox.ts` publishes events
  and audit entries in the transaction of the change. An event names the record
  whose Activity tab shows it (`timelineOf`); the manifest in `src/core.ts` lists
  the timelines and activity types.
- A list takes `Narrow` (`search`, `filter`) and builds its `where` with
  `narrowed` (`src/modules/listFilter.ts`) from the paths in its `FILTER` map.
- Anything that sells, moves or frees a room first calls `lockRoomTypes`
  (`src/modules/inventory/availability.ts`), then checks, then writes. That
  lock is what refuses a double booking.
- Tests: `vite-plus/test`, through the typed client of `clientAs(orgId)` in
  `src/test/helpers.ts`; `hotel(client)` there makes a property with rooms and
  a price. `src/test/setup.ts` gives each file its own database, owned by a
  role without BYPASSRLS, so row-level security is real in tests.
