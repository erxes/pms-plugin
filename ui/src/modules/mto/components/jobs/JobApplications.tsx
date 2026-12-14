import { IconMail, IconPaperclip, IconPhone, IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRows } from '~/components/RecordRows.tsx';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

type Application = Outputs['mto']['jobApplications']['items'][number];

const Files = ({ files }: { files: Application['files'] }) =>
  files.length > 0 && (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {files.map((file) => (
        <li key={file.id} className="flex items-center gap-1">
          <IconPaperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          {file.url ? (
            <a href={file.url} target="_blank" rel="noreferrer" className="underline wrap-anywhere">
              {file.name || file.id}
            </a>
          ) : (
            <span className="text-muted-foreground wrap-anywhere">{file.name || file.id}</span>
          )}
        </li>
      ))}
    </ul>
  );

const ApplicationRow = ({ application }: { application: Application }) => {
  const format = useFormat();

  return (
    <li className="grid gap-1.5 px-2 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium wrap-anywhere">{application.name}</span>
        <span className="flex-none text-xs text-muted-foreground">
          {format.dateTime(application.createdAt)}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        {application.email && (
          <a href={`mailto:${application.email}`} className="flex items-center gap-1 underline">
            <IconMail className="size-3.5" aria-hidden />
            {application.email}
          </a>
        )}
        {application.phone && (
          <a href={`tel:${application.phone}`} className="flex items-center gap-1 underline">
            <IconPhone className="size-3.5" aria-hidden />
            {application.phone}
          </a>
        )}
      </div>
      {application.message && (
        <p className="whitespace-pre-wrap wrap-anywhere">{application.message}</p>
      )}
      <Files files={application.files} />
    </li>
  );
};

export const JobApplications = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  const applications = useQuery({
    ...orpc.mto.jobApplications.queryOptions({ input: { id: contentId } }),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });

  const items = applications.data?.items ?? [];

  return (
    <RecordRows
      loading={applications.isPending}
      error={applications.error}
      empty={
        applications.isSuccess &&
        items.length === 0 &&
        t('mto-no-applications', 'No applications yet')
      }
      icon={IconUsers}
      hint={t(
        'mto-applications-hint',
        'MTO’s members apply on its website once the job offer is published.',
      )}
    >
      {items.map((application) => (
        <ApplicationRow key={application.id} application={application} />
      ))}
    </RecordRows>
  );
};
