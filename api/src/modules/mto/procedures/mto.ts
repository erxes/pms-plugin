import { forPeople } from '@erxes/core-contract';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { callsCore, reads } from '#/orpc.ts';
import { refuseSupport } from '#/modules/channels/services/member.ts';
import { MtoError } from '../services/client.ts';
import { ConnectionCode } from '../services/code.ts';
import { connectMto, removeMto } from '../services/connect.ts';
import { MtoLink, readLink, shownLink } from '../services/link.ts';
import { syncMto } from '../services/sync.ts';

const MANAGE = PERMISSIONS.settingsManage;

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

  return fail('MTO_REFUSED', error.message, { code: error.code, reason: error.message });
};

const notConnected = () => fail('MTO_NOT_CONNECTED', 'Connect to MTO first');

const shown = async (orgId: string) => {
  const link = await withOrg(orgId, shownLink);

  if (!link) throw notConnected();

  return link;
};

const get = reads(MANAGE)
  .route({ summary: 'The link to MTO, or null before a connection code is saved' })
  .output(MtoLink.nullable())
  .handler(({ context: { tx } }) => shownLink(tx));

const connect = callsCore(MANAGE)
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
  .route({ summary: 'Send MTO the tourists of the last 13 months now, changed or not' })
  .output(MtoLink)
  .handler(async ({ context: { member } }) => {
    if (!(await withOrg(member.orgId, readLink))) throw notConnected();

    await syncMto(member.orgId, { force: true });

    return shown(member.orgId);
  });

const remove = callsCore(MANAGE)
  .route({ summary: 'Disconnect from MTO and delete the connection code', spec: forPeople })
  .output(z.object({ ok: z.literal(true) }))
  .handler(async ({ context: { member } }) => {
    const link = await withOrg(member.orgId, readLink);

    if (!link) throw notConnected();

    await removeMto(member.orgId, member.userId, link.secretId);

    return { ok: true as const };
  });

export const mtoProcedures = { get, connect, sync, remove };
