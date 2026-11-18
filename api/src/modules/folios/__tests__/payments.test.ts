import { describe, expect, it } from 'vite-plus/test';
import { payableInvoices } from '#/test/fake-payments.ts';
import { type Client, clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const stayingFolio = async (client: Client) => {
  const place = await hotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio.id;
};

describe('payment requests', () => {
  it('asks for one invoice when the desk presses Ask for payment twice at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const folioId = await stayingFolio(client);

    const answers = await Promise.all(
      [1, 2].map(() => client.payment.request({ folioId, amount: NIGHT })),
    );

    const { payments } = await client.folio.get({ id: folioId });

    expect(new Set(answers.map((answer) => answer.invoiceId)).size).toBe(1);
    expect(payments.map((payment) => payment.invoiceId)).toEqual([answers[0]?.invoiceId]);
    expect(payableInvoices(org)).toHaveLength(1);
  });

  it('asks for a new invoice once the first one is on the folio', async () => {
    const client = clientAs(newOrg());
    const folioId = await stayingFolio(client);

    const first = await client.payment.request({ folioId, amount: NIGHT });
    const second = await client.payment.request({ folioId, amount: NIGHT });

    expect(second.invoiceId).not.toBe(first.invoiceId);
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      payments: [{ amount: NIGHT }, { amount: NIGHT }],
    });
  });
});
