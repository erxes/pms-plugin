import { describe, expect, it } from 'vite-plus/test';
import { relationLabel, sortNotes } from '~/lib/notes.ts';

const note = (body: string, important: boolean, createdAt: string) => ({
  body,
  important,
  createdAt: new Date(createdAt),
});

describe('the order notes are shown in', () => {
  it('puts important notes first, each part newest first', () => {
    const notes = [
      note('old plain', false, '2026-12-01T08:00:00Z'),
      note('old important', true, '2026-12-01T09:00:00Z'),
      note('new plain', false, '2026-12-05T08:00:00Z'),
      note('new important', true, '2026-12-04T08:00:00Z'),
    ];

    expect(sortNotes(notes).map(({ body }) => body)).toEqual([
      'new important',
      'old important',
      'new plain',
      'old plain',
    ]);
  });

  it('leaves the list it was given as it was', () => {
    const notes = [
      note('a', false, '2026-12-01T08:00:00Z'),
      note('b', true, '2026-12-02T08:00:00Z'),
    ];

    sortNotes(notes);

    expect(notes.map(({ body }) => body)).toEqual(['a', 'b']);
  });
});

describe('the heading of a related record’s notes', () => {
  it.each([
    ['own', 'Notes'],
    ['reservation', 'Reservation notes'],
    ['group', 'Group notes'],
    ['room', 'Room notes'],
    ['guest', 'Guest notes'],
    ['folio', 'Folio notes'],
  ] as const)('names %s notes %s', (relation, label) => {
    expect(relationLabel(relation)).toBe(label);
  });
});
