# Property management

Properties, rooms, rates, reservations, stays, housekeeping, maintenance and folios

An erxes plugin for the new core (Postgres). `api/` is the API: Express 5,
oRPC and Drizzle. `ui/` is the Module Federation remote web loads. Read the
`AGENTS.md` in the folder you edit. `docs/architecture.md` has the domain rules
(a reservation is not a stay, room status is not availability, how double
booking is refused) and what is not built. `api/src/modules/properties` and
`ui/src/modules/properties` are the plainest feature: copy their shape for a new one.

<!-- quality:start -->

## Quality

Every erxes repo on the new stack has this section, unchanged. The brackets name the checks that
enforce a rule; `review` marks the part no tool can check. The rewrite keeps every feature and improves the
architecture. Agents write the code and the checks judge it, so a green check lets a change ship
without line-by-line review.

- `vp run check` is the type check: oxfmt, type-aware oxlint on tsrs and knip in about 10 s. Run it after each edit and before each commit; it replaces `tsc`. `vp run fix` formats and autofixes. [vp run check]
- Port what a feature does, not its code. Fix what the old code got wrong instead of carrying it over. [review]
- Use a maintained library when one does the job. Keep dependencies near their latest release and off deprecated APIs. [typescript/no-deprecated, review]
- One way to do each job. Search for the existing helper before writing one, merge the repeats you find, delete what nothing uses. [knip, review]
- Types flow from the database schema to the contract to the UI. Infer them, so each shape is written once. [pnpm check:generated, review]
- Parse outside input with zod and narrow it, so the code needs no `any`, cast or `!`. [typescript/no-explicit-any, typescript/no-unsafe-type-assertion, typescript/no-non-null-assertion]
- Lint and type rules are the spec: when one fires, fix the code. Silencing it is never the fix, whether by a disable comment, `@ts-ignore`, an override, an ignore, a weaker option or a raised limit. A rule that is wrong changes in its own PR. [typescript/ban-ts-comment, review]
- Split a file or function that outgrows its limit by responsibility (router, service, queries). [max-lines, max-lines-per-function, review]
- Finish the work in the change, with no TODO or FIXME left in code. [no-warning-comments]
- Tests call the public interface (HTTP, the typed client, the rendered page) and assert what it does, never source strings or code shapes. [review]
- Every test runs: a skipped test or an empty suite fails the run. A failing test gets its code or its wrong expectation fixed, never loosened or deleted. [vp run test, review]
- Log through the structured logger, with the facts as fields. A caught error is rethrown or logged with its context. [no-console, review]
- Make the long-term change in one go, with no backward-compatibility shim, stopgap or speculative option. [review]
- Docs, PRs and copy are short: plain words, active voice, what it does or the number. [review]

<!-- quality:end -->

## This repo

- `vp run check` runs the escape guard, format, lint, types, knip, the docs guard
  and `pnpm check:generated`, which compares the migrations with the schema.
- Other gates: `vp run test` on real Postgres via `DATA_TEST_URL`,
  `pnpm check:rls`, `pnpm build`. `vp run fix` formats and fixes lint.
  CI adds the image, its smoke test and `pnpm e2e` (Playwright with axe, in
  Mongolian, every page in light and dark) in core's stack from `deploy/docker-compose.yml`. A
  local stack on other ports sets `UI_PORT` and `PMS_PORT` in `deploy/.env`, and
  `pnpm e2e` then needs `E2E_BASE_URL` and `E2E_PLUGIN_URL`.
- Core finds the plugin by these names, so they stay fixed: plugin `pms`,
  remote `pms_ui` exposing `./config` and `./pms`, pages under `/pms/*`.
- Every table, index and constraint starts with `pms_`, and every table has
  `org_id` with forced row-level security, or is listed in `tools/no-org-id.sql`
  with the reason. Core and other plugins share the database. [pnpm check:rls]
- The lint rules are `@erxes/lint`'s preset (`vite.config.ts`). It,
  `tools/test/no-skips.ts` and `tools/check-rls.sql` come from core unchanged, as
  does the quality section above. Change them in core.
- The API reaches core through `@erxes/plugin-sdk` (`api/src/core.ts`), the UI
  through `@erxes/core-contract/client` with the member's session. Neither reads
  `core_*` tables or imports core's app code.
- Members are signed in by core: the UI sends a session token, the API checks it
  with `verifyPluginSession`. The same procedures are REST at `/api/v1` for
  scripts, which get the token from core with an API key, and the staff app, which signs in
  with erxes (OAuth, client `pms`) and sends its access token; `/mobile/callback` hands the
  sign-in's code to its `erxespms://auth`; `/api/openapi/member.json`
  documents them (the manifest's `api.docs`) and core's Settings › Developer › API
  reference shows it. Renaming a procedure breaks those scripts.
- A hotel's web and mobile apps (publishable key) and its server (secret key) call
  `/portal/v1` with `X-Portal-Token`, a core token for its portal's key (Settings ›
  API keys › Portal keys), which names its organisation and portal; PMS issues no keys.
  `verifyPortalRequest` checks the token, the guest, the browser's address and whom to
  rate-limit (`website/http/http.ts`). The signed-in guest's own routes are `/portal/v1/me/*`
  and need their customer token too. `/public/v1` and `/customer` are the old addresses, kept
  while sites move. `/api/openapi/portal.json` documents it and `docs/public-api.md` says how.
  Its outputs are their own schemas, so no internal field leaks.
- Products and stock are core's: read products from core, send every record that moves goods
  to core's `stockMoves.replace`, and never keep a product or balance table of your own (`stock` skill).
- Skills in `.agents/skills/`: `endpoint` for a procedure, `schema-change` for a
  table or column, `stock` for anything that sells or moves goods, `verify` before calling a change done.
- What core promises plugins, and what counts as a breaking change, is core's
  `plugin-contract` skill (erxes repo, branch `postgre`).
