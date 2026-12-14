import { forPeople } from '@erxes/core-contract';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { acrossProperties } from '#/modules/access/scope.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { refuseSupport } from '#/modules/channels/services/member.ts';
import { MembershipAnswer } from '../models/protocol.ts';
import { askMto, notConnected, refusal } from '../services/ask.ts';
import { mtoCalls } from '../services/client.ts';
import { ConnectionCode } from '../services/code.ts';
import { connectMto, removeMto } from '../services/connect.ts';
import { rememberMembership } from '../services/membership.ts';
import { MtoLink, readLink, shownLink } from '../services/link.ts';
import { syncMto } from '../services/sync.ts';
import { memberPages } from './memberPages.ts';

const MANAGE = PERMISSIONS.settingsManage;

const REGISTRATION = PERMISSIONS.mtoRegistration;

const shown = async (orgId: string) => {
  const link = await withOrg(orgId, shownLink);

  if (!link) throw notConnected();

  return link;
};

const get = reads(MANAGE)
  .use(acrossProperties)
  .route({ summary: 'The link to MTO, or null before a connection code is saved' })
  .output(MtoLink.nullable())
  .handler(({ context: { tx } }) => shownLink(tx));

const connect = callsCore(MANAGE)
  .use(acrossProperties)
  .route({
    summary: 'Save the connection code MTO made: MTO checks it, core’s vault keeps it',
    spec: forPeople,
  })
  .input(z.object({ code: ConnectionCode }))
  .output(MtoLink)
  .handler(async ({ input: { code }, context: { member } }) => {
    refuseSupport(member, 'connect to MTO', MANAGE);

    await connectMto(member.orgId, member.userId, code).catch((error: unknown) => {
      throw refusal(error);
    });

    return shown(member.orgId);
  });

const sync = callsCore(MANAGE)
  .use(acrossProperties)
  .route({ summary: 'Send MTO the tourists of the last 13 months now, changed or not' })
  .output(MtoLink)
  .handler(async ({ context: { member } }) => {
    if (!(await withOrg(member.orgId, readLink))) throw notConnected();

    await syncMto(member.orgId, { force: true });

    return shown(member.orgId);
  });

const remove = callsCore(MANAGE)
  .use(acrossProperties)
  .route({ summary: 'Disconnect from MTO and delete the connection code', spec: forPeople })
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ context: { member } }) => {
    const link = await withOrg(member.orgId, readLink);

    if (!link) throw notConnected();

    await removeMto(member.orgId, member.userId, link.secretId);

    return { ok: true as const };
  });

const membership = readsCore(REGISTRATION)
  .route({ summary: 'Whether the company’s MTO membership is active, as MTO says now' })
  .output(MembershipAnswer)
  .handler(async ({ context: { member } }) => {
    const answer = await askMto(member.orgId, mtoCalls.membership);

    rememberMembership(member.orgId, answer.active);

    return answer;
  });

export const mtoProcedures = { get, connect, sync, remove, membership, ...memberPages };
