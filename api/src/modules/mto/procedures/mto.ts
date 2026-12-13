import { forPeople } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { acrossProperties } from '#/modules/access/scope.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { refuseSupport } from '#/modules/channels/services/member.ts';
import { FormSessionAnswer, MembershipAnswer, MTO_PAGES } from '../models/protocol.ts';
import { MtoError, mtoCalls } from '../services/client.ts';
import { ConnectionCode } from '../services/code.ts';
import { connectMto, removeMto } from '../services/connect.ts';
import { rememberMembership } from '../services/membership.ts';
import { MtoLink, readLink, savedCode, shownLink } from '../services/link.ts';
import { syncMto } from '../services/sync.ts';

const MANAGE = PERMISSIONS.settingsManage;

const REGISTRATION = PERMISSIONS.mtoRegistration;

const notConnected = () => fail('MTO_NOT_CONNECTED', 'Connect to MTO first');

/** MTO's refusal as the member's error. */
const refusal = (error: unknown) => {
  if (!(error instanceof MtoError)) return error;

  if (error.code === 'UNTRUSTED_NETWORK') {
    return fail('UNTRUSTED_NETWORK', 'This PMS does not send to that MTO address');
  }

  if (error.code === 'UNREACHABLE') return fail('MTO_DOWN', error.message);

  if (error.code === 'INVALID_CODE') {
    return fail('MTO_CODE_REFUSED', 'MTO does not know this code, or made a newer one');
  }

  if (error.code === 'WRONG_ORGANIZATION') {
    return fail('MTO_WRONG_ORGANIZATION', 'This code is connected to another organisation');
  }

  if (error.code === 'NOT_CONNECTED') return notConnected();

  if (error.code === 'NO_REGISTRATION') {
    return fail('MTO_NO_REGISTRATION', 'Register the company on the MTO website first');
  }

  if (error.code === 'WEBSITE_NOT_SET') {
    return fail('MTO_WEBSITE_NOT_SET', 'MTO has not set its website address yet');
  }

  if (error.code === 'NOT_A_MEMBER') {
    return fail('MTO_NOT_A_MEMBER', 'This page opens once the MTO membership is active');
  }

  return fail('MTO_REFUSED', error.message, { code: error.code, reason: error.message });
};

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

/** The saved code, for a call the member makes to MTO. */
const codeOf = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  if (!link) throw notConnected();

  return savedCode(orgId, link.secretId).catch(passCoreError('the vault'));
};

const formSession = readsCore(REGISTRATION)
  .route({
    summary:
      'Open one of the company’s MTO pages, the membership registration by default: an address valid for two hours',
  })
  .input(z.object({ page: z.enum(MTO_PAGES).default('registration') }))
  .output(FormSessionAnswer)
  .handler(async ({ input: { page }, context: { member } }) => {
    const code = await codeOf(member.orgId);

    return mtoCalls.formSession(code, { page }).catch((error: unknown) => {
      throw refusal(error);
    });
  });

const membership = readsCore(REGISTRATION)
  .route({ summary: 'Whether the company’s MTO membership is active, as MTO says now' })
  .output(MembershipAnswer)
  .handler(async ({ context: { member } }) => {
    const code = await codeOf(member.orgId);

    const answer = await mtoCalls.membership(code).catch((error: unknown) => {
      throw refusal(error);
    });

    rememberMembership(member.orgId, answer.active);

    return answer;
  });

export const mtoProcedures = { get, connect, sync, remove, formSession, membership };
