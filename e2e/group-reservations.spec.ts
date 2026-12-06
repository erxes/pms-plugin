import type { Client } from '@pms/api';
import type { Locator, Page } from '@playwright/test';
import { daysFromNow, openReservation, saves } from './desk.ts';
import { type Hotel, expect, pluginClient, test } from './fixtures.ts';
import { expectAccessible, expectMongolian } from './screenChecks.ts';

const assignOccupant = async (
  page: Page,
  form: Locator,
  index: number,
  room: string,
  guest: string,
) => {
  await form
    .getByRole('combobox', { name: /^Өрөө(?:\s|$)/u })
    .nth(index)
    .click();
  await page.getByRole('option', { name: new RegExp(`^${room}`, 'u') }).click();
  await form
    .getByRole('button', { name: /^Зочин/u })
    .nth(index)
    .click();
  await page.keyboard.type(guest);
  await page.getByRole('option', { name: `"${guest}" шинэ зочин нэмэх` }).click();
};

const addFamilyRoom = async (pms: Client, hotel: Hotel) => {
  const family = await pms.roomType.create({
    propertyId: hotel.property.id,
    code: 'FAM',
    name: 'Гэр бүлийн өрөө',
  });

  await pms.room.create({ propertyId: hotel.property.id, roomTypeId: family.id, number: '301' });
  await pms.rate.create({ ratePlanId: hotel.plan.id, roomTypeId: family.id, amount: 25_000_000 });
};

/** Books two rooms: on a master folio, or with `deposit` required from the group. */
const bookChoir = async (page: Page, deposit?: string) => {
  await page.goto('/pms/reservations');
  await page.getByRole('button', { name: 'Шинэ захиалга' }).click();
  await page.getByRole('switch', { name: 'Бүлгийн захиалга', exact: true }).click();

  const form = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Захиалга баталгаажуулах' }) });

  await form.getByRole('textbox', { name: /^Бүлгийн нэр/u }).fill('Найрал дууны баг');
  await form.getByRole('spinbutton', { name: 'Нийт насанд хүрэгч' }).fill('2');
  const perRoom = form.getByRole('spinbutton', { name: 'Нэг өрөөнд' });

  await perRoom.fill('');
  await expect(perRoom).toHaveValue('');
  await perRoom.fill('1');
  await form.getByRole('button', { name: '2 өрөө үүсгэх' }).click();
  await expect(form).toContainText('2 өрөө · 2 зочин · 1 шөнө');

  if (!deposit) await form.getByRole('switch', { name: /^Бүлгийн нэгдсэн данс/u }).click();
  // The plan books both rooms as one Standard line; move one of them to a family room.
  const types = form.getByRole('combobox', { name: /^Өрөөний төрөл/u });
  await expect(types.first()).toHaveText('Стандарт');
  await form.getByRole('spinbutton', { name: /^Өрөө(?:\s|$)/u }).fill('1');
  await form.getByRole('button', { name: 'Өрөөний төрөл нэмэх' }).click();
  await form.locator('details summary').nth(1).click();
  await types.nth(1).click();
  await page.getByRole('option', { name: 'Гэр бүлийн өрөө' }).click();
  await form
    .getByRole('spinbutton', { name: /^Насанд хүрэгч/u })
    .nth(1)
    .fill('1');
  await expect(form).toContainText('2 өрөө · 2 зочин · 1 шөнө');

  if (deposit) {
    await form.getByRole('switch', { name: /^Бүлгээс урьдчилгаа авах/u }).click();
    await form.getByRole('spinbutton', { name: /^Авах урьдчилгаа/u }).fill(deposit);
  }

  await expectMongolian(form);
  await saves(
    page,
    'reservation/createGroup',
    form.getByRole('button', { name: 'Захиалга баталгаажуулах' }),
  );
};

const settleMaster = async (panel: Locator, screenshot: string) => {
  const page = panel.page();
  await expect(panel).toContainText('Найрал дууны баг');
  await expect(panel).toContainText(/Үлдэгдэл\s*MNT\s*400,000\.00/u);
  await page.screenshot({ path: screenshot });
  await panel.getByRole('button', { name: 'Төлбөр бүртгэх' }).click();
  const payment = panel.locator('form');
  await expect(payment.getByRole('spinbutton', { name: 'Дүн' })).toHaveValue('400000.00');
  await saves(page, 'payment/record', payment.getByRole('button', { name: 'Төлбөр бүртгэх' }));
  await expect(panel).toContainText(/Үлдэгдэл\s*MNT\s*0\.00/u);
};

test('the desk books two room types, fills the rooming list and checks the group in and out on its master folio', async ({
  page,
  pms,
  hotel,
}, info) => {
  await addFamilyRoom(pms, hotel);
  await bookChoir(page);

  const { items } = await pms.reservation.list({ propertyId: hotel.property.id });
  const standard = items.find((room) => room.roomTypeId === hotel.roomType.id);

  if (!standard?.groupId) throw new Error('The group was not saved');
  const group = { propertyId: hotel.property.id, groupId: standard.groupId };
  const detail = await openReservation(page, standard);
  await expect(detail).toContainText('Бүлгээс урьдчилгаа авахгүй');
  await detail.getByRole('button', { name: 'Өрөөний хуваарилалт засах' }).click();
  const rooming = detail.locator('form');
  // Match the order in the rooming list, independent of the hotel's numbering template.
  const saved = await pms.reservation.getGroup(group);

  for (const [index, room] of saved.rooms.entries()) {
    const isStandard = room.roomTypeId === hotel.roomType.id;
    await assignOccupant(
      page,
      rooming,
      index,
      isStandard ? '201' : '301',
      isStandard ? 'Саруул Дорж' : 'Туяа Бат',
    );
  }

  await saves(
    page,
    'reservation/setRoomingList',
    rooming.getByRole('button', { name: 'Хадгалах', exact: true }),
  );
  await expect(detail).toContainText('201 · Стандарт · Саруул Дорж');
  await expect(detail).toContainText('301 · Гэр бүлийн өрөө · Туяа Бат');
  await detail.getByRole('button', { name: 'Бүлгийн зочдыг буулгах', exact: true }).click();
  const arrival = detail.locator('form');
  await arrival.getByRole('switch', { name: 'Бүх зочны бичиг баримтыг шалгасан' }).click();
  await saves(
    page,
    'stay/checkInGroup',
    arrival.getByRole('button', { name: 'Бүлгийн зочдыг буулгах' }),
  );
  const master = (await pms.reservation.getGroup(group)).masterFolio;

  if (!master) throw new Error('Missing master folio');
  const bill = detail.getByRole('button', { name: /Бүлгийн нэгдсэн данс/u });
  await expect(bill).toContainText('400,000.00');
  await expectAccessible(page);
  await bill.click();

  const masterPanel = page
    .getByRole('complementary')
    .filter({ has: page.getByRole('heading', { level: 2, name: master.number }) });

  await settleMaster(masterPanel, info.outputPath('group-master-after-check-in.png'));
  const reloaded = await openReservation(page, standard);
  await reloaded.getByRole('button', { name: 'Бүлгийн зочдыг гаргах', exact: true }).click();
  await saves(
    page,
    'stay/checkOutGroup',
    reloaded.locator('form').getByRole('button', { name: 'Бүлгийн зочдыг гаргах' }),
  );
  await expect
    .poll(async () => (await pms.reservation.getGroup(group)).rooms.map((room) => room.status))
    .toEqual(['checked_out', 'checked_out']);
  await expect(pms.folio.get({ id: master.id })).resolves.toMatchObject({
    status: 'closed',
    totals: { balance: 0 },
  });
  await page.reload();
  await expect(bill).toContainText('Хаагдсан');
  await expect(bill).toContainText(/MNT\s*0\.00/u);
  await expect(reloaded.getByRole('button', { name: /(?:201|301) · .+ Гарсан/u })).toHaveCount(2);
  await bill.click();
  await expect(masterPanel.getByRole('heading', { level: 2 })).toContainText('Хаагдсан');
  await expect(masterPanel).toContainText(/Төлсөн\s*MNT\s*400,000\.00/u);
  await expect(masterPanel).toContainText(/Үлдэгдэл\s*MNT\s*0\.00/u);
  await page.screenshot({ path: info.outputPath('group-after-check-out.png') });
});

/** The group panel's required · received · remaining, in Mongolian. */
const depositReads = async (detail: Locator, received: string, remaining: string) => {
  await expect(detail).toContainText(/Авах урьдчилгаа\s*MNT\s*200,000\.00/u);
  await expect(detail).toContainText(new RegExp(`Төлсөн урьдчилгаа\\s*MNT\\s*${received}`, 'u'));
  await expect(detail).toContainText(new RegExp(`Үлдэгдэл урьдчилгаа\\s*MNT\\s*${remaining}`, 'u'));
};

test('the desk asks a group for a deposit, records part of it and keeps the figures through the rooming list', async ({
  page,
  pms,
  hotel,
}) => {
  await addFamilyRoom(pms, hotel);
  await bookChoir(page, '200000');

  const { items } = await pms.reservation.list({ propertyId: hotel.property.id });
  const standard = items.find((room) => room.roomTypeId === hotel.roomType.id);

  if (!standard?.groupId) throw new Error('The group was not saved');
  const group = { propertyId: hotel.property.id, groupId: standard.groupId };
  const detail = await openReservation(page, standard);
  await depositReads(detail, '0\\.00', '200,000\\.00');
  await detail.getByRole('button', { name: 'Урьдчилгаа бүртгэх' }).click();
  const payment = detail.locator('form');
  const amount = payment.getByRole('spinbutton', { name: 'Дүн' });
  await expect(amount).toHaveValue('200000.00');
  await amount.fill('75000');
  await saves(page, 'payment/record', payment.getByRole('button', { name: 'Төлбөр бүртгэх' }));
  await depositReads(detail, '75,000\\.00', '125,000\\.00');
  await expectMongolian(detail);
  await expectAccessible(page);

  await detail.getByRole('button', { name: 'Өрөөний хуваарилалт засах' }).click();
  const rooming = detail.locator('form');
  const saved = await pms.reservation.getGroup(group);
  const first = saved.rooms.findIndex((room) => room.roomTypeId === hotel.roomType.id);
  await assignOccupant(page, rooming, first, '201', 'Саруул Дорж');
  await saves(
    page,
    'reservation/setRoomingList',
    rooming.getByRole('button', { name: 'Хадгалах', exact: true }),
  );
  await expect(detail).toContainText('201 · Стандарт · Саруул Дорж');

  const reopened = await openReservation(page, standard);
  await depositReads(reopened, '75,000\\.00', '125,000\\.00');
  const { deposit } = await pms.reservation.getGroup(group);
  expect(deposit).toMatchObject({
    required: 20_000_000,
    received: 7_500_000,
    remaining: 12_500_000,
  });

  if (!deposit.folioId) throw new Error('Missing master folio');
  const master = await pms.folio.get({ id: deposit.folioId });
  expect(master.payments).toHaveLength(1);
});

test('a reservation reader sees the rooming list and cannot see the master or check the group in', async ({
  api,
  baseURL,
  hotel,
  page,
  pluginURL,
  pms,
}) => {
  const { id: propertyId, code } = hotel.property;
  const room = { roomTypeId: hotel.roomType.id, ratePlanId: hotel.plan.id };

  const result = await pms.reservation.createGroup({
    propertyId,
    groupName: 'Аяллын баг',
    checkIn: daysFromNow(0),
    checkOut: daysFromNow(1),
    stage: 'confirm',
    masterFolio: true,
    rooms: [room, room],
  });

  const reservation = await pms.reservation.get({ id: result.reservationId });

  const role = await api.roles.create({
    name: `Reservation reader ${code}`,
    permissions: ['team.view', 'pms.property.view', 'pms.reservation.view'],
  });

  const email = `group-reader-${code.toLowerCase()}@e2e.test`;
  const password = 'Role-scoped-test-1';
  await api.users.invite({ email, password, role: role.key, fullName: 'Захиалга хянагч' });
  await page.context().clearCookies();
  await api.auth.signIn({ email, password });
  await api.auth.onboarded({ language: 'mn' });
  const detail = await openReservation(page, reservation);
  await expect(detail.getByRole('button', { name: /Стандарт · /u })).toHaveCount(2);
  await expect(detail.getByRole('button', { name: /Бүлгийн нэгдсэн данс/u })).toHaveCount(0);
  await expect(detail.getByRole('button', { name: 'Өрөөний хуваарилалт засах' })).toHaveCount(0);
  await expect(detail).toContainText('Бүлгээс урьдчилгаа авахгүй');
  await expect(
    detail.getByRole('button', { name: 'Бүлгээс урьдчилгаа авах', exact: true }),
  ).toHaveCount(0);
  await expect(detail.getByRole('button', { name: 'Бүлгийн зочдыг буулгах' })).toHaveCount(0);
  const reader = await pluginClient(page.request, baseURL, pluginURL);
  const group = { propertyId, groupId: result.groupId };
  await expect(reader.reservation.getGroup(group)).resolves.toMatchObject({ masterFolio: null });
  await expect(reader.stay.checkInGroup(group)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
});
