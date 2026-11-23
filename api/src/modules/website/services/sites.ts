import { and, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import type { Site } from '../middleware/site.ts';

/** The property website on this core portal, in an organisation, while its API is on. */
export const siteOfPortal = async (
  orgId: string,
  portalId: string,
): Promise<Omit<Site, 'customer'> | null> => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({ propertyId: websiteAccess.propertyId, access: websiteAccess.access })
      .from(websiteAccess)
      .where(and(eq(websiteAccess.portalId, portalId), eq(websiteAccess.enabled, true))),
  );

  return row?.propertyId
    ? { orgId, access: row.access, propertyId: row.propertyId, portalId }
    : null;
};
