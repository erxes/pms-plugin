import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { WithActions } from '~/components/Actions.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RowActionItems } from '~/components/RecordList.tsx';
import { Note } from '~/components/RecordRows.tsx';
import { type MtoJob, useJobActions, useMtoJob } from '@/mto/hooks/useMtoJobs.ts';
import { ChangeJob } from './JobForm.tsx';

export const JobTitle = ({ contentId }: TRecordSlotProps) => {
  const job = useMtoJob(contentId);

  return (
    <PanelTitle loading={job.isPending} error={job.error} status={job.data?.status}>
      {job.data?.title}
    </PanelTitle>
  );
};

export const JobRowActions = ({ id }: { id: string }) => (
  <RowActionItems actions={useJobActions(useMtoJob(id).data)} />
);

const JobDetailOf = ({ job }: { job: MtoJob }) => (
  <WithActions
    actions={useJobActions(job).map(({ label, icon, onClick, destructive, hidden }) => ({
      key: label,
      label,
      icon,
      destructive,
      hidden,
      run: onClick,
    }))}
  >
    <ChangeJob key={job.updatedAt} job={job} />
  </WithActions>
);

export const JobDetail = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return (
    <Loaded query={useMtoJob(contentId)}>
      {(job) =>
        job ? (
          <JobDetailOf job={job} />
        ) : (
          <Note>{t('mto-job-gone', 'MTO no longer has this job offer.')}</Note>
        )
      }
    </Loaded>
  );
};
