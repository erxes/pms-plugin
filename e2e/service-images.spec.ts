import type { Request, Response } from '@playwright/test';
import { z } from 'zod';
import { coreClient, expect, test } from './fixtures.ts';

const Images = z.object({ json: z.object({ imageIds: z.array(z.string()) }) });

const imageCount = (request: Request) =>
  Images.safeParse(request.postDataJSON()).data?.json.imageIds.length;

const image = (name: string, png: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from(png, 'base64'),
});

test('all uploaded pictures stay attached when an earlier save is slow', async ({
  page,
  pms,
  hotel,
  baseURL,
}) => {
  const service = await pms.service.create({
    propertyId: hotel.property.id,
    name: 'Саун',
    price: 100,
  });

  const core = coreClient(page.request, baseURL);
  const release = Promise.withResolvers<void>();
  let firstSave: Promise<Response> | undefined;

  await page.goto(`/pms/services/${service.id}`);
  await expect(page.getByRole('button', { name: 'Зураг нэмэх' })).toBeVisible();
  await page.route('**/rpc/service/update', async (route) => {
    const request = route.request();
    const response = page.waitForResponse((answer) => answer.request() === request);
    const first = imageCount(request) === 1;

    // Let a newer save overtake the older one if the app sends them concurrently.
    if (first) {
      firstSave = response;
      await release.promise;
    }

    await route.continue();
    await response;

    if (!first) release.resolve();
  });

  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/rpc/service/update') && imageCount(response.request()) === 2,
  );

  await page
    .locator('input[type=file]')
    .setInputFiles([
      image(
        'sauna.png',
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lLcAAAAASUVORK5CYII=',
      ),
      image(
        'pool.png',
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      ),
    ]);

  const timer = setTimeout(release.resolve, 1_500);

  try {
    expect((await saved).status()).toBe(200);

    if (firstSave) expect((await firstSave).status()).toBe(200);
  } finally {
    clearTimeout(timer);
    release.resolve();
  }

  const product = await core.products.get({ id: service.productId });
  expect(product.imageIds).toHaveLength(2);
});
