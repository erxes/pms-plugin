import { book, saves } from './desk.ts';
import { expect, pluginClient, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

test('room service goes to the selected kitchen and charges the room on delivery', async ({
  page,
  pms,
  hotel,
}) => {
  const propertyId = hotel.property.id;
  const outlet = await pms.outlet.create({ propertyId, name: 'Үндсэн ресторан' });
  const soup = await pms.service.create({ propertyId, name: 'Ногоотой шөл', price: 8_500_00 });
  await page.goto(`/pms/services/${soup.id}`);
  const destination = page.getByRole('combobox', { name: 'Захиалга хүлээн авах газар' });
  await destination.click();
  await saves(page, 'service/update', page.getByRole('option', { name: outlet.name }));
  await page.reload();
  await expect(destination).toContainText(outlet.name);

  const reservation = await book(pms, hotel);
  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const order = await pms.serviceOrder.create({
    reservationId: reservation.id,
    serviceId: soup.id,
    quantity: 2,
    note: 'Сонгиногүй',
  });

  await page.goto(`/pms/kitchen?property=${propertyId}&outlet=${outlet.id}`);
  const ticket = page.getByRole('article', { name: '201 өрөө' });
  await expect(ticket).toContainText(soup.name);
  await expect(ticket).toContainText('Сонгиногүй');
  await expectMongolian(ticket);
  await expectAccessible(page);
  await saves(
    page,
    'kitchen/markRoomOrder',
    ticket.getByRole('button', { name: 'Хоол бэлтгэж эхлэх' }),
  );
  await expect(ticket).toContainText('Хүлээн авсан');
  await saves(
    page,
    'kitchen/markRoomOrder',
    ticket.getByRole('button', { name: 'Хүргэхэд бэлэн болгох' }),
  );
  await page.reload();
  await expect(ticket).toContainText('Бэлэн');
  await ticket.getByRole('button', { name: 'Үйлчилгээний захиалгыг нээх' }).click();
  await page.getByRole('button', { name: 'Хүргэснийг батлах' }).click();
  await saves(
    page,
    'serviceOrder/complete',
    page.getByRole('button', { name: 'Батлах', exact: true }),
  );
  await expect(ticket).toHaveCount(0);
  const { folio } = await pms.reservation.get({ id: reservation.id });
  const { items } = await pms.folio.get({ id: folio.id });
  expect(items.filter((item) => item.sourceType === 'service_order')).toMatchObject([
    { sourceId: order.id, quantity: 2, amount: 17_000_00 },
  ]);
});

test('a cook prepares room service and cannot charge its folio', async ({
  page,
  api,
  pms,
  hotel,
  baseURL,
  pluginURL,
}) => {
  const propertyId = hotel.property.id;
  const outlet = await pms.outlet.create({ propertyId, name: 'Ресторан' });

  const soup = await pms.service.create({
    propertyId,
    kitchenOutletId: outlet.id,
    name: 'Банштай шөл',
    price: 9_000_00,
  });

  const reservation = await book(pms, hotel);
  await pms.stay.checkIn({ reservationId: reservation.id, idVerified: true });

  const order = await pms.serviceOrder.create({
    reservationId: reservation.id,
    serviceId: soup.id,
  });

  const role = await api.roles.create({
    name: `Тогооч ${hotel.property.code}`,
    permissions: ['pms.property.view', 'pms.kitchen.work'],
  });

  const email = `cook-${hotel.property.code}@e2e.test`;
  const password = 'Kitchen-test-123';
  const member = await api.users.invite({ email, role: role.key, password, fullName: 'Тогооч' });

  await pms.staff.assign({ userId: member.id, propertyId: hotel.property.id });
  await api.auth.signOut();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });

  await page.goto(`/pms/kitchen?property=${propertyId}&outlet=${outlet.id}`);
  const ticket = page.getByRole('article', { name: '201 өрөө' });
  await saves(
    page,
    'kitchen/markRoomOrder',
    ticket.getByRole('button', { name: 'Хоол бэлтгэж эхлэх' }),
  );
  await saves(
    page,
    'kitchen/markRoomOrder',
    ticket.getByRole('button', { name: 'Хүргэхэд бэлэн болгох' }),
  );
  await page.reload();
  await expect(ticket).toContainText('Бэлэн');
  await expect(ticket.getByRole('button')).toHaveCount(0);
  const cook = await pluginClient(page.request, baseURL, pluginURL);
  await expect(cook.serviceOrder.complete({ id: order.id })).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: 'pms.service.work' },
  });
});
