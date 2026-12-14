import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { toastError } from '~/lib/errors.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { MtoJob } from '@/mto/hooks/useMtoJobs.ts';
import { JobFields, jobOf, OfferFields, offerOf, salaryUpsideDown } from './JobFields.tsx';

export const ChangeJob = ({ job }: { job: MtoJob }) => {
  const { t } = useTranslation('pms');
  const update = useMutation(orpc.mto.updateJob.mutationOptions(useAfterSave()));

  const save = (form: FormData) => {
    const values = jobOf(form);

    if (salaryUpsideDown(values)) {
      toastError(t('mto-job-salary-order', 'Salary from must not be more than salary to.'));

      return undefined;
    }

    return update.mutateAsync({ id: job.id, ...values });
  };

  return (
    <PanelForm save={save} pending={update.isPending} error={update.error}>
      <JobFields job={job} />
    </PanelForm>
  );
};

export const JobNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');

  const create = useMutation(
    orpc.mto.createJob.mutationOptions(useAfterSave((made: { id: string }) => onCreated(made.id))),
  );

  return (
    <PanelForm
      save={(form) => create.mutate({ ...offerOf(form), status: 'draft' })}
      onCancel={onCancel}
      pending={create.isPending}
      error={create.error}
      submit={t('Create job offer')}
      next={t(
        'mto-job-next',
        'It stays a draft: add the details, then publish it to show it on MTO’s website.',
      )}
    >
      <OfferFields />
    </PanelForm>
  );
};
