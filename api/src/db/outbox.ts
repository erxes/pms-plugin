import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import type { EventType } from '#/core.ts';
import type { Tx } from './client.ts';

export const ENTITY_TYPES = [
  'reservation',
  'hold',
  'stay',
  'room',
  'housekeeping_task',
  'maintenance_order',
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

export interface PmsEvent extends Entity {
  orgId: string;
  type: EventType;
  payload: Record<string, unknown>;
  summary: string;
  customerId?: string | null;
  actorUserId?: string | null;
  dedupeKey?: string;
}

const PAGES: Partial<Record<EntityType, string>> = {
  reservation: 'reservations',
  folio: 'folios',
  room: 'rooms',
  housekeeping_task: 'housekeeping',
  maintenance_order: 'maintenance',
  rate_plan: 'rates',
  property: 'properties',
  room_type: 'room-types',
};

const linkOf = ({ entityType, entityId }: Entity) => {
  const page = PAGES[entityType];

  return page ? `/pms/${page}/${entityId}` : '/pms';
};

export const timelineOf = (entityType: EntityType) => `${PLUGIN}.${entityType}`;

/** Who acts for a hotel's website: no member, so core records the plugin as the actor. */
export const WEBSITE_ACTOR = 'website';

const userOf = (id: string | null | undefined) => (!id || id === WEBSITE_ACTOR ? null : id);

export const publishEvent = async (tx: Tx, event: PmsEvent) => {
  await tx.execute(sql`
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
      p_actor_user_id => ${userOf(event.actorUserId)},
      p_entity_type => ${timelineOf(event.entityType)},
      p_entity_id => ${event.entityId}
    )
  `);
};

const CHANGED = {
  property: 'pms.property.changed',
  room_type: 'pms.room_type.changed',
  rate_plan: 'pms.rate_plan.changed',
} as const;

export interface Change {
  entityType: keyof typeof CHANGED;
  entityId: string;
  summary: string;
  changes?: Record<string, unknown>;
}

export const publishChange = (tx: Tx, member: { orgId: string; userId: string }, change: Change) =>
  publishEvent(tx, {
    orgId: member.orgId,
    type: CHANGED[change.entityType],
    entityType: change.entityType,
    entityId: change.entityId,
    payload: { id: change.entityId, ...change.changes },
    summary: change.summary,
    actorUserId: member.userId,
  });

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
      p_actor_user_id => ${userOf(entry.userId)},
      p_target_type => ${entry.targetType},
      p_target_id => ${entry.targetId},
      p_target_label => ${entry.targetLabel ?? null},
      p_changes => ${entry.changes ? JSON.stringify(entry.changes) : null}::jsonb
    )
  `);
};
