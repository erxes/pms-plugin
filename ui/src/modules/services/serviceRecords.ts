import { IconAlignLeft, IconBellRinging } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const service = () => import('./ServicePanel.tsx');

const descriptionTab = {
  value: 'description',
  label: 'Description',
  icon: IconAlignLeft,
  component: slot(service, (loaded) => loaded.ServiceDescription),
  expandedOnly: true,
};

/** A property's menu line, as core's record panel opens it. */
export const SERVICE_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.service.type,
    title: 'Service',
    icon: IconBellRinging,
    detailPath: RECORDS.service.path,
    Title: slot(service, (loaded) => loaded.ServiceTitle),
    Detail: slot(service, (loaded) => loaded.ServiceDetail),
    New: slot(
      () => import('./ServiceNew.tsx'),
      (loaded) => loaded.ServiceNew,
    ),
    tabs: [descriptionTab],
  },
];
