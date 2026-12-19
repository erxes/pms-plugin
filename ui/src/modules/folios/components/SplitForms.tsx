import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowSwitch } from '~/components/Panel.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { GuestField } from '@/guests/GuestField.tsx';
import type { GuestPick } from '@/guests/types/picker.ts';
import { CHARGE_ROUTES } from '@/folios/constants/chargeRoutes.ts';

const routesOf = (form: FormData) =>
  CHARGE_ROUTES.filter(({ route }) => checked(form, `route-${route}`)).map(({ route }) => route);

const payerOf = (folio: FolioDetail): GuestPick =>
  folio.payerId ? { kind: 'existing', id: folio.payerId, name: folio.customerName ?? '' } : null;

/** The name, payer and routes of a split folio, as a form opens them or edits them. */
const SplitFields = ({
  folio,
  payer,
  setPayer,
}: {
  folio?: FolioDetail;
  payer: GuestPick;
  setPayer: (pick: GuestPick) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        defaultValue={folio?.name ?? ''}
        placeholder={t('split-folio-name', 'Company, Guest extras…')}
        required
      />
      <GuestField
        label={t('Payer')}
        value={payer}
        onChange={setPayer}
        existingOnly
        noneLabel={t('payer-none', 'The reservation’s customer')}
      />
      {CHARGE_ROUTES.map(({ route, label }) => (
        <RowSwitch
          key={route}
          label={t(label)}
          icon={FIELD_ICONS.category}
          hint={t('route-hint', 'New charges of this kind on the stay post here')}
          name={`route-${route}`}
          defaultChecked={folio?.routes.includes(route) ?? false}
        />
      ))}
    </>
  );
};

/** Opens another folio on `folio`'s stay. */
export const OpenSplitForm = ({ folio, done }: { folio: FolioDetail; done: () => void }) => {
  const { t } = useTranslation('pms');
  const [payer, setPayer] = useState<GuestPick>(null);
  const open = useMutation(orpc.folio.openSplit.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) =>
        open.mutate({
          id: folio.id,
          name: text(form, 'name'),
          payerId: payer?.kind === 'existing' ? payer.id : null,
          routes: routesOf(form),
        })
      }
      onCancel={done}
      pending={open.isPending}
      error={open.error}
      submit={t('Open folio')}
    >
      <SplitFields payer={payer} setPayer={setPayer} />
    </PanelForm>
  );
};

/** Renames a split folio, changes its payer or the charges routed to it. */
export const EditSplitForm = ({ folio, done }: { folio: FolioDetail; done: () => void }) => {
  const { t } = useTranslation('pms');
  const [payer, setPayer] = useState<GuestPick>(payerOf(folio));
  const update = useMutation(orpc.folio.updateSplit.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) =>
        update.mutate({
          id: folio.id,
          name: text(form, 'name'),
          payerId: payer?.kind === 'existing' ? payer.id : null,
          routes: routesOf(form),
        })
      }
      onCancel={done}
      pending={update.isPending}
      error={update.error}
      submit={t('Save')}
    >
      <SplitFields folio={folio} payer={payer} setPayer={setPayer} />
    </PanelForm>
  );
};
