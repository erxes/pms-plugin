import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { Settings, settingsOf } from '#/modules/settings/procedures/settings.ts';

/** The rules a property may set for itself; a null column follows the workspace's settings. */
const PolicyValues = Settings.pick({
  holdMinutes: true,
  checkInTime: true,
  checkOutTime: true,
  taxPercent: true,
  taxIncluded: true,
  requireInspection: true,
  dayClosesAt: true,
  autoNoShow: true,
  requiredGuestDetails: true,
  reservationPrefix: true,
  folioPrefix: true,
  maintenancePrefix: true,
  checkPrefix: true,
});

const PolicyField = PolicyValues.keyof();

type Values = z.infer<typeof PolicyValues>;

/** Each rule's value in effect, and whether the property set it or follows the workspace. */
export const Policy = z.object({
  values: PolicyValues,
  sources: z.record(PolicyField, z.enum(['property', 'workspace'])),
});

export const policyOf = (
  defaults: Values,
  property: { [Field in keyof Values]: Values[Field] | null },
) =>
  Policy.parse({
    values: Object.fromEntries(
      PolicyField.options.map((field) => [field, property[field] ?? defaults[field]]),
    ),
    sources: Object.fromEntries(
      PolicyField.options.map((field) => [
        field,
        property[field] === null ? 'workspace' : 'property',
      ]),
    ),
  });

type Own = Parameters<typeof policyOf>[1];

/** Shows a property with its policy: its own columns and what they make with the settings. */
export const withPolicy = async (tx: Tx, orgId: string) => {
  const defaults = await settingsOf(tx, orgId);

  return <Row extends Own>(row: Row) => ({ ...row, policy: policyOf(defaults, row) });
};
