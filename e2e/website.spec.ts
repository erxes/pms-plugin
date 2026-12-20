import { z } from 'zod';
import { daysFromNow, openReservation } from './desk.ts';
import { expect, test } from './fixtures.ts';
import { expectMongolian } from './screenChecks.ts';

const Hold = z.object({ id: z.string() });
const Booked = z.object({ number: z.string(), code: z.string() });

test('a booking from the hotel’s website reaches the desk, and the guest cancels it', async ({
  page,
  api,
  pms,
  hotel,
  request,
  pluginURL,
}) => {
  const propertyId = hotel.property.id;

  await pms.website.update({
    propertyId,
    enabled: true,
    access: ['catalog', 'availability', 'booking'],
  });

  // The website goes on a new portal; its server gets a key for it and trades it at core.
  const { portalId } = await pms.website.setPortal({
    propertyId,
    portal: { kind: 'new', name: hotel.property.name, origins: [] },
  });

  const { secret } = await api.portals.createKey({ id: portalId ?? '', name: 'Захиалгын сайт' });
  const { accessToken } = await api.portalAuth.token({ key: secret });

  const site = async (path: string, data: Record<string, unknown>) => {
    const answer = await request.post(`${pluginURL}/portal/v1${path}`, {
      headers: { 'x-portal-token': accessToken },
      data,
    });

    expect(answer.status(), path).toBe(200);

    const body: unknown = await answer.json();

    return body;
  };

  const tag = hotel.property.code.slice(1);
  const phone = '99' + tag;
  const holder = await api.customers.create({ firstName: 'Болд', primaryPhone: phone });
  const email = `nomin.${tag}@example.com`;

  const hold = Hold.parse(
    await site('/holds', {
      propertyId: hotel.property.id,
      roomTypeId: hotel.roomType.id,
      checkIn: daysFromNow(5),
      checkOut: daysFromNow(7),
      idempotencyKey: `hold-${tag}`,
    }),
  );

  const booked = Booked.parse(
    await site('/reservations', {
      holdId: hold.id,
      ratePlanId: hotel.plan.id,
      guest: { firstName: 'Номин', lastName: 'Бат', email, phone },
      idempotencyKey: `book-${tag}`,
    }),
  );

  const [reservation] = (
    await pms.reservation.list({ propertyId: hotel.property.id, search: booked.number })
  ).items;

  const customer = await api.customers.get({ id: reservation?.customerId ?? '' });

  expect(customer).toMatchObject({ primaryEmail: email, primaryPhone: null, phones: [] });
  expect(await api.customers.get({ id: holder.id })).toMatchObject({ primaryPhone: phone });

  const detail = await openReservation(page, {
    id: reservation?.id ?? '',
    number: booked.number,
  });

  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Баталгаажсан');
  await expect(detail).toContainText('Вэбсайт');
  await expect(detail).toContainText('Номин Бат');
  await expectMongolian(detail);

  await site('/reservations/cancel', { code: booked.code, email });
  await page.reload();
  await expect(detail.getByRole('heading', { level: 2 })).toContainText('Цуцлагдсан');
  await expect(detail).toContainText('Зочин вэб сайтаас цуцалсан');
  await expectMongolian(detail);
});
