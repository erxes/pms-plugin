import { IconUserPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Skeleton } from 'erxes-ui';
import type { TRecordSectionProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Guest } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { addPmsStyles } from '~/lib/pluginStyles.ts';
import { ownOf, personalOf, notFound } from '@/guests/utils/guestProfile.ts';

addPmsStyles();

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
        label={t('ID number')}
        icon={FIELD_ICONS.document}
        name="documentNumber"
        defaultValue={guest.documentNumber}
      />
    </>
  );
};

const GuestForm = ({ guest }: { guest: Guest }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const update = useMutation(orpc.guest.update.mutationOptions(useAfterSave()));
  const personal = can('pms.guest.personal') && !guest.personalHidden;

  const save = (form: FormData) =>
    update.mutateAsync({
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
    </PanelForm>
  );
};

const AddAsGuest = ({ customerId }: { customerId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const create = useMutation(orpc.guest.create.mutationOptions(useAfterChange()));

  const manage = can('pms.guest.manage');

  return (
    <>
      <Blank
        icon={FIELD_ICONS.guests}
        title={t('Not a guest yet')}
        hint={t(
          'not-a-guest-hint',
          'A guest record keeps their ID, nationality and preferences for each stay.',
        )}
        action={
          manage && (
            <Button
              variant="secondary"
              size="sm"
              disabled={create.isPending}
              onClick={() => create.mutate({ customerId })}
            >
              <IconUserPlus />
              {t('Add as guest')}
            </Button>
          )
        }
      />
      <ErrorText error={create.error} />
    </>
  );
};

const Section = ({ customerId }: { customerId: string }) => {
  const guest = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId } }),
    retry: (count, error) => !notFound(error) && count < 3,
  });

  if (guest.data) {
    return (
      <>
        <RecordNotes subject={{ type: 'guest', id: customerId }} />
        <GuestForm key={String(guest.data.updatedAt)} guest={guest.data} />
      </>
    );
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
