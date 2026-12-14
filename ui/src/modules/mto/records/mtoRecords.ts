import { IconBriefcase, IconChartBar, IconUsers } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot } from '~/lib/slot.ts';

const job = () => import('@/mto/components/jobs/JobPanel.tsx');

export const MTO_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.mtoJob.type,
    title: 'Job offer',
    icon: IconBriefcase,
    detailPath: RECORDS.mtoJob.path,
    Title: slot(job, (loaded) => loaded.JobTitle),
    Detail: slot(job, (loaded) => loaded.JobDetail),
    New: slot(
      () => import('@/mto/components/jobs/JobForm.tsx'),
      (loaded) => loaded.JobNew,
    ),
    tabs: [
      {
        value: 'applications',
        label: 'Applications',
        icon: IconUsers,
        component: slot(
          () => import('@/mto/components/jobs/JobApplications.tsx'),
          (loaded) => loaded.JobApplications,
        ),
      },
    ],
  },
];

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
