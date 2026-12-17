import { passCoreError } from '@erxes/plugin-sdk';
import { withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { MtoError } from './client.ts';
import { readLink, savedCode } from './link.ts';

export const notConnected = () => fail('MTO_NOT_CONNECTED', 'Connect to MTO first');

const INVALID = new Set([
  'INVALID_QUERY',
  'INVALID_REGISTRATION',
  'INVALID_RENEWAL',
  'INVALID_JOB_OFFER',
]);

export const refusal = (error: unknown) => {
  if (!(error instanceof MtoError)) return error;

  switch (error.code) {
    case 'UNTRUSTED_NETWORK':
      return fail('UNTRUSTED_NETWORK', 'This PMS does not send to that MTO address');
    case 'UNREACHABLE':
      return fail('MTO_DOWN', error.message);
    case 'INVALID_CODE':
      return fail('MTO_CODE_REFUSED', 'MTO does not know this code, or made a newer one');
    case 'WRONG_ORGANIZATION':
      return fail('MTO_WRONG_ORGANIZATION', 'This code is connected to another organisation');
    case 'NOT_CONNECTED':
      return notConnected();
    case 'NO_REGISTRATION':
      return fail('MTO_NO_REGISTRATION', 'The company has no MTO registration yet: start it here');
    case 'NOT_A_MEMBER':
      return fail('MTO_NOT_A_MEMBER', 'This page opens once the MTO membership is active');
    case 'CONFLICT':
      return fail('MTO_CONFLICT', error.message);
    case 'NOT_FOUND':
      return fail('MTO_NOT_FOUND', error.message);
    default:
      return INVALID.has(error.code)
        ? fail('MTO_INVALID', error.message, { reason: error.message })
        : fail('MTO_REFUSED', error.message, { code: error.code, reason: error.message });
  }
};

const codeOf = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  if (!link) throw notConnected();

  return savedCode(orgId, link.secretId).catch(passCoreError('the vault'));
};

export const askMto = async <T>(orgId: string, call: (code: string) => Promise<T>) => {
  const code = await codeOf(orgId);

  return call(code).catch((error: unknown) => {
    throw refusal(error);
  });
};
