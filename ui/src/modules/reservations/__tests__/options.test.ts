import { expect, test } from 'vite-plus/test';
import { typesWithRoomOf } from '@/reservations/utils/options.ts';

const types = [{ id: 'std' }, { id: 'dlx' }, { id: 'suite' }];

test('a changed stay offers only room types with a room left for the new dates', () => {
  // The count leaves the edited reservation out, so its own type shows the room it holds.
  const items = [
    { roomType: { id: 'std' }, available: 1 },
    { roomType: { id: 'dlx' }, available: 0 },
  ];

  expect(typesWithRoomOf(types, items).map((type) => type.id)).toEqual(['std']);
});

test('every type stays on offer until the count arrives', () => {
  expect(typesWithRoomOf(types, undefined)).toEqual(types);
});
