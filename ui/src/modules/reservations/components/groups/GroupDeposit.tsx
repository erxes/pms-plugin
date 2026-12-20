import { useMutation } from '@tanstack/react-query';
import { Button, Collapsible, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, PanelForm } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { usePaymentMethods } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { RecordPaymentForm } from '@/folios/components/PaymentForms.tsx';
import { Hint } from '@/reservations/components/Terms.tsx';
import { groupDepositActions } from '@/reservations/utils/groupDeposit.ts';

type Group = Inputs['reservation']['getGroup'];

type Data = Outputs['reservation']['getGroup'];

type Deposit = Data['deposit'];

const Calculation = ({ deposit }: { deposit: Deposit }) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const { currency } = deposit;

  return (
    <Collapsible>
      <Collapsible.Trigger render={<Button variant="ghost" size="sm" />}>
        <Collapsible.TriggerIcon aria-hidden />
        {t('How it is calculated')}
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-sm">
          <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
            {deposit.shares.map((share) => (
              <li key={share.reservationId}>
                {share.number} · {share.roomTypeName} · {share.ratePlanName} ·{' '}
                <Money amount={share.total} currency={currency} /> →{' '}
                <Money amount={share.deposit} currency={currency} />
              </li>
            ))}
          </ul>
          <span className="font-semibold">
            {t('group-deposit-calculated', 'Calculated: {{amount}}', {
              amount: money(deposit.calculated, currency),
            })}
          </span>
          {deposit.required !== deposit.calculated && (
            <span className="text-xs text-muted-foreground">
              {t('group-deposit-differs', 'The required amount was set by hand.')}
            </span>
          )}
        </div>
      </Collapsible.Panel>
    </Collapsible>
  );
};

const Figures = ({ deposit, required }: { deposit: Deposit; required: number }) => {
  const { t } = useTranslation('pms');
  const { currency } = deposit;

  return (
    <>
      <DetailRow label={t('Deposit required')} icon={FIELD_ICONS.amount}>
        <Money amount={required} currency={currency} />
      </DetailRow>
      <DetailRow label={t('Deposit received')} icon={FIELD_ICONS.amount}>
        <Money amount={deposit.received} currency={currency} />
        <span className="text-xs text-muted-foreground">
          {t(
            'group-deposit-received-hint',
            'Every payment on the master folio, room charges paid after check-in included',
          )}
        </span>
      </DetailRow>
      <DetailRow label={t('Deposit remaining')} icon={FIELD_ICONS.amount}>
        <Money amount={deposit.remaining} currency={currency} />
      </DetailRow>
      <Calculation deposit={deposit} />
    </>
  );
};

/** Sets, changes or removes the requirement; the API's refusal shows in the form. */
const RequirementForm = ({
  group,
  deposit,
  done,
}: {
  group: Group;
  deposit: Deposit;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const save = useMutation(orpc.reservation.setGroupDeposit.mutationOptions(useAfterSave(done)));
  const { currency } = deposit;
  const shown = deposit.required ?? deposit.calculated;

  return (
    <PanelForm
      save={(form) =>
        save.mutateAsync({ ...group, required: fromAmountInput(text(form, 'required'), currency) })
      }
      changed={deposit.required === null && shown > 0}
      onCancel={done}
      pending={save.isPending}
      error={save.error}
      next={
        deposit.folioId === null
          ? t(
              'group-deposit-opens-master',
              'This opens a master folio. Room charges for the group go to it at check-in.',
            )
          : undefined
      }
    >
      <RowAmount
        label={t('Deposit required')}
        currency={currency}
        range="positive"
        name="required"
        required
        defaultValue={shown > 0 ? toAmountInput(shown, currency) : ''}
        hint={t('group-deposit-calculated', 'Calculated: {{amount}}', {
          amount: money(deposit.calculated, currency),
        })}
      />
      {deposit.required !== null && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={save.isPending}
          onClick={() => save.mutate({ ...group, required: null })}
        >
          {t('Remove requirement')}
        </Button>
      )}
    </PanelForm>
  );
};

/** Clears the requirement of a group with no room left to take a deposit; a refusal is a toast. */
const RemoveRequirement = ({ group }: { group: Group }) => {
  const { t } = useTranslation('pms');
  const remove = useMutation(orpc.reservation.setGroupDeposit.mutationOptions(useAfterChange()));

  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={remove.isPending}
      onClick={() => remove.mutate({ ...group, required: null })}
    >
      {t('Remove requirement')}
    </Button>
  );
};

/** The group's deposit: required · received · remaining, and recording a payment against it. */
export const GroupDeposit = ({ group, data }: { group: Group; data: Data }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { recorded } = usePaymentMethods(group.propertyId);
  const [form, setForm] = useState<'record' | 'requirement' | null>(null);
  const { deposit, masterFolio } = data;

  const actions = groupDepositActions(
    {
      required: deposit.required,
      master: masterFolio,
      rooms: data.rooms,
      requireBlocked: deposit.requireBlocked,
    },
    {
      manage: can('pms.reservation.manage'),
      pay: can('pms.payment.manage') && can('pms.folio.view') && recorded.length > 0,
    },
  );

  const done = () => setForm(null);

  if (form === 'requirement')
    return <RequirementForm group={group} deposit={deposit} done={done} />;

  if (form === 'record' && masterFolio)
    return (
      <RecordPaymentForm
        folio={{ ...masterFolio, propertyId: group.propertyId }}
        depositOwed={deposit.remaining}
        done={done}
      />
    );

  return (
    <>
      {deposit.required === null ? (
        <p className="px-2 py-1 text-sm text-muted-foreground">{t('No group deposit required')}</p>
      ) : (
        <Figures deposit={deposit} required={deposit.required} />
      )}
      {actions.closed && (
        <Hint>
          {t(
            'group-deposit-folio-closed',
            'The master folio is closed, so no deposit can be recorded on it.',
          )}
        </Hint>
      )}
      {actions.blocked === 'checked_in' && (
        <Hint>
          {t('error-GROUP_CHECKED_IN', 'Rooms of this group have checked in on their own folios')}
        </Hint>
      )}
      {actions.blocked === 'room_folio_paid' && (
        <Hint>
          {t(
            'error-ROOM_FOLIO_PAID',
            'Rooms of this group already hold payments on their own folios',
          )}
        </Hint>
      )}
      <div className="flex flex-wrap gap-2 py-2">
        {actions.record && (
          <Button size="sm" onClick={() => setForm('record')}>
            {t('Record deposit')}
          </Button>
        )}
        {(actions.edit || actions.require) && (
          <Button size="sm" variant="secondary" onClick={() => setForm('requirement')}>
            {actions.edit ? t('Edit requirement') : t('Require group deposit')}
          </Button>
        )}
        {actions.remove && !actions.edit && <RemoveRequirement group={group} />}
      </div>
    </>
  );
};
