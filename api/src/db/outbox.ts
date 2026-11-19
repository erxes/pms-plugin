import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import type { EventType, PayloadOf } from '#/activity.ts';
import { queueNotices } from '#/modules/notifications/queue.ts';
import type { Tx } from './client.ts';

export const ENTITY_TYPES = [
  'reservation',
  'hold',
  'stay',
  'room',
  'housekeeping_task',
  'maintenance_order',
  'service_order',
  'folio',
  'rate_plan',
  'property',
  'room_type',
  'guest',
  'settings',
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

export interface Entity {
  entityType: EntityType;
  entityId: string;
}

interface EventBase extends Entity {
  orgId: string;
  summary: string;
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
  rate_plan: 'rates',
  property: 'properties',
  room_type: 'room-types',
};

export const linkOf = ({ entityType, entityId }: Entity) => {
  const page = PAGES[entityType];

  return page ? `/pms/${page}/${entityId}` : '/pms';
};

export const timelineOf = (entityType: EntityType) => `${PLUGIN}.${entityType}`;

/** Who acts for a hotel's website: no member, so core records the plugin as the actor. */
export const WEBSITE_ACTOR = 'website';

/** Who acts when core's own word changes a record, with no member and no website behind it. */
export const CORE_ACTOR = 'core';

export const staffUserOf = (id: string | null | undefined) =>
  !id || id === WEBSITE_ACTOR || id === CORE_ACTOR ? null : id;

export const publishEvent = async <Type extends EventType>(tx: Tx, event: PmsEvent<Type>) => {
  const { rows } = await tx.execute<{ id: string | null }>(sql`
    select core_publish_event(
      p_org_id => ${event.orgId},
      p_source => ${PLUGIN},
      p_type => ${event.type},
      p_payload => ${JSON.stringify(event.payload)}::jsonb,
      p_subject_type => ${event.customerId ? 'customer' : null},
      p_subject_id => ${event.customerId ?? null},
      p_summary => ${event.summary},
      p_link => ${linkOf(event)},
      p_dedupe_key => ${event.dedupeKey ?? null},
      p_actor_user_id => ${staffUserOf(event.actorUserId)},
      p_entity_type => ${timelineOf(event.entityType)},
      p_entity_id => ${event.entityId}
    ) as id
  `);

  if (rows[0]?.id) await queueNotices(tx, event);
};

export interface Change {
  entityType: 'property' | 'room_type' | 'rate_plan';
  entityId: string;
  summary: string;
  changes?: Record<string, unknown>;
}

export const publishChange = (
  tx: Tx,
  member: { orgId: string; userId: string },
  change: Change,
) => {
  const { entityType, entityId, summary } = change;
  const base = { orgId: member.orgId, entityType, entityId, summary, actorUserId: member.userId };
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
