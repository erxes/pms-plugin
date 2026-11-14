# ui

The Module Federation remote `pms_ui`. web loads `./config` (`CONFIG`)
and renders `./pms` (the `Pms` export) under `/pms/*`.

- `rsbuild.config.ts` declares web's shared singletons with `import: false`,
  reading the list from `erxes-ui/federation`, so it follows the installed
  erxes-ui. A missing name bundles a second copy and breaks at runtime.
- Build pages from `erxes-ui` components and its root export. The host provides
  React, the router, the query client and erxes-ui, and web's stylesheet styles
  erxes-ui's components.
- Any Tailwind class works, on erxes-ui's tokens (`bg-muted`, `text-sm`,
  `md:grid-cols-2`). `src/styles.css` builds the plugin's own utilities, and
  `src/Pms.tsx` passes them to `addPluginStyles`, which adds only the
  classes web's stylesheet lacks. erxes-ui's design rules hold here too (its
  `AGENTS.md`, enforced by `vp run check`): no inline styles or raw colours.
- The plugin's API goes through `src/orpc.ts`:
  `useQuery(orpc.property.list.queryOptions(...))`,
  `useMutation(orpc.property.create.mutationOptions(useAfterChange(onClose)))`.
  Types come from `api/src/router.ts`; `useAfterChange` (`src/lib/mutate.ts`)
  refetches the plugin's queries and shows the API's refusal.
- `src/Pms.tsx` has the routes and the sidebar. A page is `Page` or, for the
  chosen property, `ScopedPage` (`src/components/Page.tsx`); lists are
  `DataList`, forms are native forms in a `FormSheet` (`src/components/Forms.tsx`).
- Money is an integer in the currency's smallest unit: show it with `Money`
  (`src/components/Cells.tsx`), read a typed amount with `toMinor`
  (`src/lib/format.ts`). Dates and numbers go through erxes-ui's `useFormat`.
- `useAccess().can('pms.<record>.<verb>')` (`src/lib/access.tsx`) hides what the
  member may not do; the API checks again.
- Core's API goes through `orpc` from `@erxes/core-contract/client`, the client
  web uses, with the member's own session; import it as `core` beside the
  plugin's `orpc`: `useQuery(core.users.get.queryOptions({ input: { id } }))`.
  It shares web's query cache, and the member needs the core permission the
  procedure asks for (`team.view` for team members).
- Members: `SelectMember.Field`, `SelectMember.InlineCell`, `MemberInline` and
  `useMembersById` from erxes-ui, given `members={memberQueries}` from
  `@erxes/core-contract/client`. `src/housekeeping/MemberField.tsx` is the
  member picker in a form. erxes-ui's `EntityPicker` is the searchable list
  under them, for a picker of the plugin's own records.
- Text uses `t(key, 'English default')` from `react-i18next`.
- Development: `pnpm dev:ui` serves `http://localhost:3099/remoteEntry.js`;
  web loads it from the manifest's `UI_ENTRY_URL` or from its own
  `PUBLIC_PLUGINS=pms_ui@http://localhost:3099/remoteEntry.js`.
