import { IconCalendarOff } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const restriction = () => import('@/rates/components/RestrictionPanel.tsx');

export const RESTRICTION_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.rateRestriction.type,
    title: 'Rate restriction',
    icon: IconCalendarOff,
    detailPath: RECORDS.rateRestriction.path,
    Title: slot(restriction, (loaded) => loaded.RestrictionTitle),
    Actions: slot(restriction, (loaded) => loaded.RestrictionActions),
    Detail: slot(restriction, (loaded) => loaded.RestrictionDetail),
    New: slot(restriction, (loaded) => loaded.RestrictionNew),
  },
];
