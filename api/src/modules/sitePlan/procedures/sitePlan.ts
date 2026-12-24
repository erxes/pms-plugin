import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';
import { HOUSE_KINDS, Landmark, roomPlaces, SITE_UNITS, sitePlans } from '#/db/schema/sitePlan.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { reads, writes } from '#/orpc.ts';

const Units = z.int().min(1).max(SITE_UNITS);
const Position = z.int().min(0).max(SITE_UNITS);

/** Where a room stands on the plan. */
const Place = z.object({
  roomId: Id,
  kind: z.enum(HOUSE_KINDS),
  x: Position,
  y: Position,
  width: Units,
  height: Units,
  rotation: z.int().min(0).max(359),
});

const SitePlan = createSelectSchema(sitePlans, { landmarks: z.array(Landmark) })
  .pick({ width: true, depth: true, landmarks: true, version: true })
  .extend({ places: z.array(Place) });

/** The land before anyone draws it: version 0, which the first save names. */
const BLANK = { width: 60, depth: 36, landmarks: [], version: 0 };

const planOf = async (tx: Tx, propertyId: string) => {
  const [plan] = await tx
    .select({
      width: sitePlans.width,
      depth: sitePlans.depth,
      landmarks: sitePlans.landmarks,
      version: sitePlans.version,
    })
    .from(sitePlans)
    .where(eq(sitePlans.propertyId, propertyId));

  const places = await tx
    .select({
      roomId: roomPlaces.roomId,
      kind: roomPlaces.kind,
      x: roomPlaces.x,
      y: roomPlaces.y,
      width: roomPlaces.width,
      height: roomPlaces.height,
      rotation: roomPlaces.rotation,
    })
    .from(roomPlaces)
    .innerJoin(rooms, eq(rooms.id, roomPlaces.roomId))
    .where(and(eq(rooms.propertyId, propertyId), isNull(rooms.archivedAt)))
    .orderBy(asc(roomPlaces.y), asc(roomPlaces.x), asc(roomPlaces.roomId));

  return { ...(plan ?? BLANK), places };
};

const get = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({ summary: "Get a property's site plan: its land, landmarks and where each room stands" })
  .input(z.object({ propertyId: Id }))
  .output(SitePlan)
  .handler(({ input, context: { tx } }) => planOf(tx, input.propertyId));

type Box = { x: number; y: number; width: number; height: number };

/** Refuses what is off the plan, by its unturned box, and a room or landmark drawn twice. */
const checkPlan = (
  plan: { width: number; depth: number; landmarks: Landmark[]; places: z.infer<typeof Place>[] },
  ctx: z.RefinementCtx,
) => {
  const refuse = (path: 'landmarks' | 'places', message: string) =>
    ctx.addIssue({ code: 'custom', message, path: [path] });

  const off = (box: Box) => box.x + box.width > plan.width || box.y + box.height > plan.depth;

  if (plan.landmarks.some(off)) refuse('landmarks', 'A landmark is off the site plan');

  if (plan.places.some(off)) refuse('places', 'A room is off the site plan');

  if (new Set(plan.landmarks.map(({ id }) => id)).size < plan.landmarks.length) {
    refuse('landmarks', 'Two landmarks share an id');
  }

  if (new Set(plan.places.map(({ roomId }) => roomId)).size < plan.places.length) {
    refuse('places', 'A room is on the site plan twice');
  }
};

/**
 * Saves the whole plan in one go; a room left out goes back to the rooms without a place.
 * `version` is the plan's as the editor loaded it: after someone else's save it answers
 * PLAN_CHANGED. An archived room can't stand on it.
 */
const save = writes(PERMISSIONS.roomManage)
  .use(inProperty())
  .route({ summary: "Save a property's whole site plan, refusing an older plan" })
  .input(
    z
      .object({
        propertyId: Id,
        version: z.int().min(0),
        width: Units,
        depth: Units,
        landmarks: z.array(Landmark).max(500),
        places: z.array(Place).max(2000),
      })
      .superRefine(checkPlan),
  )
  .output(SitePlan)
  .handler(async ({ input, context: { tx, member } }) => {
    const { propertyId, version, places, ...land } = input;

    // The first save adds the plan; of two first saves the later finds it there.
    const [saved] =
      version === 0
        ? await tx
            .insert(sitePlans)
            .values({ ...land, propertyId, orgId: member.orgId, version: 1 })
            .onConflictDoNothing()
            .returning({ id: sitePlans.id })
        : await tx
            .update(sitePlans)
            .set({ ...land, version: sql`${sitePlans.version} + 1` })
            .where(and(eq(sitePlans.propertyId, propertyId), eq(sitePlans.version, version)))
            .returning({ id: sitePlans.id });

    if (!saved) {
      throw fail('PLAN_CHANGED', 'Someone else changed this site plan. Reload it and try again');
    }

    const standing = await tx
      .select({ id: rooms.id })
      .from(rooms)
      .where(and(eq(rooms.propertyId, propertyId), isNull(rooms.archivedAt)));

    const ids = new Set(standing.map(({ id }) => id));

    if (places.some(({ roomId }) => !ids.has(roomId))) found(undefined, 'room');

    await tx
      .delete(roomPlaces)
      .where(
        inArray(
          roomPlaces.roomId,
          tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.propertyId, propertyId)),
        ),
      );

    if (places.length > 0) {
      await tx.insert(roomPlaces).values(places.map((p) => ({ ...p, orgId: member.orgId })));
    }

    return planOf(tx, propertyId);
  });

export const sitePlanProcedures = { get, save };
