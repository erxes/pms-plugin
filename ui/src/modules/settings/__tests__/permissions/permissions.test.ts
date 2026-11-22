import { describe, expect, it } from 'vite-plus/test';
import { byArea } from '@/settings/utils/permissionAreas.ts';
import { sectionOf, SETTINGS_SECTIONS } from '@/settings/utils/sections.ts';

describe('PMS settings navigation', () => {
  it('keeps the settings sections in sidebar order and leaves properties on their own page', () => {
    expect(SETTINGS_SECTIONS.map(({ id }) => id)).toEqual([
      'numbering',
      'arrivals',
      'guests',
      'tax',
      'payments',
      'cancellations',
      'housekeeping',
      'reports',
      'notifications',
      'permissions',
      'website',
    ]);
    expect(sectionOf('property')).toBeUndefined();
    expect(sectionOf('permissions')).toMatchObject({ saves: 'instant', wide: true });
    expect(sectionOf('numbering')).toMatchObject({ saves: 'form' });
    expect(sectionOf('website')).toMatchObject({ saves: 'instant' });
    expect(sectionOf('removed')).toBeUndefined();
    expect(sectionOf(undefined)).toBeUndefined();
  });

  it('groups permissions in sidebar order without changing order inside a group', () => {
    const actions = [
      'pms.future.manage',
      'pms.payment.refund',
      'pms.room.manage',
      'pms.report.view',
      'pms.folio.view',
      'pms.property.view',
      'pms.rate.manage',
      'pms.service.view',
      'pms.maintenance.work',
      'pms.housekeeping.work',
      'pms.guest.view',
      'pms.stay.work',
      'pms.reservation.view',
      'pms.settings.manage',
      'pms',
    ];

    const grouped = byArea(actions.map((action) => ({ action })));

    expect(
      grouped.map(({ name, permissions }) => [name, permissions.map(({ action }) => action)]),
    ).toEqual([
      ['Properties and rooms', ['pms.room.manage', 'pms.property.view']],
      ['Rates', ['pms.rate.manage']],
      ['Reservations', ['pms.reservation.view']],
      ['Front desk', ['pms.stay.work']],
      ['Guests', ['pms.guest.view']],
      ['Housekeeping', ['pms.housekeeping.work']],
      ['Maintenance', ['pms.maintenance.work']],
      ['Services', ['pms.service.view']],
      ['Folios and payments', ['pms.payment.refund', 'pms.folio.view']],
      ['Reports', ['pms.report.view']],
      ['Settings', ['pms.settings.manage']],
      ['Other', ['pms.future.manage', 'pms']],
    ]);
    expect(byArea([{ action: 'pms.room.manage' }])).toEqual([
      { name: 'Properties and rooms', permissions: [{ action: 'pms.room.manage' }] },
    ]);
    expect(byArea([])).toEqual([]);
  });
});
