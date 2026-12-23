import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { FolioItem } from '#/modules/folios/models/model.ts';
import { NightPosting, nightPostings } from '../queries/nights.ts';
import { postNight, postNights } from '../services/nights.ts';

const nights = reads(PERMISSIONS.dayClose)
  .use(inProperty())
  .route({
    summary:
      'The rooms guests stayed in on a property’s YYYY-MM-DD, by room: the guest, what the rate charges for the night and the room charge posted for it in minor units (null: none), and whether it is posted, differs, missing or an overstay (a night past check-out, with no rate)',
  })
  .input(z.object({ propertyId: Id, day: Day }))
  .output(z.array(NightPosting))
  .handler(({ input, context: { tx } }) => nightPostings(tx, input));

const postNightCharge = writes(PERMISSIONS.folioCharge)
  .use(ofRecord('reservation', 'reservationId'))
  .route({
    summary:
      'Post a guest’s room charge for one night of the stay that has none, at the night’s rate, as check-in does; a night already charged posts nothing. Returns the lines posted',
  })
  .input(Within.extend({ reservationId: Id, day: Day }))
  .output(z.array(FolioItem))
  .handler(({ input, context: { tx, member } }) => postNight(tx, member, input));

const postNightCharges = writes(PERMISSIONS.folioCharge)
  .use(inProperty())
  .route({
    summary:
      'Post the room charge of every night guests stayed on a property’s YYYY-MM-DD with none, at each night’s rate, as postNight does. Refuses a closed day. Returns how many nights it posted (0: none was missing) and the stays it skipped because their price does not cover the night',
  })
  .input(z.object({ propertyId: Id, day: Day }))
  .output(
    z.object({
      posted: z.int(),
      skipped: z.array(z.object({ reservationId: Id, number: z.string() })),
    }),
  )
  .handler(({ input, context: { tx, member } }) => postNights(tx, member, input));

export const nightProcedures = { nights, postNight: postNightCharge, postNights: postNightCharges };
