import type { Page } from '@playwright/test';
import { expect, test, coreClient, pluginClient } from './fixtures.ts';
import { expectAccessible } from './screenChecks.ts';

const note = 'Орой ирэх зочны түлхүүрийг бэлдсэн.';

const handOver = async (page: Page, desk: string) => {
  await page.goto(desk);
  await page.getByRole('button', { name: 'Ээлж авах', exact: true }).click();
  const opening = page.getByRole('form', { name: 'Ээлж авах' });
  await opening.getByLabel('Эхний үлдэгдэл').fill('100000');
  await opening.getByRole('button', { name: 'Ээлж авах', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ээлж хүлээлгэх', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Ээлж хүлээлгэх', exact: true }).click();
  const outgoing = page.getByRole('form', { name: 'Ээлж хүлээлгэх' });
  await outgoing.getByLabel('Тоолсон мөнгө').fill('99000');
  await outgoing.getByLabel('Зөрүүний шалтгаан').fill('Кассыг хоёр удаа тоолсон.');
  await outgoing.getByLabel('Дараагийн ээлжид үлдээх тэмдэглэл').fill(note);
  await outgoing.getByRole('button', { name: 'Ээлж хүлээлгэх', exact: true }).click();
  await expect(outgoing).toHaveCount(0);
  await expect(page.getByText(note, { exact: true })).toBeVisible();
};

test('two receptionists hand over the same drawer while the desk remains open', async ({
  page,
  pms,
  hotel,
  api,
  browser,
  baseURL,
  pluginURL,
}, info) => {
  const propertyId = hotel.property.id;
  const desk = `/pms/front-desk?property=${propertyId}`;

  const role = await api.roles.create({
    name: `Reception ${hotel.property.code}`,
    permissions: ['pms.property.view', 'pms.drawer.work'],
  });

  const email = `handover-${hotel.property.code}@e2e.test`;
  const password = 'Reception-handover-1';
  const receiver = await api.users.invite({ email, password, role: role.key, fullName: 'Саруул' });
  await pms.staff.assign({ userId: receiver.id, propertyId });
  await handOver(page, desk);

  const session = await browser.newContext({ baseURL });

  try {
    const second = coreClient(session.request, baseURL);
    await second.auth.signIn({ email, password });
    await second.auth.onboarded({ language: 'mn' });
    const incoming = await session.newPage();
    await incoming.addInitScript(() =>
      localStorage.setItem('erxes:ui:language', JSON.stringify('mn')),
    );
    await incoming.goto(desk);
    await expect(incoming.getByText(note, { exact: true })).toBeVisible();
    await incoming.getByRole('button', { name: 'Ээлж авах', exact: true }).click();
    const receipt = incoming.getByRole('form', { name: 'Ээлж авах' });
    await receipt.getByLabel('Хүлээн авсан мөнгө').fill('99000');
    const { shift } = await pms.drawer.current({ propertyId });

    if (!shift) throw new Error('Expected the pending handover');
    await pms.drawer.move({
      propertyId,
      shiftId: shift.id,
      requestId: crypto.randomUUID(),
      kind: 'add',
      amount: 100_000,
      reason: 'Хариултын мөнгө нэмсэн.',
    });
    const recount = receipt.getByRole('button', { name: 'Шинэ үлдэгдлийг баталгаажуулах' });
    await expect(recount).toBeVisible({ timeout: 25_000 });
    await expect(receipt.getByRole('button', { name: 'Ээлж авах', exact: true })).toBeDisabled();
    await recount.click();
    await receipt.getByLabel('Хүлээн авсан мөнгө').fill('100000');
    await expectAccessible(incoming);
    const screenshot = info.outputPath('handover.png');
    await incoming.screenshot({ path: screenshot });
    await info.attach('handover', { path: screenshot, contentType: 'image/png' });
    await receipt.getByRole('button', { name: 'Ээлж авах', exact: true }).click();
    await expect(receipt).toHaveCount(0);
    await incoming.reload();
    await expect(
      incoming.getByRole('button', { name: 'Ээлж хүлээлгэх', exact: true }),
    ).toBeVisible();
    await expect(incoming.getByText('Саруул', { exact: true }).first()).toBeVisible();
    // Desk permission alone allows the handover. The whole hotel's report has its own access.
    const asStaff = await pluginClient(session.request, baseURL, pluginURL);

    const day = new Intl.DateTimeFormat('en-CA', { timeZone: hotel.property.timezone }).format(
      new Date(),
    );

    await expect(asStaff.drawer.day({ propertyId, day })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    const report = await pms.drawer.day({ propertyId, day });
    expect(report.shifts).toMatchObject([
      { acceptedBy: receiver.id, expectedCash: 10_000_000, countedCash: 9_900_000, note },
      { holderId: receiver.id, openingCash: 10_000_000 },
    ]);
  } finally {
    await session.close();
  }
});
