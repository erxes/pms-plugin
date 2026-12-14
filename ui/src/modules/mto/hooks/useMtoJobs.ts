import { IconTrash, IconWorldOff, IconWorldUpload } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast, useConfirm, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { PanelAction } from '~/components/Actions.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

export type MtoJob = Outputs['mto']['jobs']['items'][number];

export const EMPLOYMENT_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'temporary',
] as const satisfies NonNullable<Inputs['mto']['createJob']['employmentType']>[];

export const useMtoJobs = () => useQuery({ ...orpc.mto.jobs.queryOptions(), retry: false });

export const useMtoJob = (id: string) =>
  useQuery({
    ...orpc.mto.jobs.queryOptions(),
    retry: false,
    select: (jobs) => jobs.items.find((job) => job.id === id) ?? null,
  });

export const useJobActions = (job: MtoJob | null | undefined): PanelAction[] => {
  const { t } = useTranslation('pms');
  const panel = useRecordPanel();
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();

  const update = useMutation(
    orpc.mto.updateJob.mutationOptions(
      useAfterChange((changed: Pick<MtoJob, 'status'>) =>
        toast({
          variant: 'success',
          title:
            changed.status === 'published'
              ? t('mto-job-published', 'Published on MTO’s website')
              : t('mto-job-unpublished', 'Taken off MTO’s website'),
        }),
      ),
    ),
  );

  const remove = useMutation(
    orpc.mto.removeJob.mutationOptions(useAfterChange(() => panel?.dismiss())),
  );

  if (!job) return [];

  const published = job.status === 'published';

  return [
    {
      label: t('Publish'),
      icon: IconWorldUpload,
      hidden: published,
      onClick: () => update.mutate({ id: job.id, status: 'published' }),
    },
    {
      label: t('Unpublish'),
      icon: IconWorldOff,
      hidden: !published,
      onClick: () => update.mutate({ id: job.id, status: 'draft' }),
    },
    {
      label: t('Delete'),
      icon: IconTrash,
      destructive: true,
      onClick: () =>
        void confirm({
          message: t(
            'mto-job-delete',
            'Delete the job offer {{title}}? MTO takes it off its website, with its applications.',
            { title: job.title },
          ),
          options: labels,
        }).then(() => remove.mutate({ id: job.id })),
    },
  ];
};
