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
  `addPmsStyles` (`src/lib/pluginStyles.ts`) adds the classes web's stylesheet
  lacks. Call it in every file core loads by itself (`src/Pms.tsx`, a record
  section). erxes-ui's design rules hold here too (its
  `AGENTS.md`, enforced by `vp run check`): no inline styles or raw colours.
- The plugin's API goes through `src/orpc.ts`:
  `useQuery(orpc.property.list.queryOptions(...))`,
  `useMutation(orpc.property.create.mutationOptions(useAfterChange(onClose)))`.
  Types come from `api/src/router.ts`; `useAfterChange` (`src/lib/mutate.ts`)
  refetches the plugin's queries and shows the API's refusal.
- `src/Pms.tsx` has the routes and the sidebar. A page is `Page` or, for the
  chosen property, `ScopedPage` (`src/components/Page.tsx`). Its content is one
  `PageBody`: `full` for work screens (POS, kitchen, front desk, calendar),
  `wide` for dashboards and reports, `form` for settings and forms. No other max width.
- A list is `ListPage` (`src/components/ListPage.tsx`: core's `ViewBar` and
  `ListFilter`) around `CursorTable` (`src/components/RecordList.tsx`). It sends
  `useListFilterParams()` to the API, which does the filtering. No search box,
  status tabs or property picker above a table: each is a filter field. An empty
  filtered list is erxes-ui's `ListFilterEmpty`, which offers Clear filters.
- A record opens in core's side panel: `useOpenRecord().open` and `openNew`.
  `src/config.tsx` gives each record type its `Title`, `Actions`, `Detail`,
  `New`, tabs, `contacts` and `activity` timeline; `src/lib/records.ts` has the
  names. `/pms/<page>/:id` is the same record as a full page (`RecordPage`).
- A panel is built from `src/components/Panel.tsx`: `DetailRow` to show a
  value, `PanelForm` with `RowInput`, `RowSelect`, `RowSwitch`, `RowTextarea`
  for a native form, `WithActions` for the buttons that swap the detail for a
  form. `RecordRows` (`src/components/RecordRows.tsx`) lists child records in a
  tab. No sheet and no form in a dialog. A slot reaches its panel with
  erxes-ui's `useRecordPanel()` (`setTab`, `close`, `dismiss`).
- A form row has no placeholder that repeats its label: say a default or rule in `hint`.
  A unit goes inside the field (`RowInput unit="%"`). A create form shows only what
  creating needs, says what comes next in `PanelForm next`, and fills Code from Name
  with `RowsNameCode` (`src/components/NameCode.tsx`). A form never asks for the
  property: the sidebar's switcher chooses it. Sections after the first are `PanelSection nested`.
- Dates and times in a form are `RowDate`, `RowRange` (two dates; `nights` for a
  stay), `RowDateTime`, `RowTime` and `TimeSelect` (`src/components/DateRows.tsx`), on
  erxes-ui's `DatePicker` and a half-hour `Select`. Never a browser date or time input.
- A settings page is one react-hook-form form checked by a zod schema, laid out
  in `Form.Section` cards and ended by `Form.SaveBar`
  (`src/modules/settings/SettingsPage.tsx`). `CONFIG.settings` links it from
  core's settings sidebar, under Property management.
- A customer is core's record: show one with `ContactLink`, pick one with
  `GuestField` (`src/modules/guests/GuestField.tsx`). `recordSections` and
  `relationTabs` in `src/config.tsx` add the Guest section and the Reservations
  tab to core's customer panel. A product is picked with `ProductField`
  (`src/modules/folios/ProductField.tsx`).
- `PropertyInput` (`src/modules/rooms/Pickers.tsx`) sends a new record's property, the
  one it came from or the sidebar's; `RoomSelect` (`src/modules/rooms/components/RoomSelect.tsx`)
  is the room row of a form. `FIELD_ICONS` (`src/lib/fieldIcons.ts`) has one icon per
  kind of field.
- Money is an integer in the currency's smallest unit: show it with `Money`
  (`src/components/Cells.tsx`), read a typed amount with erxes-ui's `fromAmountInput`
  and fill an input with `toAmountInput`. Dates and numbers go through erxes-ui's `useFormat`.
- `useAccess().can('pms.<record>.<verb>')` (`src/lib/access.tsx`) hides what the
  member may not do; the API checks again.
- Core's API goes through `orpc` from `@erxes/core-contract/client`, the client
  web uses, with the member's own session; import it as `core` beside the
  plugin's `orpc`: `useQuery(core.users.get.queryOptions({ input: { id } }))`.
  It shares web's query cache, and the member needs the core permission the
  procedure asks for (`team.view` for team members).
- Members: `SelectMember.Field`, `SelectMember.InlineCell`, `MemberInline` and
  `useMembersById` from erxes-ui, given `members={memberQueries}` from
  `@erxes/core-contract/client`. `src/components/MemberField.tsx` has the
  member picker of a form and `MemberName` to show one. erxes-ui's `EntityPicker` is the searchable list
  under them, for a picker of the plugin's own records.
- Text uses `t(key, 'English default')` from `react-i18next`.
- Development: `pnpm dev:ui` serves `http://localhost:3099/remoteEntry.js`;
  web loads it from the manifest's `UI_ENTRY_URL` or from its own
  `PUBLIC_PLUGINS=pms_ui@http://localhost:3099/remoteEntry.js`.
