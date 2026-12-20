import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import { CHANNEL_ACTOR, CORE_ACTOR, WEBSITE_ACTOR } from '#/lib/actors.ts';
import { filled } from '#/lib/sentences.ts';
import type { EventType, PayloadOf } from '#/manifest/activity.ts';
import type { Summary } from '#/manifest/summaries.ts';
import { propertyOfRecord } from '#/modules/access/records.ts';
import { ariChanged } from '#/modules/channels/services/hook.ts';
import { queueNotices } from '#/modules/notifications/services/queue.ts';
import type { Tx } from './client.ts';

export const ENTITY_TYPES = [
  'reservation',
  'hold',
  'stay',
  'room',
  'housekeeping_task',
  'maintenance_order',
  'service_order',
  'check',
  'folio',
  'rate_plan',
  'property',
  'room_type',
  'guest',
  'settings',
  'channel',
  'cash_shift',
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

export interface Entity {
  entityType: EntityType;
  entityId: string;
}

interface EventBase extends Entity {
  orgId: string;
  /** The property the event happened in; null for one of the organisation as a whole. */
  propertyId: string | null;
  summary: Summary;
  customerId?: string | null;
  actorUserId?: string | null;
  dedupeKey?: string;
}

export type PmsEvent<Type extends EventType> = EventBase & {
  type: Type;
  payload: PayloadOf<Type>;
};

const PAGES: Partial<Record<EntityType, string>> = {
  reservation: 'reservations',
  folio: 'folios',
  room: 'rooms',
  housekeeping_task: 'housekeeping',
  maintenance_order: 'maintenance',
  service_order: 'service-orders',
  check: 'checks',
  rate_plan: 'rates',
  property: 'properties',
  room_type: 'room-types',
  channel: 'channels',
  cash_shift: 'shifts',
};

/** Opens a link in its property, so a member who works in several lands in the right one. */
export const inProperty = (link: string, propertyId: string | null) =>
  propertyId ? `${link}${link.includes('?') ? '&' : '?'}property=${propertyId}` : link;

export const linkOf = ({
  entityType,
  entityId,
  propertyId,
}: Entity & { propertyId: string | null }) => {
  const page = PAGES[entityType];

  return inProperty(page ? `/pms/${page}/${entityId}` : '/pms', propertyId);
};

export const timelineOf = (entityType: EntityType) => `${PLUGIN}.${entityType}`;

export { CHANNEL_ACTOR, CORE_ACTOR, WEBSITE_ACTOR };

const ACTORS = new Set([WEBSITE_ACTOR, CORE_ACTOR, CHANNEL_ACTOR]);

export const staffUserOf = (id: string | null | undefined) => (!id || ACTORS.has(id) ? null : id);

export const publishEvent = async <Type extends EventType>(tx: Tx, event: PmsEvent<Type>) => {
  const { rows } = await tx.execute<{ id: string | null }>(sql`
    select core_publish_event(
      p_org_id => ${event.orgId},
      p_source => ${PLUGIN},
      p_type => ${event.type},
      p_payload => ${JSON.stringify(event.payload)}::jsonb,
      p_subject_type => ${event.customerId ? 'customer' : null},
      p_subject_id => ${event.customerId ?? null},
      p_summary => ${filled(event.summary.text, event.summary.values)},
      p_link => ${linkOf(event)},
      p_dedupe_key => ${event.dedupeKey ?? null},
      p_actor_user_id => ${staffUserOf(event.actorUserId)},
      p_entity_type => ${timelineOf(event.entityType)},
      p_entity_id => ${event.entityId}
    ) as id
  `);

  await ariChanged(tx, event);

  if (rows[0]?.id) await queueNotices(tx, event);
};

export interface Change {
  entityType: 'property' | 'room_type' | 'rate_plan';
  entityId: string;
  summary: Summary;
  changes?: Record<string, unknown>;
}

const propertyOfChange = async (tx: Tx, { entityType, entityId }: Change) =>
  entityType === 'property'
    ? entityId
    : ((await propertyOfRecord(
        tx,
        entityType === 'room_type' ? 'roomType' : 'ratePlan',
        entityId,
      )) ?? null);

export const publishChange = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  change: Change,
) => {
  const { entityType, entityId, summary } = change;
  const propertyId = await propertyOfChange(tx, change);

  const base = {
    orgId: member.orgId,
    propertyId,
    entityType,
    entityId,
    summary,
    actorUserId: member.userId,
  };

  const changed = Object.keys(change.changes ?? {});

  switch (entityType) {
    case 'property':
      return publishEvent(tx, {
        ...base,
        type: 'pms.property.changed',
        payload: { propertyId: entityId, changed },
      });
    case 'room_type':
      return publishEvent(tx, {
        ...base,
        type: 'pms.room_type.changed',
        payload: { roomTypeId: entityId, changed },
      });
    case 'rate_plan':
      return publishEvent(tx, {
        ...base,
        type: 'pms.rate_plan.changed',
        payload: { ratePlanId: entityId, changed },
      });
  }
};

export interface AuditEntry {
  orgId: string;
  userId: string | null;
  action: `pms.${string}`;
  targetType: EntityType;
  targetId: string;
  targetLabel?: string;
  changes?: Record<string, unknown>;
}

export const recordAudit = async (tx: Tx, entry: AuditEntry) => {
  await tx.execute(sql`
    select core_record_audit(
      p_org_id => ${entry.orgId},
      p_source => ${PLUGIN},
      p_action => ${entry.action},
      p_actor_user_id => ${staffUserOf(entry.userId)},
      p_target_type => ${entry.targetType},
      p_target_id => ${entry.targetId},
      p_target_label => ${entry.targetLabel ?? null},
      p_changes => ${entry.changes ? JSON.stringify(entry.changes) : null}::jsonb
    )
  `);
};
