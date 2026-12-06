import { expect, test } from 'vite-plus/test';
import { typesWithRoomOf } from '@/reservations/utils/options.ts';

const types = [{ id: 'std' }, { id: 'dlx' }, { id: 'suite' }];

test('a changed stay offers only room types with a room left for the new dates', () => {
  // The count leaves the edited reservation out, so its own type shows the room it holds.
  const items = [
    { roomType: { id: 'std' }, available: 1 },
    { roomType: { id: 'dlx' }, available: 0 },
  ];

  expect(typesWithRoomOf(types, items, 'std').map((type) => type.id)).toEqual(['std']);
});

test("a changed stay keeps the reservation's own type, full or inactive", () => {
  // Full: its hold ran out, so it held no room to count back. Inactive: search leaves it out.
  const items = [
    { roomType: { id: 'std' }, available: 1 },
    { roomType: { id: 'dlx' }, available: 0 },
  ];

  expect(typesWithRoomOf(types, items, 'dlx').map((type) => type.id)).toEqual(['std', 'dlx']);
  expect(typesWithRoomOf(types, items, 'suite').map((type) => type.id)).toEqual(['std', 'suite']);
});

test('every type stays on offer until the count arrives', () => {
  expect(typesWithRoomOf(types, undefined, 'std')).toEqual(types);
});
