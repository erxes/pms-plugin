# api

Node 26 runs the TypeScript directly; imports carry `.ts` and `#/` is `src/`.

- `src/main.ts` starts in this order: migrations, `core.registerManifest(manifest)`,
  then the server. Core installs the plugin itself in development
  (`PLUGINS_AUTO_INSTALL`).
- `src/core.ts` holds the core client and the manifest. Every permission, event
  and kind in the manifest starts with `pms.`. A new scope waits for the
  owner's approval, so ask for one only when a procedure needs it.
- `src/server.ts` verifies the session token on `/api/rpc/*` and hands
  procedures `context.member` (`PluginMember`: `orgId`, `userId`, `can()`,
  `canChange()`).
- `src/orpc.ts`: build every procedure on `reads(action)` or `writes(action)`.
  Both check the permission and run the handler in `withOrg(member.orgId)`, so
  row-level security shows `context.tx` one organisation's rows. Queries carry
  no org filter; only an insert sets `orgId`, from `context.member`.
- Call core (`core.forOrg(orgId)...`) outside `context.tx`; a failed core call
  must not roll back the plugin's own change.
- `src/events.ts` takes the events core delivers (`POST /api/events`, verified
  with `verifyCoreEvent`): a paid, refunded or expired core invoice updates its
  folio payment.
- Tables are in `src/db/schema/` by area. `src/db/outbox.ts` publishes events
  and audit entries in the transaction of the change, and keeps each record's
  timeline in `pms_history`.
- Anything that sells, moves or frees a room first calls `lockRoomTypes`
  (`src/modules/inventory/availability.ts`), then checks, then writes. That
  lock is what refuses a double booking.
- Tests: `vite-plus/test`, through the typed client of `clientAs(orgId)` in
  `src/test/helpers.ts`; `hotel(client)` there makes a property with rooms and
  a price. `src/test/setup.ts` gives each file its own database, owned by a
  role without BYPASSRLS, so row-level security is real in tests.
