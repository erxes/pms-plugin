---
name: endpoint
description: Add or change an API procedure. Use when editing api/src/modules, api/src/router.ts or the manifest's permissions, or when the UI needs data the API doesn't serve yet.
---

1. Pick the permission from `PERMISSIONS` in `api/src/core.ts`. A new one goes
   there and into `manifest.permissions`, named `pms.<record>.<verb>`.
2. Write the procedure in `api/src/modules/<module>/<module>.ts` on `reads(action)`
   or `writes(action)` from `api/src/orpc.ts`, with zod `.input()` and `.output()` schemas.
   Before `.input()`, `.use()` one property guard from `api/src/modules/access/scope.ts`:
   `inProperty()`, `ofRecord(kind, key)`, `ofSubject` or `acrossProperties`; a procedure for
   what every property shares is listed in `SHARED` (`api/src/modules/access/shared.ts`)
   instead. `api/src/__tests__/propertyScope.test.ts` fails on one with neither. Query
   through `context.tx` with no org filter: row-level security scopes it.
   Lists page by cursor, newest first, as `reservation.list` does. A procedure
   that sells, moves or frees a room calls `lockRoomTypes` first.
3. Refuse with `fail(code, message, data)` or `found(row, record)` from
   `api/src/lib/errors.ts`. A new refusal gets a code in `ERRORS` there and its
   Mongolian text, `error-<CODE>`, in `ui/src/i18n/mn.json`; the UI shows that,
   never the English `message`.
4. Add the module to `router` in `api/src/router.ts`. The UI's types follow.
5. In the UI, read with `orpc.<group>.<name>.queryOptions()` and write with
   `mutationOptions()`, invalidating `orpc.<group>.key()` on success.
6. Test it in the module's `__tests__`: the happy path, another organisation
   seeing nothing, a member of another property getting `PROPERTY_ACCESS`, and a member
   without the permission getting `NOT_ALLOWED`.

Done when that test passes in `vp run test` and `vp run check` is clean.
