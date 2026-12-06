import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import { type Client, daysFromNow, guest, type Hotel, stayOf } from '#/test/helpers.ts';

const MINUTE = 60_000;

const holdIn = (client: Client, place: Hotel) =>
  client.inventoryHold.create({
    propertyId: place.property.id,
    roomTypeId: place.roomType.id,
    checkIn: daysFromNow(3),
    checkOut: daysFromNow(4),
  });

/** How long a hold lasts, in minutes, from when it was made. */
const lasts = (hold: { createdAt: Date; expiresAt: Date }) =>
  (hold.expiresAt.getTime() - hold.createdAt.getTime()) / MINUTE;

describe('Saruul House holds', () => {
  it('each property shows its own hold', async () => {
    const { owner, a: saruul, b: other } = await estate();

    await owner.settings.update({ propertyId: saruul.property.id, holdMinutes: 20 });

    await expect(owner.settings.get({ propertyId: saruul.property.id })).resolves.toMatchObject({
      holdMinutes: 20,
    });
    await expect(owner.settings.get({ propertyId: other.property.id })).resolves.toMatchObject({
      holdMinutes: 30,
    });
  });

  it('changing Saruul House to 45 minutes leaves existing holds and Property B alone', async () => {
    const { owner, a: saruul, b: other } = await estate();

    await owner.settings.update({ propertyId: saruul.property.id, holdMinutes: 20 });

    const earlier = await holdIn(owner, saruul);

    expect(lasts(earlier)).toBeCloseTo(20, 0);

    await owner.settings.update({ propertyId: saruul.property.id, holdMinutes: 45 });

    await expect(owner.inventoryHold.get({ id: earlier.id })).resolves.toMatchObject({
      expiresAt: earlier.expiresAt,
    });
    expect(Math.abs(lasts(await holdIn(owner, saruul)) - 45)).toBeLessThanOrEqual(1);
    expect(Math.abs(lasts(await holdIn(owner, other)) - 30)).toBeLessThanOrEqual(1);
    await expect(owner.settings.get({ propertyId: other.property.id })).resolves.toMatchObject({
      holdMinutes: 30,
    });
  });

  it('changing Saruul House to 45 minutes keeps a held booking’s deadline', async () => {
    const { owner, a: saruul } = await estate();

    await owner.settings.update({ propertyId: saruul.property.id, holdMinutes: 20 });

    const held = await owner.reservation.create({ ...stayOf(saruul, 3, 4), guests: [guest] });
    const heldUntil = held.heldUntil?.getTime() ?? 0;

    expect((heldUntil - held.createdAt.getTime()) / MINUTE).toBeCloseTo(20, 0);

    await owner.settings.update({ propertyId: saruul.property.id, holdMinutes: 45 });

    expect((await owner.reservation.get({ id: held.id })).heldUntil?.getTime()).toBe(heldUntil);
  });
});
