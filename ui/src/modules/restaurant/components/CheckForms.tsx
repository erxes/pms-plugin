import { ApprovalNeeded, useAttempt } from '@/approvals/components/ApprovalNeeded.tsx';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { PickerField } from '~/components/PickerField.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optionalInt, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useWorkplace } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { StayList } from '@/services/components/orders/StayList.tsx';
import type { InHouse } from '@/services/types/orders.ts';
import { stayName } from '@/services/utils/serviceOrder.ts';
import { useTables, useRefreshChangedPrice } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckRecord } from '@/restaurant/types.ts';

const NO_TABLE = 'none';

/** The outlet's tables to seat a check at, and how many sit there. */
const TableRows = ({
  outletId,
  check,
  loadingOutlet = false,
}: {
  outletId: string;
  check?: CheckRecord;
  loadingOutlet?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const tables = useTables(outletId);
  const choices = tables.data ?? [];

  return (
    <>
      <RowSelect
        key={outletId}
        label={t('Table')}
        icon={FIELD_ICONS.name}
        name="tableId"
        options={[NO_TABLE, ...choices.map((table) => table.id)]}
        names={{
          [NO_TABLE]: t('Without a table'),
          ...Object.fromEntries(
            choices.map((table) => [table.id, `${table.name} · ${table.hallName}`]),
          ),
        }}
        defaultValue={check?.tableId ?? NO_TABLE}
        loading={loadingOutlet || (Boolean(outletId) && tables.isPending)}
      />
      <RowInput
        label={t('Covers')}
        icon={FIELD_ICONS.guests}
        name="covers"
        type="number"
        min={1}
        max={500}
        hint={t('covers-hint', 'How many people sit at the table')}
        defaultValue={check?.covers ?? undefined}
      />
    </>
  );
};

const tableOf = (form: FormData) => {
  const picked = text(form, 'tableId');

  return picked && picked !== NO_TABLE ? picked : null;
};

/** A check opens at one of the sidebar property's outlets. */
export const CheckNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const workplace = useWorkplace();
  const { propertyId } = workplace;

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({
      input: propertyId ? { propertyId, active: true } : skipToken,
    }),
  );

  const open = useMutation(
    orpc.check.open.mutationOptions(useAfterSave((check) => onCreated(check.id))),
  );

  const choices = outlets.data ?? [];
  const [outletId, setOutletId] = useState('');
  const picked = outletId || (choices.length === 1 ? (choices[0]?.id ?? '') : '');

  return (
    <PanelForm
      save={(form) =>
        open.mutate({
          outletId: text(form, 'outletId'),
          tableId: tableOf(form),
          covers: optionalInt(form, 'covers'),
        })
      }
      onCancel={onCancel}
      pending={open.isPending}
      error={open.error ?? outlets.error ?? workplace.error}
      submit={t('Open a check')}
      next={t(
        'check-next',
        'Add dishes and drinks from the menu, then charge the check to a room or bill it.',
      )}
    >
      <RowSelect
        label={t('Outlet')}
        icon={FIELD_ICONS.property}
        name="outletId"
        options={choices.map((outlet) => outlet.id)}
        names={Object.fromEntries(choices.map((outlet) => [outlet.id, outlet.name]))}
        defaultValue={choices.length === 1 ? choices[0]?.id : undefined}
        hint={
          outlets.data && !choices.length
            ? t('no-outlets-hint-short', 'Add a restaurant or bar in Outlets first')
            : undefined
        }
        loading={outlets.isLoading}
        required
        onChange={setOutletId}
      />
      <TableRows outletId={picked} loadingOutlet={outlets.isPending} />
    </PanelForm>
  );
};

export const CheckEditForm = ({ check, done }: { check: CheckRecord; done: () => void }) => {
  const update = useMutation(orpc.check.update.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) =>
        update.mutateAsync({
          id: check.id,
          tableId: tableOf(form),
          covers: optionalInt(form, 'covers'),
        })
      }
      onCancel={done}
      pending={update.isPending}
      error={update.error}
    >
      <TableRows outletId={check.outletId} check={check} />
    </PanelForm>
  );
};

export const ChargeToRoomForm = ({ check, done }: { check: CheckRecord; done: () => void }) => {
  const { t } = useTranslation('pms');
  const [stay, setStay] = useState<InHouse>();
  const [asked, setAsked] = useState(false);

  const charge = useMutation(
    orpc.check.chargeToRoom.mutationOptions({
      ...useAfterSave(done),
      ...useRefreshChangedPrice(),
    }),
  );

  const missing = asked && !stay ? { message: t('Pick a guest in the house') } : null;

  return (
    <PanelForm
      save={() => {
        setAsked(true);

        if (stay) charge.mutate({ id: check.id, reservationId: stay.id, expectedDue: check.due });
      }}
      onCancel={done}
      pending={charge.isPending}
      error={charge.error ?? missing}
      submit={t('Charge to room')}
      next={t(
        'charge-to-room-next',
        'Each line goes on the guest’s own folio, not the group’s, and is paid at check-out. The desk can move it.',
      )}
    >
      <PickerField
        label={t('Guest')}
        icon={FIELD_ICONS.customer}
        shown={stay ? stayName(stay) : ''}
        placeholder={t('Pick a guest in the house')}
      >
        {(close) => (
          <StayList
            checkAt={check.propertyId}
            value={stay}
            onPick={(picked) => {
              setStay(picked);
              close();
            }}
          />
        )}
      </PickerField>
    </PanelForm>
  );
};

export const VoidCheckForm = ({ check, done }: { check: CheckRecord; done: () => void }) => {
  const { t } = useTranslation('pms');
  const voidCheck = useMutation(orpc.check.void.mutationOptions(useAfterSave(done)));
  const { attempt, tried } = useAttempt();

  const save = (form: FormData) => {
    const reason = text(form, 'reason');

    tried({ type: 'check.void', checkId: check.id }, reason);
    voidCheck.mutate({ id: check.id, reason });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={voidCheck.isPending}
      error={voidCheck.error}
      submit={t('Void check')}
    >
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
      <ApprovalNeeded
        error={voidCheck.error}
        attempt={attempt}
        propertyId={check.propertyId}
        done={done}
      />
    </PanelForm>
  );
};
