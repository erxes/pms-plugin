import { IconBellRinging, IconChecklist, IconClock } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { descriptionTab, slot } from '~/lib/slot.ts';

const service = () => import('./menu/ServicePanel.tsx');
const serviceOrder = () => import('./orders/ServiceOrderPanel.tsx');

/** A property's menu line and a guest's order of one, as core's record panel opens them. */
export const SERVICE_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.service.type,
    title: 'Service',
    icon: IconBellRinging,
    detailPath: RECORDS.service.path,
    Title: slot(service, (loaded) => loaded.ServiceTitle),
    Detail: slot(service, (loaded) => loaded.ServiceDetail),
    New: slot(
      () => import('./menu/ServiceNew.tsx'),
      (loaded) => loaded.ServiceNew,
    ),
    tabs: [
      descriptionTab(service, (loaded) => loaded.ServiceDescription),
      {
        value: 'hours',
        label: 'Hours',
        icon: IconClock,
        component: slot(
          () => import('./menu/ServiceHoursTab.tsx'),
          (loaded) => loaded.ServiceHoursTab,
        ),
      },
      {
        value: 'orders',
        label: 'Orders',
        icon: IconChecklist,
        component: slot(
          () => import('./orders/ServiceOrdersOf.tsx'),
          (loaded) => loaded.ServiceOrdersOf,
        ),
      },
    ],
  },
  {
    contentType: RECORDS.serviceOrder.type,
    title: 'Service order',
    icon: IconChecklist,
    detailPath: RECORDS.serviceOrder.path,
    Title: slot(serviceOrder, (loaded) => loaded.ServiceOrderTitle),
    Detail: slot(serviceOrder, (loaded) => loaded.ServiceOrderDetail),
    New: slot(
      () => import('./orders/ServiceOrderNew.tsx'),
      (loaded) => loaded.ServiceOrderNew,
    ),
    activity: RECORDS.serviceOrder.timeline,
  },
];
