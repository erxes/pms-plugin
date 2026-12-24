import type { RecordAccessCheck } from '@erxes/core-contract';
import { eq } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import { TIMELINES, type TimelineType } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { type OwnedKind, propertyOfRecord } from '../records.ts';
import {
  colleagueHolds,
  colleagueMayWorkIn,
  colleagueOf,
  colleagueWorksEverywhere,
} from './access.ts';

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

/** The timeline core asks about, as `[type, label, permission]`; undefined for one PMS lacks. */
const timelineOf = (type: string) => TIMELINES.find(([name]) => type === `${PLUGIN}.${name}`);

const propertyOfTimeline = async (tx: Tx, type: TimelineType, id: string) => {
  if (type !== 'property') return propertyOfRecord(tx, RECORDS[type], id);

  const [property] = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(eq(properties.id, id));

  return property?.id;
};

/**
 * Whether a member may read a record's timeline: their PMS role lets them view such
 * a record, and they may work in its property. A record that is gone belongs to no property, so only members of every property may read
 * what is left of its history (and core then answers the record's page as not found).
 */
export const recordAccess = async ({ orgId, userId, type, id }: RecordAccessCheck) => {
  const timeline = timelineOf(type);

  if (!timeline) return false;

  const [name, , permission] = timeline;
  const colleague = await colleagueOf(orgId, userId);

  if (!(await colleagueHolds(orgId, colleague, permission))) return false;

  return withOrg(orgId, async (tx) => {
    const propertyId = await propertyOfTimeline(tx, name, id);

    if (propertyId === undefined) return colleagueWorksEverywhere(colleague);

    return colleagueMayWorkIn(tx, colleague, propertyId);
  });
};
