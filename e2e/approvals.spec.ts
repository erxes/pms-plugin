import { stayingFolio } from './ebarimt.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible } from './screenChecks.ts';

// The e2e organisation has one member, its owner, so nobody else may decide: the requester
// approves their own refund, and the record says so.
test('a requester can read a pending refund after reload and, deciding alone, approve it', async ({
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

  await expect(pms.approval.get({ id: request.id })).resolves.toMatchObject({
    status: 'pending',
    selfApprovable: true,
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
  await expectAccessible(page);
  await panel.getByRole('button', { name: 'Зөвшөөрч гүйцэтгэх' }).click();
  await expect(panel).toContainText('Зөвшөөрсөн');
  await expect(pms.approval.get({ id: request.id })).resolves.toMatchObject({
    status: 'approved',
    requestedBy: request.requestedBy,
    decidedBy: request.requestedBy,
  });
  await expect(pms.folio.get({ id: folio.id })).resolves.toMatchObject({
    totals: { refunded: 3000 },
  });
});
