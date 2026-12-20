import { expect, it } from 'vite-plus/test';
import { payInvoice } from '#/test/fake-payments.ts';
import { loseAnswers } from '#/test/fake-recorded.ts';
import { refundsOf } from '#/test/fake-refunds.ts';
import { setup } from '#/test/folio.ts';
import { ALL, clientAs, NIGHT } from '#/test/helpers.ts';

const requestRefund = async (amount: number) => {
  const { org, client, folio, place } = await setup();
  const manager = clientAs(org, ALL, 'manager');
  const payment = await client.payment.request({ folioId: folio.id });
  payInvoice(org, payment.invoiceId ?? '');
  await client.payment.refresh({ paymentId: payment.id });

  const input = {
    propertyId: place.property.id,
    requestId: crypto.randomUUID(),
    reason: 'Overpayment',
    action: { type: 'payment.gatewayRefund' as const, paymentId: payment.id, amount },
  };

  const { id } = await client.approval.request(input);

  return { org, client, manager, id, input };
};

it('keeps one gateway refund after losing both request and gateway responses', async () => {
  const { org, client, manager, id, input } = await requestRefund(NIGHT / 4);
  await expect(client.approval.request(input)).resolves.toMatchObject({ id });
  loseAnswers(org, 1);
  await expect(manager.approval.approve({ id })).rejects.toThrow('timeout');
  expect((await client.approval.get({ id })).status).toBe('processing');
  await expect(manager.approval.approve({ id })).resolves.toMatchObject({ status: 'approved' });
  expect(refundsOf(org)).toMatchObject([{ amount: NIGHT / 4, dedupeKey: 'approval:' + id }]);
});

it('allows rejection after a definite gateway refusal', async () => {
  const { manager, id } = await requestRefund(NIGHT * 100);
  await expect(manager.approval.approve({ id })).rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });
  await expect(manager.approval.reject({ id, reason: 'Amount refused' })).resolves.toMatchObject({
    status: 'rejected',
  });
});

it('gives back to the limit what a refund core refused had taken', async () => {
  const { org, client, folio, place } = await setup();
  await client.settings.update({ propertyId: place.property.id, approvalLimit: NIGHT * 2 });
  const payment = await client.payment.request({ folioId: folio.id });
  payInvoice(org, payment.invoiceId ?? '');
  await client.payment.refresh({ paymentId: payment.id });

  await expect(
    client.payment.refund({ paymentId: payment.id, amount: NIGHT * 2, reason: 'Overpayment' }),
  ).rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });
  await expect(
    client.folio.adjust({
      folioId: folio.id,
      kind: 'discount',
      description: 'Noise',
      amount: NIGHT * 2,
    }),
  ).resolves.toMatchObject({ amount: -NIGHT * 2 });
});
