import type { PluginAssistantSkill } from '@erxes/core-contract';
import type { z } from 'zod';

type Skill = z.input<typeof PluginAssistantSkill>;

export const ASSISTANT_SKILLS = [
  {
    name: 'book-room',
    description:
      'Find free rooms for dates and guests, with breakfast or other meals, and book one for a guest',
    instructions: `1. \`pms:property.list\` for the property. Ask which one when there are several and the member names none.
2. \`pms:availability.search\` with \`propertyId\`, \`checkIn\` and \`checkOut\` as \`YYYY-MM-DD\` (check-out is the departure day), \`adults\` and \`children\`. Each room type lists \`available\` rooms and its rate plans' \`offers\`, each with its \`mealPlan\`; an offer with \`unavailable\` set cannot be sold, and the text says why. A guest who wants breakfast (or more meals) adds \`mealPlan: "breakfast"\`: it keeps the plans with breakfast, half board, full board or all inclusive. Prices are in the currency's smallest unit. To only answer whether rooms are free, stop here.
3. Find the guest: \`pms:guest.list\` with \`search\` (name, email or phone). Use their \`customerId\`, or send a new guest's \`firstName\` (and \`lastName\`, \`email\`, \`phone\`) in \`guests\`.
4. Show the member the room type, rate, nights and total, and wait for their OK.
5. \`pms:reservation.create\` with \`propertyId\`, \`roomTypeId\`, \`ratePlanId\`, the dates, the guest and an \`idempotencyKey\`. It starts \`pending\` and keeps the room until \`heldUntil\`; \`confirm: true\` confirms it now. A room number is optional: assign it later with \`pms:reservation.assignRoom\`.`,
  },
  {
    name: 'check-in',
    description: 'Check in an arriving guest to a ready room',
    instructions: `1. Today's arrivals: \`pms:reservation.list\` with \`propertyId\` and \`arrivingOn\` (\`YYYY-MM-DD\`), or \`search\` by number or guest name. Only a \`confirmed\` reservation checks in; \`pms:reservation.confirm\` confirms a pending one.
2. \`pms:stay.checkInRooms\` with \`reservationId\` lists the rooms of its type that can take the guest now, with each room's state.
3. \`pms:stay.checkIn\` with \`reservationId\`, and \`roomId\` when the reservation has no room yet. It creates the stay and posts the room nights to the folio. \`idVerified: true\` only when the member says the guest's document was checked.`,
  },
  {
    name: 'check-out',
    description: "Settle a guest's folio and check them out",
    instructions: `1. \`pms:reservation.get\` with the reservation \`id\`: its \`stay\` and its \`folio\` with \`totals\` (minor units). Or find the folio with \`pms:folio.list\` and \`search\` (folio or reservation number, guest name).
2. A balance due is paid first. Cash, card or bank transfer taken at the desk: \`pms:payment.record\` with \`folioId\`, \`method\`, \`amount\` and an \`idempotencyKey\`. An online payment link: \`pms:payment.request\`, which makes a core invoice for the guest.
3. \`pms:stay.checkOut\` with the stay's \`id\`. A guest leaving before the booked date gets the unstayed nights taken off and may owe an early departure fee; \`waiveFee: true\` drops it and needs the price override permission. \`leaveBalance: true\` checks out with money still owed: only when the member says so.
4. Any open service order blocks check-out: finish or cancel it with \`pms:serviceOrder.complete\` or \`pms:serviceOrder.cancel\`.`,
  },
  {
    name: 'property-report',
    description:
      "How many rooms a property has by room type, today's front desk numbers, or a period's occupancy and revenue",
    instructions: `1. \`pms:property.list\` for the \`propertyId\`. Its \`rooms\` is every room, \`sellableRooms\` the ones for sale.
2. How many rooms, by type: \`pms:roomType.list\` with \`propertyId\`. Give each type's \`rooms\` and their sum as the total, and say how many are not for sale (\`rooms\` less \`sellableRooms\`). Rooms out of order today are \`outOfOrder\` per type in \`pms:report.overview\`'s \`roomTypes\`, and \`out_of_order\` in its \`roomStates\`: mention them, as they still count in the total.
3. Today at the hotel (arrivals and departures due, in-house, room states, open housekeeping and maintenance, balances owed): \`pms:report.overview\`.
4. A period: \`pms:report.summary\` with \`from\` and \`to\` as \`YYYY-MM-DD\`, both days included, at most 366 days. It gives occupancy, room revenue, ADR and RevPAR per day and in total, bookings by channel and status, revenue by kind, and housekeeping and maintenance work.
5. Occupancy and RevPAR divide by \`available\` room nights (all rooms, or rooms less out of order, by the property's setting); give that, \`outOfOrder\` and \`sold\` with the percentage. A null figure had nothing to divide by: say it is not available, not 0.
6. Money is in the currency's smallest unit: say it in the currency.`,
  },
] satisfies Skill[];
