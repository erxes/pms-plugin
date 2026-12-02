import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { addSegment, linkCompanies, tagCompany } from '#/test/fake-audience.ts';
import { addCustomer } from '#/test/fake-core.ts';

type Client = ReturnType<typeof clientAs>;

const rule = async (client: Client, propertyId: string, audience: Record<string, string[]>) => {
  const created = await client.pricingRule.create({
    propertyId,
    kind: 'room',
    name: 'Members',
    settings: { method: 'percent', value: 20, ...audience },
  });

  await client.pricingRule.update({ id: created.id, status: 'active' });

  return created;
};

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const stay = stayOf(place, 3, 4);

  const roomTotal = async (customerId?: string) =>
    (await client.accommodation.quote({ ...stay, customerId })).price.roomTotal;

  return { org, client, place, stay, roomTotal };
};

describe('room pricing for some guests', () => {
  it('prices a named customer and leaves other guests at the public price', async () => {
    const { org, client, place, stay, roomTotal } = await setUp();
    const member = addCustomer(org, { firstName: 'Saran' });
    const other = addCustomer(org, { firstName: 'Bold' });

    await rule(client, place.property.id, { customerIds: [member.id] });

    expect(await roomTotal(member.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(other.id)).toBe(NIGHT);
    expect(await roomTotal()).toBe(NIGHT);

    const booked = await client.reservation.create({
      ...stay,
      customerId: member.id,
      guests: [guest],
    });

    expect(booked.totalAmount).toBe(0.8 * NIGHT);
  });

  it("matches the customer's tags, companies and segments", async () => {
    const { org, client, place, roomTotal } = await setUp();
    const tagged = addCustomer(org, { tagIds: ['vip'] });
    const employee = addCustomer(org, {});
    const loyal = addCustomer(org, {});
    const stranger = addCustomer(org, { tagIds: ['new'] });

    linkCompanies(org, employee.id, ['acme']);

    await rule(client, place.property.id, {
      customerTagIds: ['vip'],
      companyIds: ['acme'],
      segmentIds: [addSegment(org, [loyal.id])],
    });

    expect(await roomTotal(tagged.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(employee.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(loyal.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(stranger.id)).toBe(NIGHT);
  });

  it("matches the company's tags and company segments", async () => {
    const { org, client, place, roomTotal } = await setUp();
    const atTagged = addCustomer(org, {});
    const atListed = addCustomer(org, {});
    const atOther = addCustomer(org, {});

    linkCompanies(org, atTagged.id, ['acme']);
    linkCompanies(org, atListed.id, ['globex']);
    linkCompanies(org, atOther.id, ['initech']);
    tagCompany(org, 'acme', ['partner']);

    await rule(client, place.property.id, {
      companyTagIds: ['partner'],
      companySegmentIds: [addSegment(org, ['globex'])],
    });

    expect(await roomTotal(atTagged.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(atListed.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(atOther.id)).toBe(NIGHT);
  });

  it('leaves out guests with an excluded tag or at a company with one', async () => {
    const { org, client, place, roomTotal } = await setUp();
    const regular = addCustomer(org, { tagIds: ['vip'] });
    const blocked = addCustomer(org, { tagIds: ['vip', 'blacklist'] });
    const atBlocked = addCustomer(org, { tagIds: ['vip'] });
    const plain = addCustomer(org, {});

    linkCompanies(org, atBlocked.id, ['debtor']);
    tagCompany(org, 'debtor', ['unpaid']);

    await rule(client, place.property.id, {
      excludedCustomerTagIds: ['blacklist'],
      excludedCompanyTagIds: ['unpaid'],
    });

    expect(await roomTotal(regular.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(plain.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal()).toBe(0.8 * NIGHT);
    expect(await roomTotal(blocked.id)).toBe(NIGHT);
    expect(await roomTotal(atBlocked.id)).toBe(NIGHT);
  });

  it('lets an excluded tag win over an included one', async () => {
    const { org, client, place, roomTotal } = await setUp();
    const vip = addCustomer(org, { tagIds: ['vip'] });
    const blocked = addCustomer(org, { tagIds: ['vip', 'blacklist'] });

    await rule(client, place.property.id, {
      customerTagIds: ['vip'],
      excludedCustomerTagIds: ['blacklist'],
    });

    expect(await roomTotal(vip.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(blocked.id)).toBe(NIGHT);
  });

  it('previews a rule for a customer', async () => {
    const { org, client, place } = await setUp();
    const member = addCustomer(org, { tagIds: ['vip'] });
    const created = await rule(client, place.property.id, { customerTagIds: ['vip'] });

    const sample = {
      id: created.id,
      unitPrice: NIGHT,
      quantity: 1,
      subtotal: NIGHT,
      createdAt: '2027-01-01T12:00:00+08:00',
      checkoutAt: '2027-01-02T12:00:00+08:00',
    };

    await expect(client.pricingRule.preview({ ...sample, customerId: member.id })).resolves.toEqual(
      { eligible: true, unitPrice: 0.8 * NIGHT },
    );
    await expect(client.pricingRule.preview(sample)).resolves.toEqual({
      eligible: false,
      unitPrice: NIGHT,
    });
  });

  it('refuses guests on restaurant and service rules', async () => {
    const { client, place } = await setUp();

    for (const kind of ['restaurant', 'service'] as const) {
      await expect(
        client.pricingRule.create({
          propertyId: place.property.id,
          kind,
          name: 'Members',
          settings: { method: 'percent', value: 20, customerTagIds: ['vip'] },
        }),
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        message: 'Customers, tags, companies and segments apply only to room pricing rules',
      });
    }
  });

  it('leaves out a company the guest has left', async () => {
    const { org, client, place, roomTotal } = await setUp();
    const current = addCustomer(org, {});
    const former = addCustomer(org, {});

    linkCompanies(org, current.id, ['acme']);
    linkCompanies(org, former.id, ['acme'], new Date(Date.now() - 86_400_000).toISOString());

    await rule(client, place.property.id, { companyIds: ['acme'] });

    expect(await roomTotal(current.id)).toBe(0.8 * NIGHT);
    expect(await roomTotal(former.id)).toBe(NIGHT);
  });

  it('reads what any active rule needs, not only the first', async () => {
    const { org, client, place, roomTotal } = await setUp();
    const tagged = addCustomer(org, { tagIds: ['vip'] });

    await rule(client, place.property.id, { companyIds: ['acme'] });
    await rule(client, place.property.id, { customerTagIds: ['vip'] });

    expect(await roomTotal(tagged.id)).toBe(0.8 * NIGHT);
  });

  it('keeps the price when the booking changes and the stay runs longer', async () => {
    const { org, client, place } = await setUp();
    const member = addCustomer(org, {});

    await rule(client, place.property.id, { customerIds: [member.id] });

    const booked = await client.reservation.create({
      ...stayOf(place, 0, 1),
      roomId: place.rooms[0]?.id,
      customerId: member.id,
      guests: [guest],
      confirm: true,
    });

    const changed = await client.reservation.modify({ id: booked.id, checkOut: daysFromNow(2) });

    expect(changed.totalAmount).toBeCloseTo(2 * 0.8 * NIGHT);

    const stay = await client.stay.checkIn({ reservationId: booked.id });

    await client.stay.extend({ id: stay.id, checkOut: daysFromNow(3) });

    expect((await client.reservation.get({ id: booked.id })).totalAmount).toBeCloseTo(
      3 * 0.8 * NIGHT,
    );
  });
});
