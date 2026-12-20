import { stayingFolio } from './ebarimt.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible } from './screenChecks.ts';

test('a requester can read a pending refund after reload but cannot approve it', async ({
  page,
  pms,
  hotel,
}) => {
  const { folio } = await stayingFolio(pms, hotel);
  const propertyId = hotel.property.id;
  const payment = await pms.payment.record({ folioId: folio.id, method: 'cash', amount: 5000 });
  const reason = 'Давхар төлсөн төлбөр';

  await pms.settings.update({ propertyId, approvalLimit: 1000 });

  const request = await pms.approval.request({
    requestId: crypto.randomUUID(),
    propertyId,
    reason,
    action: { type: 'payment.refund', paymentId: payment.id, amount: 3000 },
  });

  await page.goto(`/pms/approvals?property=${propertyId}`);
  const row = page.getByRole('main').getByRole('row').filter({ hasText: reason });
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toContainText('Буцаалт');
  await expect(row).toContainText('Та');
  await expect(row).toContainText('Хүлээгдэж буй');
  await row.getByText(request.label).click();
  const panel = page.getByRole('complementary').filter({ hasText: reason });
  await expect(panel).toContainText('Хүлээгдэж буй');
  await expect(panel.getByRole('button', { name: 'Зөвшөөрч гүйцэтгэх' })).toHaveCount(0);
  await expectAccessible(page);
  await expect(pms.approval.approve({ id: request.id })).rejects.toMatchObject({
    code: 'OWN_REQUEST',
  });
  await expect(pms.approval.get({ id: request.id })).resolves.toMatchObject({ status: 'pending' });
});
