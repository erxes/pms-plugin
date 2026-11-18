import { writeFile } from 'node:fs/promises';
import { coreClient, OWNER_STATE, pluginClient, test as setup, WEBSITE_KEY } from './fixtures.ts';
import { HOTEL, NIGHT, OWNER, RATE_PLAN, ROOM_TYPE, ROOMS } from './owner.ts';

// First-run setup on the fresh database, through the endpoint core's setup screen calls.
setup('the owner creates the organisation and the hotel', async ({ page, baseURL, pluginURL }) => {
  const api = coreClient(page.request, baseURL);

  const { required } = await api.auth.setupStatus();

  // A rerun on the same database signs in as the owner it made before.
  if (required) await api.auth.setup(OWNER);
  else await api.auth.signIn({ email: OWNER.email, password: OWNER.password });

  await api.auth.onboarded({ language: 'mn' });

  // The desk works in Mongolian, so every spec also finds the Mongolian text. Web reads
  // the language this browser picked from local storage.
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('erxes:ui:language', JSON.stringify('mn')));
  await page.context().storageState({ path: OWNER_STATE });

  // The hotel every spec works in, once.
  const pms = await pluginClient(page.request, baseURL, pluginURL);

  // The hotel's website books through the public API with the one key every spec shares.
  await pms.website.update({
    enabled: true,
    access: ['catalog', 'availability', 'booking'],
    propertyIds: [],
  });
  await writeFile(WEBSITE_KEY, (await pms.website.replaceKey()).key);

  if ((await pms.property.list({})).items.some((property) => property.code === HOTEL.code)) return;

  const property = await pms.property.create(HOTEL);
  const roomType = await pms.roomType.create({ propertyId: property.id, ...ROOM_TYPE });

  for (const number of ROOMS) {
    await pms.room.create({ propertyId: property.id, roomTypeId: roomType.id, number });
  }

  const plan = await pms.ratePlan.create({ propertyId: property.id, ...RATE_PLAN });

  await pms.rate.create({ ratePlanId: plan.id, roomTypeId: roomType.id, amount: NIGHT });
  await pms.ratePlan.setStatus({ id: plan.id, status: 'active' });
});
