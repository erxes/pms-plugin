import { describe, expect, it } from 'vite-plus/test';
import { estate } from '#/test/estate.ts';
import { addPortal } from '#/test/fake-portals.ts';

const refused = (propertyId: string) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

describe('website settings scoped to a property', () => {
  it("website.portals shows A staff only A's portal", async () => {
    const { org, owner, a, b } = await estate();
    const inA = addPortal(org, 'Hotel A');
    const inB = addPortal(org, 'Hotel B');
    const free = addPortal(org, 'Unused');

    await owner.website.setPortal({
      propertyId: a.property.id,
      portal: { kind: 'existing', portalId: inA.id },
    });
    await owner.website.setPortal({
      propertyId: b.property.id,
      portal: { kind: 'existing', portalId: inB.id },
    });

    const seen = (await a.staff.website.portals()).map(({ id }) => id);

    expect(seen).toContain(inA.id);
    expect(seen).toContain(free.id);
    expect(seen).not.toContain(inB.id);
    expect((await owner.website.portals()).map(({ id }) => id)).toContain(inB.id);
  });

  it("a member of A reads and changes only A's website", async () => {
    const { a, b } = await estate();

    await expect(a.staff.website.get({ propertyId: a.property.id })).resolves.toMatchObject({
      enabled: false,
    });
    await expect(a.staff.website.get({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(
      a.staff.website.update({ propertyId: b.property.id, enabled: true, access: ['catalog'] }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      a.staff.website.setDomain({ propertyId: b.property.id, domain: 'book.example.mn' }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(
      a.staff.website.setPortal({
        propertyId: b.property.id,
        portal: { kind: 'new', name: 'B site', origins: [] },
      }),
    ).rejects.toMatchObject(refused(b.property.id));
  });
});
