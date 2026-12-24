import { RecordAccessCheck } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { estate } from '#/test/estate.ts';
import { givePmsRole, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreAccessCheck: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return RecordAccessCheck.parse(JSON.parse(body));
  },
}));

const base = serveApi();

/** Asks, as core does before showing a record's timeline, whether a member may read it. */
const mayRead = async (check: { orgId: string; userId: string; type: string; id: string }) => {
  const response = await fetch(`${base()}/timelines/access`, {
    method: 'POST',
    headers: { authorization: `Bearer ${JOB_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(check),
  });

  return { status: response.status, body: await response.json() };
};

describe('timeline access', () => {
  it('refuses a member assigned to B for an A reservation, or a gone one; the owner is allowed', async () => {
    const { org, owner, a, b } = await estate();
    const reservation = await owner.reservation.create(stayOf(a, 3, 5));
    const check = { orgId: org, type: 'pms.reservation', id: reservation.id };

    expect(await mayRead({ ...check, userId: b.staffId })).toEqual({
      status: 200,
      body: { allowed: false },
    });
    expect(await mayRead({ ...check, userId: a.staffId })).toEqual({
      status: 200,
      body: { allowed: true },
    });
    expect(await mayRead({ ...check, userId: `owner-${org}` })).toEqual({
      status: 200,
      body: { allowed: true },
    });
    expect(await mayRead({ ...check, userId: b.staffId, id: 'missing' })).toEqual({
      status: 200,
      body: { allowed: false },
    });
    expect(await mayRead({ ...check, userId: `owner-${org}`, id: 'missing' })).toEqual({
      status: 200,
      body: { allowed: true },
    });
  });

  it.each([
    { type: 'pms.reservation', right: PERMISSIONS.reservationView, allowed: true },
    { type: 'pms.reservation', right: PERMISSIONS.checkWork, allowed: false },
    { type: 'pms.property', right: PERMISSIONS.view, allowed: true },
    { type: 'pms.property', right: PERMISSIONS.checkWork, allowed: false },
  ])('answers $allowed for $type to a member whose PMS role holds $right', async (each) => {
    const { org, owner, a } = await estate();
    const reservation = await owner.reservation.create(stayOf(a, 3, 5));
    const id = each.type === 'pms.property' ? a.property.id : reservation.id;

    await givePmsRole(org, a.staffId, [each.right]);

    expect(await mayRead({ orgId: org, userId: a.staffId, type: each.type, id })).toEqual({
      status: 200,
      body: { allowed: each.allowed },
    });
  });

  it('refuses a request core did not sign', async () => {
    const { org, a } = await estate();

    const response = await fetch(`${base()}/timelines/access`, {
      method: 'POST',
      headers: { authorization: 'Bearer forged', 'content-type': 'application/json' },
      body: JSON.stringify({ orgId: org, userId: a.staffId, type: 'pms.property', id: 'x' }),
    });

    expect(response.status).toBe(401);
  });
});
