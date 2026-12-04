import type { PluginMember } from '@erxes/plugin-sdk';
import { type Permission, PERMISSIONS } from '#/core.ts';
import { CHANNEL_ACTOR } from '#/lib/actors.ts';
import { fail } from '#/lib/errors.ts';
import { planOf } from '#/modules/website/rules/plan.ts';

// An OTA booking is sold and paid on the OTA, so its channel takes it as it is: at the OTA's
// price, without a fee when the OTA cancels it.
const CHANNEL_CAN: Permission[] = [
  PERMISSIONS.view,
  PERMISSIONS.reservationView,
  PERMISSIONS.reservationManage,
  PERMISSIONS.reservationConfirm,
  PERMISSIONS.reservationCancel,
  PERMISSIONS.priceOverride,
  PERMISSIONS.guestManage,
];

/**
 * What the desk's code sees when a channel manager books for an OTA: it may book, change and
 * cancel at the OTA's word, nothing more. A plan that reads only refuses its changes, like the
 * desk's.
 */
export const channelMember = async (orgId: string): Promise<PluginMember> => {
  const plan = await planOf(orgId);

  return {
    userId: CHANNEL_ACTOR,
    orgId,
    role: 'member',
    permissions: CHANNEL_CAN,
    can: (action) => CHANNEL_CAN.some((allowed) => allowed === action),
    tier: 'pro',
    ...plan,
    canChange: () => plan.access !== 'read_only',
  };
};

/**
 * erxes support signs in as an owner for a few hours, so it may not leave behind what outlasts
 * the visit: a channel manager's key, the webhook a connection registers, or MTO's code.
 */
export const refuseSupport = (
  member: PluginMember,
  what: string,
  permission: Permission = PERMISSIONS.channelManage,
) => {
  if (member.support) {
    throw fail('NOT_ALLOWED', `erxes support can't ${what}: ask the hotel's owner`, {
      permission,
    });
  }
};
