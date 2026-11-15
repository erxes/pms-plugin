import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import type { EventType } from '#/core.ts';
import type { Tx } from './client.ts';
import { history } from './schema/property.ts';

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
  alsoAbout?: Entity[];
}

const LINKS: Partial<Record<EntityType, string>> = {
  reservation: 'reservations',
  folio: 'folios',
};

const linkOf = ({ entityType, entityId }: Entity) => {
  const page = LINKS[entityType];

  return page ? `/pms/${page}/${entityId}` : '/pms';
};

export interface HistoryNote extends Entity {
  orgId: string;
  type: string;
  summary: string;
  details?: Record<string, unknown>;
  createdBy?: string | null;
}

export const recordHistory = async (tx: Tx, notes: HistoryNote[]) => {
  if (notes.length) await tx.insert(history).values(notes);
};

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
      p_actor_user_id => ${event.actorUserId ?? null},
      p_entity_type => ${event.entityType},
      p_entity_id => ${event.entityId}
    )
  `);

  await recordHistory(
    tx,
    [event, ...(event.alsoAbout ?? [])].map(({ entityType, entityId }) => ({
      orgId: event.orgId,
      entityType,
      entityId,
      type: event.type,
      summary: event.summary,
      details: event.payload,
      createdBy: event.actorUserId,
    })),
  );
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
      p_actor_user_id => ${entry.userId},
      p_target_type => ${entry.targetType},
      p_target_id => ${entry.targetId},
      p_target_label => ${entry.targetLabel ?? null},
      p_changes => ${entry.changes ? JSON.stringify(entry.changes) : null}::jsonb
    )
  `);
};
