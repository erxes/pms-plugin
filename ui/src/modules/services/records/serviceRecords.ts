import { IconBellRinging, IconChecklist, IconClock } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { descriptionTab, slot, translationsTab } from '~/lib/slot.ts';

const service = () => import('@/services/components/menu/ServicePanel.tsx');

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
      () => import('@/services/components/menu/ServiceNew.tsx'),
      (loaded) => loaded.ServiceNew,
    ),
    tabs: [
      descriptionTab(service, (loaded) => loaded.ServiceDescription),
      translationsTab(service, (loaded) => loaded.ServiceTranslationsTab),
      {
        value: 'hours',
        label: 'Hours',
        icon: IconClock,
        component: slot(
          () => import('@/services/components/menu/ServiceHoursTab.tsx'),
          (loaded) => loaded.ServiceHoursTab,
        ),
      },
      {
        value: 'orders',
        label: 'Orders',
        icon: IconChecklist,
        component: slot(
          () => import('@/services/components/orders/ServiceOrdersOf.tsx'),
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
    Title: slot(
      () => import('@/services/components/orders/ServiceOrderTitle.tsx'),
      (loaded) => loaded.ServiceOrderTitle,
    ),
    Detail: slot(
      () => import('@/services/components/orders/ServiceOrderDetail.tsx'),
      (loaded) => loaded.ServiceOrderDetail,
    ),
    New: slot(
      () => import('@/services/components/orders/ServiceOrderNew.tsx'),
      (loaded) => loaded.ServiceOrderNew,
    ),
    activity: RECORDS.serviceOrder.timeline,
  },
];
