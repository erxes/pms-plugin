import { describe, expect, it } from 'vite-plus/test';
import { arrangeNotes, relationLabel } from '~/lib/notes.ts';

const note = (body: string, important: boolean, day: number) => ({
  body,
  important,
  createdAt: new Date(Date.UTC(2026, 11, day, 8)),
});

type Relation = Parameters<typeof relationLabel>[0];

const group = (relation: Relation, label: string, notes: ReturnType<typeof note>[]) => ({
  relation,
  label,
  notes,
});

const arranged = (groups: ReturnType<typeof group>[]) => {
  const { important, own, related } = arrangeNotes(groups);

  return {
    important: important.map(({ note: one, group: from }) => `${from.label}: ${one.body}`),
    own: own.map(({ body }) => body),
    related: related.map(({ group: from, notes }) => [from.label, notes.map(({ body }) => body)]),
  };
};

describe('the order notes are shown in', () => {
  it('shows an important group note before a plain note of the record', () => {
    expect(
      arranged([
        group('own', 'R-0012', [note('Late arrival', false, 5)]),
        group('group', 'Choir', [note('Company pays room charges', true, 1)]),
      ]),
    ).toEqual({
      important: ['Choir: Company pays room charges'],
      own: ['Late arrival'],
      related: [],
    });
  });

  it('shows the record’s important notes before related ones, each newest first', () => {
    expect(
      arranged([
        group('own', 'R-0012', [note('Own old', true, 1), note('Own new', true, 3)]),
        group('group', 'Choir', [note('Group newest', true, 9)]),
        group('room', '202', [note('Room old', true, 2), note('Room plain', false, 4)]),
      ]).important,
    ).toEqual(['R-0012: Own new', 'R-0012: Own old', 'Choir: Group newest', '202: Room old']);
  });

  it('keeps the other notes under their record, newest first, dropping records left with none', () => {
    expect(
      arranged([
        group('own', 'R-0012', [note('Own old', false, 1), note('Own new', false, 3)]),
        group('group', 'Choir', [note('Group important', true, 9)]),
        group('guest', 'Bold', [note('Guest old', false, 2), note('Guest new', false, 4)]),
      ]),
    ).toEqual({
      important: ['Choir: Group important'],
      own: ['Own new', 'Own old'],
      related: [['Bold', ['Guest new', 'Guest old']]],
    });
  });

  it('has nothing to show for a record without notes', () => {
    expect(arranged([group('own', 'R-0012', [])])).toEqual({
      important: [],
      own: [],
      related: [],
    });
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
