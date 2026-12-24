import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addMember } from '#/test/fake-team.ts';
import {
  ALL,
  NIGHT,
  clientAs,
  daysFromNow,
  givePmsRole,
  newOrg,
  type Client,
} from '#/test/helpers.ts';
import { askToReopen, latestClose, missedArrival } from './fixtures.ts';

const yesterday = daysFromNow(-1);

const closesOf = async (client: Client, propertyId: string) =>
  (await client.day.list({ propertyId, from: daysFromNow(-7), to: daysFromNow(0) })).days;

const lateMinibar = (client: Client, folioId: string, sourceId: string) =>
  client.folio.addCharge({
    folioId,
    description: 'Minibar',
    unitPrice: 5_000,
    sourceType: 'pos',
    sourceId,
    serviceDate: yesterday,
  });

describe('reopening a closed day', () => {
  it('reopens the latest day only once another member approves', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const manager = clientAs(org, ALL, 'manager');
    const { propertyId, reservation } = await missedArrival(desk, org, true);
    const folioId = (await desk.reservation.get({ id: reservation.id })).folio.id;

    addMember(org, 'manager', 'manager', true, [PERMISSIONS.approvalDecide]);
    await givePmsRole(org, 'manager', [PERMISSIONS.approvalDecide]);

    await desk.day.close({ propertyId, day: yesterday });

    const asked = await askToReopen(desk, propertyId, 'Missed minibar');

    expect(asked).toMatchObject({
      kind: 'day_reopen',
      status: 'pending',
      amount: 0,
      label: yesterday,
    });
    await expect(desk.day.audit({ propertyId })).resolves.toMatchObject({
      close: { day: yesterday, reopenedAt: null },
      reopenAsked: { id: asked.id, requestedBy: 'desk', reason: 'Missed minibar' },
    });
    await expect(desk.approval.approve({ id: asked.id })).rejects.toMatchObject({
      code: 'OWN_REQUEST',
    });
    await expect(lateMinibar(desk, folioId, 'minibar-1')).rejects.toMatchObject({
      code: 'DAY_CLOSED',
    });

    await expect(manager.approval.approve({ id: asked.id })).resolves.toMatchObject({
      status: 'approved',
    });
    await expect(lateMinibar(desk, folioId, 'minibar-2')).resolves.toMatchObject({
      serviceDate: yesterday,
    });
    await expect(desk.day.audit({ propertyId })).resolves.toMatchObject({
      day: yesterday,
      close: null,
    });

    await desk.day.close({ propertyId, day: yesterday });

    expect(await closesOf(desk, propertyId)).toMatchObject([
      { day: yesterday, closedBy: 'desk', reopenedAt: null, revenue: NIGHT + 5_000 },
      {
        day: yesterday,
        closedBy: 'desk',
        reopenedBy: 'desk',
        reopenApprovedBy: 'manager',
        reopenReason: 'Missed minibar',
      },
    ]);
  });

  it('refuses a day that is not the latest close, or asked twice', async () => {
    const org = newOrg();
    const desk = clientAs(org, ALL, 'desk');
    const manager = clientAs(org, ALL, 'manager');
    const { propertyId } = await missedArrival(desk, org, true);

    await desk.day.close({ propertyId, day: yesterday });

    const first = await latestClose(desk, propertyId);
    const asked = await askToReopen(desk, propertyId, 'Correction');

    await manager.approval.approve({ id: asked.id });
    await desk.day.close({ propertyId, day: yesterday });

    await expect(
      desk.approval.request({
        propertyId,
        requestId: crypto.randomUUID(),
        reason: 'Again',
        action: { type: 'day.reopen', closeId: first.id },
      }),
    ).rejects.toMatchObject({ code: 'DAY_CLOSED' });
  });

  it('needs its own permissions and keeps to the member’s organisation', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const { propertyId } = await missedArrival(owner, org, true);

    const desk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.dayReopen),
      'desk',
    );

    const clerk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.approvalDecide),
      'clerk',
    );

    const reports = clientAs(org, [PERMISSIONS.view, PERMISSIONS.reportView]);

    await desk.day.close({ propertyId, day: yesterday });

    await expect(askToReopen(desk, propertyId, 'Mistake')).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });

    const asked = await askToReopen(owner, propertyId, 'Mistake');

    await expect(clerk.approval.approve({ id: asked.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(reports.day.audit({ propertyId })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).day.audit({ propertyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
