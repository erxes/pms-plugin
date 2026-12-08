import type { RecordAccessCheck } from '@erxes/core-contract';
import { eq } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import type { TimelineType } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { type OwnedKind, propertyOfRecord } from '../records.ts';
import { colleagueMayWorkIn, colleagueOf, colleagueWorksEverywhere } from './access.ts';

/** The record each timeline belongs to; a property's own timeline is the property. */
const RECORDS: Record<Exclude<TimelineType, 'property'>, OwnedKind> = {
  reservation: 'reservation',
  folio: 'folio',
  room: 'room',
  housekeeping_task: 'housekeepingTask',
  maintenance_order: 'maintenanceOrder',
  service_order: 'serviceOrder',
  rate_plan: 'ratePlan',
  room_type: 'roomType',
  channel: 'connection',
  cash_shift: 'shift',
};

const isTimeline = (type: string): type is TimelineType =>
  type === 'property' || Object.hasOwn(RECORDS, type);

const propertyOfTimeline = async (tx: Tx, type: TimelineType, id: string) => {
  if (type !== 'property') return propertyOfRecord(tx, RECORDS[type], id);

  const [property] = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, id));

  return property?.id;
};

/**
 * Whether a member may read a record's timeline: they may work in the record's property.
 * A record that is gone belongs to no property, so only members of every property may read
 * what is left of its history (and core then answers the record's page as not found).
 */
export const recordAccess = async ({ orgId, userId, type, id }: RecordAccessCheck) => {
  const timeline = type.startsWith(`${PLUGIN}.`) ? type.slice(PLUGIN.length + 1) : '';

  if (!isTimeline(timeline)) return false;

  const colleague = await colleagueOf(orgId, userId);

  return withOrg(orgId, async (tx) => {
    const propertyId = await propertyOfTimeline(tx, timeline, id);

    if (propertyId === undefined) return colleagueWorksEverywhere(colleague);

    return colleagueMayWorkIn(tx, colleague, propertyId);
  });
};
