# Overview, forecast and reports implementation plan

## Goal and scope

Close the gaps between the PMS dashboard spec (Overview · Forecast · Reports, 200-room example) and what PMS shows today. A browser check on a seeded stack found that Overview is half built, Forecast has no page and Reports misses several reports. The API already computes future days: `report.summary` with a future `from`/`to` returns correct per-night figures. Most of the forecast work is therefore UI and a few new queries.

Out of scope, each its own plan: multi-room group booking with a master folio, an accounting export, routing guest service orders to the kitchen, and a housekeeping mobile view. These come from the same handwritten notes but touch reservations, folios and services, not reports.

## Rules and boundaries

- One formula per KPI, in `api/src/modules/reports/queries/daily.ts`. Occupancy = sold ÷ available room nights, ADR = room revenue ÷ sold, RevPAR = room revenue ÷ available. Out-of-order nights leave the base when the property's `occupancyBase` is `sellable`. Average length of stay = room nights ÷ reservations arriving in the period. Every screen reads these numbers from the API and never recomputes them in the UI.
- Forecast uses the reservations on the books: confirmed and checked-in. Room revenue comes from the stored nightly price, as the daily report does today. No guessing of "expected extra bookings"; the spec's figure has no source, and an invented number misleads the manager.
- Pickup and pace come from `pms_reservations.created_at` and `cancelled_at`. On the books as of a past date T means created at or before T and not cancelled at or before T. Pace compares the same stay dates one year earlier with T moved back one year.
- Overview counts today only. "Without a room" counts confirmed arrivals for today with no room, not every future booking.
- Revenue by source uses `pms_folio_items.source_type` (restaurant check lines, service orders, room nights), not `kind`, because restaurant and service lines share `kind = 'service'`. Items with no source fall into "Other".
- Reports and forecast need `pms.report.view`, as today. Overview money figures stay behind the same check.

## Implementation order

1. **Overview fixes.** In `report.overview`, count `unassigned` for arrivals due today only. In `ui/src/modules/overview/components/OverviewFigures.tsx`, show total rooms and today's room revenue (`rates.roomRevenue`, already returned). Add a "Needs attention" list linking each count to its filtered page: rooms to clean (housekeeping), arrivals without a room (front desk), folios with a balance (folios), overdue maintenance. Test the today-only count and a member without report access. Own paths: `api/src/modules/reports/procedures/reports.ts`, `ui/src/modules/overview`.
2. **Forecast API.** Add `report.forecast` (input `propertyId`, `days`: 7, 14, 30 or 90). It returns the `dailyOf` rows from tomorrow, period totals, occupancy and revenue by room type, and pickup: rooms added and cancelled per stay date in the last 7 days. Add `pace`: rooms on the books for the same window now and one year earlier. Split `reports.ts` into `procedures/forecast.ts` and `queries/pace.ts` to stay under the file limit. Test pickup and pace with reservations created and cancelled on known dates, a cancelled booking that must leave the count, out-of-order nights in the base, and a 90-day window crossing a month end and a year end.
3. **Forecast page.** Add a `Forecast` section under Reports (`/pms/reports?section=forecast`) with a 7/14/30/90 toggle instead of the period picker. Show headline figures (occupancy, ADR, room revenue, rooms on the books), a daily table sorted oldest first with low (< 50 %) and near-full (≥ 90 %) days marked, by-room-type rows, and pickup and pace columns. Reuse `DailyTrend`, `ReportTables` and `Figures`; no new chart library. Own paths: `ui/src/modules/reports`.
4. **Report period.** Let `ReportPeriod` pick dates after today, so Reports › By day covers past and future in one table. Keep the presets as past periods. Test `reportRange` with a future range.
5. **Missing reports.** Extend `report.summary` with: average length of stay; revenue by source (rooms, restaurant, services, other) from `source_type`; payments by method from `pms_folio_payments.method`; nights and revenue by room type; guest figures (new vs returning by `customer_id`). Add an "Outstanding" section listing open folios with a balance, oldest first. Add a "Staff" section counting check-ins, check-outs, payments taken and housekeeping tasks done per member, from the rows that record who acted. Each new section is its own `ReportSections` tab and its own procedure file. Test each total against hand-counted seed data.
6. **Company and individual filter.** Reservations have `customer_id` but no company. Add `company_id` to `pms_reservations` through the `schema-change` skill, let the reservation panel pick a core company through `@erxes/core-contract/client`, and add a booker filter (all, company, individual) to `report.summary` and `report.channels`. Test that a filtered report sums to the unfiltered one across both groups.
7. **Verification.** Run `vp run check`, `vp run test` on real Postgres, `pnpm check:rls`, `pnpm build` and the `verify` skill on a seeded stack. Check Overview, Forecast at 7 and 90 days, every new report tab, light and dark, in Mongolian. Compare one forecast day by hand against the reservations list.

## Review focus

- The same KPI giving the same number on Overview, By day and Forecast for the same date.
- Time zone: "today" and "tomorrow" are the property's local day, not the server's.
- A reservation cancelled after creation counts in pickup's cancellations and leaves the forecast.
- Out-of-order and out-of-service rooms: only out-of-order leaves the base, as the setting says.
- Query cost on a 90-day forecast for a 200-room property: one query per figure, no per-day loop.
