import { ORPCError } from '@orpc/client';
import { IconUserPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Skeleton, type TRecordSectionProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '../components/Page.tsx';
import { PanelForm, RowInput, RowTextarea } from '../components/Panel.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Guest } from '../lib/api.ts';
import { FIELD_ICONS } from '../lib/fieldIcons.ts';
import { optional, text } from '../lib/form.ts';
import { isoDay } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { addPmsStyles } from '../lib/pluginStyles.ts';

addPmsStyles();

const notFound = (error: unknown) => error instanceof ORPCError && error.code === 'NOT_FOUND';

const ownOf = (form: FormData) => ({
  nationality: text(form, 'nationality'),
  preferences: text(form, 'preferences'),
  notes: text(form, 'notes'),
});

const personalOf = (form: FormData) => ({
  documentType: text(form, 'documentType'),
  documentNumber: text(form, 'documentNumber'),
  birthDate: optional(form, 'birthDate'),
});

const Personal = ({ guest }: { guest: Guest }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Document type')}
        icon={FIELD_ICONS.document}
        name="documentType"
        defaultValue={guest.documentType}
      />
      <RowInput
        label={t('Document number')}
        icon={FIELD_ICONS.document}
        name="documentNumber"
        defaultValue={guest.documentNumber}
      />
      <RowInput
        label={t('Birth date')}
        icon={FIELD_ICONS.date}
        name="birthDate"
        type="date"
        max={isoDay()}
        defaultValue={guest.birthDate ?? ''}
      />
    </>
  );
};

const GuestForm = ({ guest }: { guest: Guest }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const update = useMutation(orpc.guest.update.mutationOptions(useAfterChange()));
  const personal = can('pms.guest.personal') && !guest.personalHidden;

  const save = (form: FormData) =>
    update.mutate({
      customerId: guest.customerId,
      ...ownOf(form),
      ...(personal ? personalOf(form) : {}),
    });

  return (
    <PanelForm
      save={save}
      pending={update.isPending}
      error={update.error}
      readOnly={!can('pms.guest.manage')}
    >
      <RowInput
        label={t('Nationality')}
        icon={FIELD_ICONS.country}
        name="nationality"
        defaultValue={guest.nationality}
      />
      {personal && <Personal guest={guest} />}
      <RowTextarea
        label={t('Preferences')}
        icon={FIELD_ICONS.description}
        name="preferences"
        rows={2}
        defaultValue={guest.preferences}
      />
      <RowTextarea
        label={t('Notes')}
        icon={FIELD_ICONS.note}
        name="notes"
        rows={2}
        defaultValue={guest.notes}
      />
    </PanelForm>
  );
};

const AddAsGuest = ({ customerId }: { customerId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const create = useMutation(orpc.guest.create.mutationOptions(useAfterChange()));

  if (!can('pms.guest.manage')) {
    return <p className="px-2 py-1 text-xs text-muted-foreground">{t('Not a guest yet')}</p>;
  }

  return (
    <div className="flex flex-col items-start gap-1 p-2">
      <Button
        variant="outline"
        size="sm"
        disabled={create.isPending}
        onClick={() => create.mutate({ customerId })}
      >
        <IconUserPlus />
        {t('Add as guest')}
      </Button>
      <ErrorText error={create.error} />
    </div>
  );
};

const Section = ({ customerId }: { customerId: string }) => {
  const guest = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId } }),
    retry: (count, error) => !notFound(error) && count < 3,
  });

  if (guest.data) {
    return <GuestForm key={String(guest.data.updatedAt)} guest={guest.data} />;
  }

  if (notFound(guest.error)) return <AddAsGuest customerId={customerId} />;

  if (guest.error) return <ErrorText error={guest.error} />;

  return <Skeleton className="mx-2 h-8" />;
};

export const GuestSection = ({ contentId }: TRecordSectionProps) => {
  const { can, loading } = useAccess();

  if (loading || !can('pms.guest.view')) return null;

  return <Section customerId={contentId} />;
};
