import { IconChartBar } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { slot } from '~/lib/slot.ts';

/** Settings › Integrations › MTO: core draws the page, PMS the connection under Overview. */
export const MTO_INTEGRATIONS: NonNullable<IUIConfig['integrations']> = [
  {
    key: 'mto',
    icon: IconChartBar,
    tabs: [
      {
        value: 'overview',
        label: 'Overview',
        component: slot(
          () => import('@/mto/components/MtoConnection.tsx'),
          (loaded) => loaded.MtoConnection,
        ),
      },
    ],
  },
];
