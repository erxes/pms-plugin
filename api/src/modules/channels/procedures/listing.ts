import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { readsCore } from '#/orpc.ts';
import { listingOf } from '../services/listing.ts';
import { checkOf } from '../services/readiness.ts';
import { ListingCheck, ListingPack } from '../types/listing.ts';

const Input = z.object({ propertyId: Id });

const validate = readsCore(PERMISSIONS.channelView)
  .use(inProperty())
  .route({
    summary: 'What a property lacks to list on Trip.com, each issue naming the record to fix',
  })
  .input(Input)
  .output(ListingCheck)
  .handler(async ({ input, context: { member } }) =>
    checkOf(await listingOf(member.orgId, input.propertyId)),
  );

const pack = readsCore(PERMISSIONS.channelView)
  .use(inProperty())
  .route({
    summary:
      "A property's texts, rooms, rates, policies and photos to copy into an OTA's sign-up, with what is still missing",
  })
  .input(Input)
  .output(ListingPack)
  .handler(async ({ input, context: { member } }) => {
    const listing = await listingOf(member.orgId, input.propertyId);

    return {
      ...checkOf(listing),
      property: listing.property,
      roomTypes: listing.roomTypes,
      ratePlans: listing.ratePlans,
    };
  });

export const listingProcedures = { validate, pack };
