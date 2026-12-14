import { IconBriefcase, IconUsers } from '@tabler/icons-react';
import {
  type RecordTableColumnDef,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayText } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';
import { MemberPage } from '@/mto/components/MemberPage.tsx';
import { JobRowActions } from '@/mto/components/jobs/JobPanel.tsx';
import { type MtoJob, useMtoJobs } from '@/mto/hooks/useMtoJobs.ts';

const TYPE = RECORDS.mtoJob.type;

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<MtoJob>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<MtoJob>(onOpen, JobRowActions),
    column<MtoJob>('name', t('Title'), FIELD_ICONS.name, 280, (job) => (
      <NameCell onOpen={() => onOpen(job.id)}>{job.title}</NameCell>
    )),
    column<MtoJob>('status', t('Status'), FIELD_ICONS.status, 120, (job) => (
      <StatusCell status={job.status} />
    )),
    column<MtoJob>('deadline', t('Deadline'), FIELD_ICONS.date, 140, (job) => (
      <TextCell>
        <DayText value={job.deadline} />
      </TextCell>
    )),
    column<MtoJob>('applications', t('Applications'), IconUsers, 130, (job) => (
      <TextCell align="end">{job.applicationCount}</TextCell>
    )),
  ];
};

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  return [{ path: 'subject.title', label: t('Title'), type: 'text', icon: FIELD_ICONS.name }];
};

const JobList = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { search } = useListFilterParams();
  const jobs = useMtoJobs();
  const words = search?.trim().toLowerCase();

  const rows = (jobs.data?.items ?? []).filter(
    (job) => !words || job.title.toLowerCase().includes(words),
  );

  return (
    <ListPage
      icon={IconBriefcase}
      title={t('Job offers')}
      allLabel={t('All job offers')}
      recordType={TYPE}
      id="pms-mto-jobs"
      fields={useFields()}
      count={jobs.data ? rows.length : undefined}
      action={<AddButton recordType={TYPE}>{t('New job offer')}</AddButton>}
    >
      <CursorTable
        tableId="pms_mto_jobs"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={jobs.isPending}
        error={jobs.error}
        records={t('records-job-offers', 'job offers')}
        empty={{
          title: t('mto-no-jobs', 'No job offers yet'),
          hint: t(
            'mto-jobs-hint',
            'A published job offer shows on MTO’s website, where its members apply.',
          ),
        }}
      />
    </ListPage>
  );
};

export const MtoJobsPage = () => {
  const { t } = useTranslation('pms');

  return (
    <MemberPage icon={IconBriefcase} crumbs={[{ label: t('Job offers') }]}>
      <JobList />
    </MemberPage>
  );
};
