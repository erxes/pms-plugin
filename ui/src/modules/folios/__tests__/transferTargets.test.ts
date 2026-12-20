import { describe, expect, it } from 'vite-plus/test';
import { transferTargets, type TargetWords } from '@/folios/utils/transferTargets.ts';

const words: TargetWords = {
  stayName: (folio) => `${folio.number} · ${folio.name ?? 'Main folio'}`,
  room: (number) => `Room ${number}`,
  master: 'Master folio',
  walkIn: 'Walk-in',
};

const open = (folio: {
  id: string;
  number: string;
  customerName?: string | null;
  groupName?: string | null;
  roomNumber?: string | null;
  reservationId?: string | null;
  groupId?: string | null;
  reservationGroupId?: string | null;
  currency?: string;
}) => ({
  customerName: null,
  groupName: null,
  roomNumber: null,
  reservationId: `r-${folio.id}`,
  groupId: null,
  reservationGroupId: null,
  currency: 'MNT',
  ...folio,
});

const stayFolio = (
  id: string,
  number: string,
  name: string | null,
  closedAt: Date | null = null,
) => ({
  id,
  number,
  name,
  closedAt,
});

describe('where a charge can move', () => {
  const current = {
    id: 'mine',
    currency: 'MNT',
    groupId: null,
    reservationGroupId: 'choir',
    stayFolios: [
      stayFolio('mine', 'F-1', null),
      stayFolio('company', 'F-2', 'Company'),
      stayFolio('old', 'F-3', 'Old', new Date()),
    ],
  };

  const listed = [
    open({ id: 'mine', number: 'F-1', customerName: 'Bat', roomNumber: '204' }),
    open({ id: 'company', number: 'F-2', customerName: 'Bat', roomNumber: '204' }),
    open({ id: 'bold-12', number: 'F-9', customerName: 'Bold', roomNumber: '12' }),
    open({ id: 'bold-3', number: 'F-8', customerName: 'Bold', roomNumber: '3' }),
    open({ id: 'walk', number: 'F-7', reservationId: null }),
    open({ id: 'usd', number: 'F-6', customerName: 'Sara', roomNumber: '101', currency: 'USD' }),
    open({
      id: 'singer',
      number: 'F-5',
      customerName: 'Tour manager',
      roomNumber: '301',
      reservationGroupId: 'choir',
    }),
    open({
      id: 'master',
      number: 'F-4',
      groupName: 'Choir',
      reservationId: null,
      groupId: 'choir',
    }),
  ];

  it('lists the stay, then its group, then other guests by room, each by whose and which room', () => {
    expect(transferTargets(current, listed, words)).toEqual([
      ['company', 'F-2 · Company'],
      ['singer', 'F-5 · Tour manager · Room 301'],
      ['master', 'F-4 · Choir · Master folio'],
      ['bold-3', 'F-8 · Bold · Room 3'],
      ['bold-12', 'F-9 · Bold · Room 12'],
      ['walk', 'F-7 · Walk-in'],
    ]);
  });

  it('leaves out the folio itself, closed ones and other currencies', () => {
    const ids = transferTargets(current, listed, words).map(([id]) => id);

    expect(ids).not.toContain('mine');
    expect(ids).not.toContain('old');
    expect(ids).not.toContain('usd');
  });

  it('keeps every other guest together when the folio is in no group', () => {
    const alone = { ...current, reservationGroupId: null, stayFolios: [] };

    expect(transferTargets(alone, listed, words).map(([id]) => id)).toEqual([
      'bold-3',
      'bold-12',
      'company',
      'singer',
      'master',
      'walk',
    ]);
  });
});
