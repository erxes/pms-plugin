import { and, arrayContains, eq, isNotNull } from 'drizzle-orm';
import express, { type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { properties, roomTypes } from '#/db/schema/property.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { Id } from '#/lib/validation.ts';
import { logger } from '#/runtime/logger.ts';
import { TOO_MANY } from './http.ts';

const Params = z.object({ orgId: Id, roomTypeId: Id, fileId: Id });

type Photo = z.infer<typeof Params>;

/** Core's storage links last minutes; a browser and this cache reuse one for a minute. */
const REUSE_MS = 60_000;
const links = new Map<string, { url: string; until: number }>();

/**
 * The product of an active room type whose active property's website shows its catalog on a
 * portal: the room types `GET /portal/v1/properties/{id}` lists.
 */
const productShown = ({ orgId, roomTypeId }: Photo) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ productId: roomTypes.productId })
      .from(roomTypes)
      .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
      .innerJoin(websiteAccess, eq(websiteAccess.propertyId, roomTypes.propertyId))
      .where(
        and(
          eq(roomTypes.id, roomTypeId),
          eq(roomTypes.status, 'active'),
          eq(properties.status, 'active'),
          eq(websiteAccess.enabled, true),
          isNotNull(websiteAccess.portalId),
          arrayContains(websiteAccess.access, ['catalog']),
        ),
      );

    return row?.productId ?? null;
  });

const linkOf = async (photo: Photo) => {
  const key = `${photo.orgId}/${photo.roomTypeId}/${photo.fileId}`;
  const cached = links.get(key);

  if (cached && cached.until > Date.now()) return cached.url;

  links.delete(key);

  const productId = await productShown(photo);

  if (!productId) return null;

  const erxes = core.forOrg(photo.orgId);
  const product = await erxes.products.get({ id: productId });

  if (product.archivedAt || !product.imageIds.includes(photo.fileId)) return null;

  const file = await erxes.files.get({ id: photo.fileId });

  if (!file.downloadUrl) return null;

  links.set(key, { url: file.downloadUrl, until: Date.now() + REUSE_MS });

  return file.downloadUrl;
};

/**
 * `GET /public/images/{orgId}/{roomTypeId}/{fileId}`: redirects to a room type photo's
 * short-lived storage link, with no key, only while the room type is on its website.
 */
export const imagesRouter = (): Router => {
  const router = express.Router();

  router.use(
    rateLimit({
      windowMs: 60_000,
      limit: 1200,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: TOO_MANY,
    }),
  );
  router.get('/:orgId/:roomTypeId/:fileId', async (req, res) => {
    const photo = Params.safeParse(req.params);

    if (!photo.success) {
      res.sendStatus(404);

      return;
    }

    try {
      const url = await linkOf(photo.data);

      if (!url) {
        res.sendStatus(404);

        return;
      }

      res.set('cache-control', `public, max-age=${REUSE_MS / 1000}`).redirect(302, url);
    } catch (error) {
      logger.warn({ err: error, ...photo.data }, 'room type photo not served');
      res.sendStatus(404);
    }
  });

  return router;
};
