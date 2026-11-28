/**
 * Sends out/<workspace>/pms-plan.json to the 4.0 PMS. Without --apply it only prints what it
 * would send. It keeps old → new ids in out/<workspace>/pms-state.json, so a run that stopped
 * picks up where it left off; reservations are idempotent by externalReference as well.
 *
 *   ERXES_URL=... ERXES_EMAIL=... ERXES_PASSWORD=... node pms/load.ts ekhterelj [--apply]
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { Plan } from './plan.ts';
import { pluginApi } from '../lib/api.ts';
import { has, readJson, ROOT, workspaceOf, writeJson } from '../lib/files.ts';

const IdMap = z.record(z.string(), z.string());
const State = z.object({ ids: IdMap, failed: IdMap });

const workspace = workspaceOf(process.argv[2]);
const apply = has('--apply');
const folder = join(ROOT, 'out', workspace.name);
const plan = readJson(join(folder, 'pms-plan.json'), Plan);

if (plan.workspace !== workspace.name) {
  throw new Error(`This plan does not belong to the selected PMS workspace (${workspace.name}).`);
}

const statePath = join(folder, 'pms-state.json');

const state: z.infer<typeof State> = existsSync(statePath)
  ? readJson(statePath, State)
  : { ids: {}, failed: {} };

const save = () => writeJson(statePath, state);

const call = apply
  ? await pluginApi()
  : async (procedure: string, input: unknown) => {
      console.log(procedure, JSON.stringify(input).slice(0, 160));

      return { id: `dry:${procedure}` };
    };

/** Creates a record once: a rerun finds its id in the state file. */
const once = async (key: string, procedure: string, input: unknown) => {
  const existing = state.ids[key];

  if (existing) return existing;

  const { id } = await call(procedure, input);

  if (apply) {
    state.ids[key] = id;
    save();
  }

  return id;
};

const propertyId = await once(
  `property:${plan.property.ref}`,
  'property.create',
  plan.property.input,
);

for (const type of plan.roomTypes) {
  await once(`roomType:${type.ref}`, 'roomType.create', { propertyId, ...type.input });
}

const idOf = (key: string) => state.ids[key] ?? `dry:${key}`;

for (const room of plan.rooms) {
  await once(`room:${room.ref}`, 'room.create', {
    propertyId,
    roomTypeId: idOf(`roomType:${room.roomTypeRef}`),
    ...room.input,
  });
}

const ratePlanId = await once(`ratePlan:${plan.ratePlan.ref}`, 'ratePlan.create', {
  propertyId,
  ...plan.ratePlan.input,
});

for (const rate of plan.rates) {
  if (rate.amount > 0) {
    await once(`rate:${rate.roomTypeRef}`, 'rate.create', {
      ratePlanId,
      roomTypeId: idOf(`roomType:${rate.roomTypeRef}`),
      amount: rate.amount,
    });
  }
}

if (!state.ids['ratePlan:active']) {
  await call('ratePlan.setStatus', { id: ratePlanId, status: 'active' });

  if (apply) {
    state.ids['ratePlan:active'] = ratePlanId;
    save();
  }
}

// Oldest first, so the numbers the PMS gives follow the old order.
const reservations = plan.reservations.toSorted((a, b) =>
  a.input.createdAt.localeCompare(b.input.createdAt),
);

// A row the plan no longer has (now skipped, say) is no longer a failure to retry.
const planned = new Set(reservations.map((row) => row.ref));

for (const ref of Object.keys(state.failed)) {
  if (!planned.has(ref)) delete state.failed[ref];
}

let done = 0;

for (const row of reservations) {
  const key = `reservation:${row.ref}`;

  if (state.ids[key]) continue;

  try {
    await once(key, 'reservation.import', {
      ...row.input,
      propertyId,
      ratePlanId,
      roomTypeId: idOf(`roomType:${row.roomTypeRef}`),
      roomId: row.roomRef ? idOf(`room:${row.roomRef}`) : null,
    });
    delete state.failed[row.ref];
    done++;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    state.failed[row.ref] = message;
    console.error(row.ref, message);
  }

  if (apply) save();
}

console.table({
  reservations: plan.reservations.length,
  imported: done,
  failed: Object.keys(state.failed).length,
  dryRun: !apply,
});

if (plan.unmatchedPaidSalesInvoices) {
  console.log(
    `Paid sales invoices without a single importable PMS deal: ${plan.unmatchedPaidSalesInvoices}`,
  );
}
