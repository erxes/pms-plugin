import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { nextReservationNumber } from '#/modules/reservations/services/number.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe('drawing numbers', () => {
  it('lets a booking and a check in one property draw numbers at the same time', async () => {
    const org = newOrg();
    const { property } = await hotel(clientAs(org));
    const { promise: bookingHolds, resolve: booked } = Promise.withResolvers<void>();

    // The booking takes its number, then its folio's, while a check draws its own between them.
    const booking = withOrg(org, async (tx) => {
      const number = await nextReservationNumber(tx, org, { propertyId: property.id });

      booked();
      await pause(300);

      return [number, await nextNumber(tx, org, 'folio', property.id)];
    });

    const check = withOrg(org, async (tx) => {
      await bookingHolds;

      return nextNumber(tx, org, 'check', property.id);
    });

    const [numbers, checkNumber] = await Promise.all([booking, check]);

    expect(numbers).toHaveLength(2);
    expect(checkNumber).toMatch(/^CH-/);
  });
});
