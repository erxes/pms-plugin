import { describe, expect, it } from 'vite-plus/test';
import { NOT_SOLD, mapsOf, mappingRows, pickedOnce } from '@/channels/utils/mappingRows.ts';

const pack = {
  roomTypes: [
    { id: 'double', name: 'Double' },
    { id: 'suite', name: 'Suite' },
  ],
  ratePlans: [
    { id: 'rack', name: 'Rack', roomTypeIds: ['double', 'suite'] },
    { id: 'breakfast', name: 'With breakfast', roomTypeIds: ['double'] },
  ],
};

const roomMap = {
  id: 'map-1',
  roomTypeId: 'double',
  externalId: 'ch-double',
  externalName: 'Double room',
  holdBack: 2,
  roomTypeName: 'Double',
};

const rateMap = {
  id: 'map-2',
  roomTypeId: 'double',
  ratePlanId: 'rack',
  externalId: 'ch-rack',
  externalName: 'Best available',
  markupPercent: 15,
  ratePlanName: 'Rack',
};

const formOf = (values: Record<string, string>) => {
  const form = new FormData();

  for (const [name, value] of Object.entries(values)) form.set(name, value);

  return form;
};

describe('mapping rows', () => {
  it('lists each room type with the plans that price it, gaps first', () => {
    const rows = mappingRows(pack, {
      roomMaps: [roomMap, { ...roomMap, id: 'map-3', roomTypeId: 'suite', externalId: 'ch-s' }],
      rateMaps: [rateMap, { ...rateMap, id: 'map-4', roomTypeId: 'suite', externalId: 'ch-sr' }],
    });

    expect(rows.map((row) => [row.id, row.plans.map((plan) => plan.id)])).toEqual([
      ['double', ['rack', 'breakfast']],
      ['suite', ['rack']],
    ]);

    expect(rows[0]?.plans.map((plan) => plan.map?.externalId)).toEqual(['ch-rack', undefined]);
  });

  it('puts a room type nothing is picked for first', () => {
    const rows = mappingRows(pack, { roomMaps: [roomMap], rateMaps: [rateMap] });

    expect(rows.map((row) => row.id)).toEqual(['double', 'suite']);

    const mapped = mappingRows(
      { ...pack, ratePlans: [{ id: 'rack', name: 'Rack', roomTypeIds: ['double'] }] },
      { roomMaps: [roomMap], rateMaps: [rateMap] },
    );

    expect(mapped.map((row) => row.id)).toEqual(['suite', 'double']);
  });

  it('saves the picks with their Channex names, and no plan of a room type not sold', () => {
    const rows = mappingRows(pack, { roomMaps: [], rateMaps: [] });

    const names = new Map([
      ['ch-double', 'Double room'],
      ['ch-rack', 'Best available'],
    ]);

    const form = formOf({
      'room:double': 'ch-double',
      'hold:double': '2',
      'plan:double:rack': 'ch-rack',
      'markup:double:rack': '12.5',
      'plan:double:breakfast': NOT_SOLD,
      'room:suite': NOT_SOLD,
      'plan:suite:rack': 'ch-suite-rack',
    });

    expect(mapsOf(form, rows, names)).toEqual({
      roomMaps: [
        { roomTypeId: 'double', externalId: 'ch-double', externalName: 'Double room', holdBack: 2 },
      ],
      rateMaps: [
        {
          roomTypeId: 'double',
          ratePlanId: 'rack',
          externalId: 'ch-rack',
          externalName: 'Best available',
          markupPercent: 12.5,
        },
      ],
    });
  });

  it('refuses one Channex rate picked twice', () => {
    const room = { roomTypeId: 'double', externalId: 'ch-double', externalName: '', holdBack: 0 };

    const rate = {
      roomTypeId: 'double',
      ratePlanId: 'rack',
      externalId: 'ch-rack',
      externalName: '',
      markupPercent: 0,
    };

    expect(pickedOnce({ roomMaps: [room], rateMaps: [rate] })).toBe(true);
    expect(pickedOnce({ roomMaps: [room], rateMaps: [rate, { ...rate, ratePlanId: 'b' }] })).toBe(
      false,
    );
  });
});
