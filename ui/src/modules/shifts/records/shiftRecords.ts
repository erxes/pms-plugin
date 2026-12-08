import { IconArrowsExchange, IconCashRegister } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const shift = () => import('@/shifts/components/ShiftPanel.tsx');

const opening = () => import('@/shifts/components/OpenShiftPanel.tsx');

export const SHIFT_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.shift.type,
    title: 'Cash shift',
    icon: IconCashRegister,
    detailPath: RECORDS.shift.path,
    Title: slot(shift, (loaded) => loaded.ShiftTitle),
    Detail: slot(shift, (loaded) => loaded.ShiftDetail),
    New: slot(opening, (loaded) => loaded.ShiftNew),
    tabs: [
      {
        value: 'movements',
        label: 'Movements',
        icon: IconArrowsExchange,
        component: slot(
          () => import('@/shifts/components/ShiftMovements.tsx'),
          (loaded) => loaded.ShiftMovements,
        ),
      },
    ],
    activity: RECORDS.shift.timeline,
  },
];
