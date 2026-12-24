import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { auditsOf } from '#/test/folio.ts';
import { addMember } from '#/test/fake-team.ts';
import {
  ALL,
  NIGHT,
  clientAs,
  givePmsRole,
  guest,
  hotel,
  newOrg,
  staffIn,
  stayOf,
  type Client,
} from '#/test/helpers.ts';

const LIMIT = NIGHT / 2;

/** A guest in house who paid 1.5 nights in cash, at a property whose limit is half a night. */
const paidStay = async (client: Client, limit = LIMIT) => {
  const place = await hotel(client);
  const propertyId = place.property.id;

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });
  await client.settings.update({ propertyId, approvalLimit: limit });

  const folioId = (await client.reservation.get({ id: reservation.id })).folio.id;
  const payment = await client.payment.record({ folioId, method: 'cash', amount: NIGHT * 1.5 });

  return { propertyId, folioId, payment };
};

const refunded = async (client: Client, folioId: string) =>
  (await client.folio.get({ id: folioId })).payments[0]?.refundedAmount;

/** Requests the desk member made, of one kind, already decided. */
const byDesk = (kind: string) =>
  JSON.stringify({
    match: 'all',
    rules: [
      { path: 'subject.kind', op: 'eq', value: kind },
      { path: 'subject.requestedBy', op: 'eq', value: 'desk' },
      { path: 'subject.status', op: 'in', value: ['approved', 'rejected'] },
    ],
  });

describe('approvals', () => {
  it('refunds at once below the limit, and with no limit at all', async () => {
    const client = clientAs(newOrg());
    const small = await paidStay(client);

    await client.payment.refundRecorded({
      paymentId: small.payment.id,
      amount: LIMIT,
      reason: 'Paid twice',
    });

    const unlimited = await paidStay(client, 0);

    await client.payment.refundRecorded({
      paymentId: unlimited.payment.id,
      amount: NIGHT,
      reason: 'Paid twice',
    });

    expect(await refunded(client, small.folioId)).toBe(LIMIT);
    expect(await refunded(client, unlimited.folioId)).toBe(NIGHT);
  });

  it('asks above the limit, and another member approving it refunds', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const manager = clientAs(org, ALL, 'manager');
    const { propertyId, folioId, payment } = await paidStay(desk);
    const action = { type: 'payment.refund' as const, paymentId: payment.id, amount: NIGHT };

    await expect(
      desk.payment.refundRecorded({ paymentId: payment.id, amount: NIGHT, reason: 'Paid twice' }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED', data: { limit: LIMIT, amount: NIGHT } });

    const request = { requestId: crypto.randomUUID(), propertyId, reason: 'Paid twice', action };
    const asked = await desk.approval.request(request);
    await expect(desk.approval.request(request)).resolves.toMatchObject({ id: asked.id });

    expect(asked).toMatchObject({
      status: 'pending',
      kind: 'refund',
      amount: NIGHT,
      requestedBy: 'desk',
    });
    expect(await refunded(desk, folioId)).toBe(0);

    const approved = await manager.approval.approve({ id: asked.id });

    await expect(desk.approval.request(request)).resolves.toMatchObject({
      id: asked.id,
      status: 'approved',
    });
    expect(approved).toMatchObject({ status: 'approved', decidedBy: 'manager' });
    expect(await refunded(desk, folioId)).toBe(NIGHT);
    await expect(manager.approval.approve({ id: asked.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });

    const { items } = await manager.approval.list({ propertyId, status: 'approved' });

    expect(items.map((item) => item.id)).toEqual([asked.id]);

    await expect(
      manager.approval.list({ propertyId, filter: byDesk('refund'), search: 'twice' }),
    ).resolves.toMatchObject({ items: [{ id: asked.id }], totalCount: 1 });
    await expect(
      manager.approval.list({ propertyId, filter: byDesk('void') }),
    ).resolves.toMatchObject({ items: [] });
    await expect(manager.approval.list({ propertyId, search: 'Lost key' })).resolves.toMatchObject({
      items: [],
    });
  });

  it('voids a charge above the limit once approved, and rejecting does nothing', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const manager = clientAs(org, ALL, 'manager');
    const { propertyId, folioId } = await paidStay(desk);

    const charge = await desk.folio.addCharge({
      folioId,
      kind: 'fee',
      description: 'Minibar',
      unitPrice: NIGHT,
    });

    await expect(
      desk.folio.voidItem({ itemId: charge.id, reason: 'Wrong room' }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });

    const action = { type: 'charge.void' as const, itemId: charge.id };

    const first = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Wrong room',
      action,
    });

    await expect(
      manager.approval.reject({ id: first.id, reason: 'It was ours' }),
    ).resolves.toMatchObject({ status: 'rejected', decisionReason: 'It was ours' });

    const second = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Wrong room',
      action,
    });

    await manager.approval.approve({ id: second.id });

    const { items } = await desk.folio.get({ id: folioId });

    expect(items.find((item) => item.id === charge.id)?.voidedAt).toBeInstanceOf(Date);
  });

  it('refuses to approve one’s own request while another member here may', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const { propertyId, folioId, payment } = await paidStay(desk);

    addMember(org, 'manager', 'manager', true, [PERMISSIONS.approvalDecide]);
    await givePmsRole(org, 'manager', [PERMISSIONS.approvalDecide]);

    const asked = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Paid twice',
      action: { type: 'payment.refund', paymentId: payment.id, amount: NIGHT },
    });

    await expect(desk.approval.get({ id: asked.id })).resolves.toMatchObject({
      selfApprovable: false,
    });
    await expect(desk.approval.approve({ id: asked.id })).rejects.toMatchObject({
      code: 'OWN_REQUEST',
    });
    expect(await refunded(desk, folioId)).toBe(0);
  });

  it('lets the only member here who may decide approve their own request, on record', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const { propertyId, folioId, payment } = await paidStay(desk);

    // Neither decides here: one has left, the other works in another property.
    addMember(org, 'former', 'manager', false, [PERMISSIONS.approvalDecide]);
    addMember(org, 'elsewhere', 'member', true, [PERMISSIONS.approvalDecide]);
    await desk.staff.assign({ userId: 'elsewhere', propertyId: (await hotel(desk)).property.id });

    const asked = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Paid twice',
      action: { type: 'payment.refund', paymentId: payment.id, amount: NIGHT },
    });

    await expect(desk.approval.get({ id: asked.id })).resolves.toMatchObject({
      selfApprovable: true,
    });
    await expect(desk.approval.approve({ id: asked.id })).resolves.toMatchObject({
      status: 'approved',
      requestedBy: 'desk',
      decidedBy: 'desk',
    });
    expect(await refunded(desk, folioId)).toBe(NIGHT);
    await expect(auditsOf(org, 'pms.approval.approved')).resolves.toMatchObject([
      { changes: { requestedBy: 'desk', selfApproved: true, reason: 'Paid twice' } },
    ]);
  });

  it('counts what was taken off a folio, so splitting it still asks', async () => {
    const client = clientAs(newOrg());
    const { folioId, payment } = await paidStay(client);
    const part = LIMIT / 2;

    await client.payment.refundRecorded({
      paymentId: payment.id,
      amount: part,
      reason: 'Paid twice',
    });
    await client.folio.adjust({ folioId, kind: 'discount', description: 'Noise', amount: part });

    await expect(
      client.folio.adjust({ folioId, kind: 'discount', description: 'Noise', amount: 1 }),
    ).rejects.toMatchObject({
      code: 'APPROVAL_REQUIRED',
      data: { limit: LIMIT, amount: LIMIT + 1 },
    });
    await expect(
      client.payment.refundRecorded({ paymentId: payment.id, amount: 1, reason: 'Paid twice' }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });

    // Another folio starts from nothing, and a charge put back on this one takes nothing off.
    const other = await paidStay(client);

    await client.folio.adjust({
      folioId: other.folioId,
      kind: 'discount',
      description: 'Noise',
      amount: LIMIT,
    });
    await client.folio.adjust({ folioId, description: 'Minibar missed', amount: 5_000 });
    expect(await refunded(client, folioId)).toBe(part);
  });

  it('needs pms.approval.decide to approve', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const { propertyId, payment } = await paidStay(desk);

    const clerk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.approvalDecide),
      'clerk',
    );

    const asked = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Paid twice',
      action: { type: 'payment.refund', paymentId: payment.id, amount: NIGHT },
    });

    await expect(clerk.approval.approve({ id: asked.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.approvalDecide },
    });
    await expect(clerk.approval.reject({ id: asked.id, reason: 'No' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });

  it('refuses decisions and reads from another property', async () => {
    const org = newOrg();
    const desk = clientAs(org);
    const { propertyId, payment } = await paidStay(desk);
    const other = await staffIn(org, (await hotel(desk)).property.id);

    const { id } = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Overpayment',
      action: { type: 'payment.refund', paymentId: payment.id, amount: NIGHT },
    });

    const refused = { code: 'PROPERTY_ACCESS' };
    await expect(other.approval.get({ id })).rejects.toMatchObject(refused);
    await expect(other.approval.list({ propertyId })).rejects.toMatchObject(refused);
    await expect(other.approval.approve({ id })).rejects.toMatchObject(refused);
    await expect(other.approval.reject({ id, reason: 'No' })).rejects.toMatchObject(refused);
  });

  it('shows another organisation nothing', async () => {
    const desk = clientAs(newOrg(), ALL, 'desk');
    const other = clientAs(newOrg(), ALL, 'manager');
    const { propertyId, payment } = await paidStay(desk);

    const asked = await desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Paid twice',
      action: { type: 'payment.refund', paymentId: payment.id, amount: NIGHT },
    });

    await expect(other.approval.approve({ id: asked.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(other.approval.list({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      other.approval.request({
        requestId: crypto.randomUUID(),
        propertyId: (await hotel(other)).property.id,
        reason: 'Paid twice',
        action: { type: 'payment.refund', paymentId: payment.id, amount: NIGHT },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

it('hides another property’s payment balance before refund validation', async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const { payment } = await paidStay(owner);
  const propertyId = (await hotel(owner)).property.id;
  const other = await staffIn(org, propertyId);
  await expect(
    other.approval.request({
      propertyId,
      requestId: crypto.randomUUID(),
      reason: 'Overpaid',
      action: { type: 'payment.refund', paymentId: payment.id, amount: 5 * NIGHT },
    }),
  ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'payment' } });
});
