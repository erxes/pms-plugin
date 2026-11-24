import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { addPortal, corePortal } from '#/test/fake-portals.ts';
import { clientAs, type Client, hotel, newOrg } from '#/test/helpers.ts';

const ORIGINS = ['https://book.example.mn'];

const newProperty = (
  client: Client,
  portal?: Parameters<Client['property']['create']>[0]['portal'],
) =>
  client.property.create({
    code: `P${randomUUID().slice(0, 6)}`,
    name: 'Khan Hotel',
    timezone: 'UTC',
    currency: 'MNT',
    portal,
  });

/** The portals core has for the organisation, with the plugins on each. */
const portalsOf = async (client: Client) =>
  Object.fromEntries((await client.website.portals()).map((portal) => [portal.id, portal]));

describe('the portal chosen when creating a property', () => {
  it('makes a new portal with the name and web addresses given, with the website on it', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const property = await newProperty(client, {
      kind: 'new',
      name: 'Khan Hotel',
      origins: ORIGINS,
    });

    const { portalId } = await client.website.get({ propertyId: property.id });

    expect(corePortal(org)).toMatchObject({ id: portalId, name: 'Khan Hotel', origins: ORIGINS });
    expect((await portalsOf(client))[portalId ?? '']?.plugins).toEqual(['pms']);
  });

  it('puts the website on a portal made in Settings › Portals', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const made = addPortal(org, 'Temptation', ORIGINS);
    const property = await newProperty(client, { kind: 'existing', portalId: made.id });

    expect(await client.website.get({ propertyId: property.id })).toMatchObject({
      portalId: made.id,
    });
    expect((await portalsOf(client))[made.id]?.plugins).toEqual(['pms']);
  });

  it('refuses a portal that has a hotel website, or none, before making the property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const made = addPortal(org, 'Temptation');

    await newProperty(client, { kind: 'existing', portalId: made.id });
    await expect(
      newProperty(client, { kind: 'existing', portalId: made.id }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      newProperty(client, { kind: 'existing', portalId: 'no-such-portal' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await client.property.list({})).items).toHaveLength(1);
  });

  it('makes no portal when the member picks none yet, nor when settings are opened', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const property = await newProperty(client);
    const propertyId = property.id;

    expect(await client.website.get({ propertyId })).toMatchObject({ portalId: null });
    await client.website.update({ propertyId, enabled: true, access: ['catalog'] });
    expect(await client.website.get({ propertyId })).toMatchObject({ portalId: null });
    expect(corePortal(org)).toBeUndefined();
  });
});

describe('changing the website portal', () => {
  it('moves the website to a portal made in Settings › Portals, then to a new one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client);
    const propertyId = property.id;
    const made = addPortal(org, 'Temptation', ORIGINS);

    const moved = await client.website.setPortal({
      propertyId,
      portal: { kind: 'existing', portalId: made.id },
    });

    expect(moved.portalId).toBe(made.id);
    expect((await portalsOf(client))[made.id]?.plugins).toEqual(['pms']);

    const fresh = await client.website.setPortal({
      propertyId,
      portal: { kind: 'new', name: 'Khan Hotel', origins: [] },
    });

    const portals = await portalsOf(client);

    expect(fresh.portalId).not.toBe(made.id);
    // The portal it left stays the organisation's, with its own name.
    expect(portals[made.id]).toMatchObject({ name: 'Temptation', plugins: [] });
    expect(portals[fresh.portalId ?? '']).toMatchObject({ name: 'Khan Hotel', plugins: ['pms'] });
  });

  it("refuses a portal another property's website is on, or one core lacks", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const first = await hotel(client);
    const second = await hotel(client);
    const made = addPortal(org, 'Temptation');

    const onPortal = (propertyId: string, portalId: string) =>
      client.website.setPortal({ propertyId, portal: { kind: 'existing', portalId } });

    await onPortal(first.property.id, made.id);
    await expect(onPortal(second.property.id, made.id)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(onPortal(second.property.id, 'no-such-portal')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await client.website.get({ propertyId: second.property.id })).toMatchObject({
      portalId: null,
    });
  });

  it('needs the settings permission, and lists no portals without a permission', async () => {
    const org = newOrg();
    const { property } = await hotel(clientAs(org));
    const stranger = clientAs(org, []);

    await expect(
      stranger.website.setPortal({
        propertyId: property.id,
        portal: { kind: 'new', name: 'Khan Hotel', origins: [] },
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(stranger.website.portals()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it("refuses another organisation's property", async () => {
    const theirs = await hotel(clientAs(newOrg()));

    await expect(
      clientAs(newOrg()).website.setPortal({
        propertyId: theirs.property.id,
        portal: { kind: 'new', name: 'Khan Hotel', origins: [] },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
  });
});
