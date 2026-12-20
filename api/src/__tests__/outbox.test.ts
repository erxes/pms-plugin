import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { db, withOrg } from '#/db/client.ts';
import {
  CORE_ACTOR,
  ENTITY_TYPES,
  type EntityType,
  publishEvent,
  WEBSITE_ACTOR,
} from '#/db/outbox.ts';
import { summary } from '#/manifest/summaries.ts';
import { newOrg } from '#/test/helpers.ts';

const publish = (orgId: string, entityType: EntityType, actorUserId?: string | null) =>
  withOrg(orgId, (tx) =>
    publishEvent(tx, {
      orgId,
      propertyId: null,
      type: 'pms.property.changed',
      payload: { propertyId: 'p', changed: ['name'] },
      summary: summary('{{name}} was changed', { name: 'Seaside' }),
      entityType,
      entityId: `${entityType}-1`,
      actorUserId,
    }),
  );

const published = async (orgId: string) => {
  const { rows } = await db.execute<{
    link: string | null;
    entity_type: string | null;
    actor_user_id: string | null;
  }>(
    sql`select link, entity_type, actor_user_id from test_core_events where org_id = ${orgId} order by id`,
  );

  return rows;
};

const PAGES: Record<EntityType, string | null> = {
  reservation: 'reservations',
  hold: null,
  stay: null,
  room: 'rooms',
  housekeeping_task: 'housekeeping',
  maintenance_order: 'maintenance',
  service_order: 'service-orders',
  check: 'checks',
  folio: 'folios',
  rate_plan: 'rates',
  property: 'properties',
  room_type: 'room-types',
  guest: null,
  settings: null,
  channel: 'channels',
  cash_shift: 'shifts',
};

describe('events published to core', () => {
  it('links each event to its record’s page and its record’s Activity tab', async () => {
    const org = newOrg();

    for (const entityType of ENTITY_TYPES) await publish(org, entityType);

    const rows = await published(org);

    expect(rows.map(({ entity_type }) => entity_type)).toEqual(
      ENTITY_TYPES.map((entityType) => `pms.${entityType}`),
    );
    expect(rows.map(({ link }) => link)).toEqual(
      ENTITY_TYPES.map((entityType) => {
        const page = PAGES[entityType];

        return page ? `/pms/${page}/${entityType}-1` : '/pms';
      }),
    );
  });

  it('names a staff member as the actor, never the website or core', async () => {
    const org = newOrg();

    await publish(org, 'property', 'user-1');
    await publish(org, 'property', WEBSITE_ACTOR);
    await publish(org, 'property', CORE_ACTOR);
    await publish(org, 'property', null);
    await publish(org, 'property', '');

    expect((await published(org)).map(({ actor_user_id }) => actor_user_id)).toEqual([
      'user-1',
      null,
      null,
      null,
      null,
    ]);
  });
});
