import { IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import type { TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText, Money } from '~/components/Cells.tsx';
import { ActionsMenu } from '~/components/Actions.tsx';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { Note, RecordRows } from '~/components/RecordRows.tsx';
import { LineRow } from '~/components/LineRow.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Rate, RoomType } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RateForm } from './RateForm.tsx';
import { useWeekdayName } from '@/rates/hooks/useWeekdayName.ts';
import type { Plan } from '@/rates/types/plan.ts';
import { useRatePlan } from '@/rates/hooks/useRatePlan.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { TabBody } from '~/components/TabBody.tsx';
import { adjusted } from '@/rates/utils/rateFields.ts';

const Season = ({ rate }: { rate: Rate }) => {
  const { t } = useTranslation('pms');
  const nameOf = useWeekdayName();
  const days = rate.daysOfWeek?.map(nameOf).join(', ');

  return (
    <>
      {rate.dateFrom || rate.dateTo ? (
        <>
          <DayText value={rate.dateFrom} /> – <DayText value={rate.dateTo} />
        </>
      ) : (
        t('All year')
      )}
      {days && ` · ${days}`}
    </>
  );
};

/** A derived plan's extras are adjusted as its nights are: `adjust` is its percent. */
const Extras = ({
  rate,
  currency,
  adjust,
}: {
  rate: Rate;
  currency: string;
  adjust: number | null;
}) => {
  const { t } = useTranslation('pms');
  const shown = (amount: number) => (adjust === null ? amount : adjusted(amount, adjust));

  return (
    <>
      {`${t('Extra adult')} `}
      <Money amount={shown(rate.extraAdult)} currency={currency} />
      {` · ${t('Extra child')} `}
      <Money amount={shown(rate.extraChild)} currency={currency} />
    </>
  );
};

const RateActions = ({ rate, onEdit }: { rate: Rate; onEdit: () => void }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const remove = useMutation(orpc.rate.remove.mutationOptions(useAfterChange()));

  return (
    <ActionsMenu
      label={t('Price actions')}
      actions={[
        { label: t('Edit price'), icon: IconPencil, onClick: onEdit },
        {
          label: t('Remove price'),
          icon: IconTrash,
          destructive: true,
          hidden: remove.isPending,
          onClick: () =>
            void confirm({ message: t('Remove this price?'), options: confirmLabels }).then(() =>
              remove.mutate({ id: rate.id }),
            ),
        },
      ]}
    />
  );
};

const ParentNote = ({ parentId, adjust }: { parentId: string; adjust: number }) => {
  const { t } = useTranslation('pms');
  const parent = useRatePlan(parentId);

  return (
    <Note>
      {t('derived-from', 'From {{parent}}, {{adjust}}%', {
        parent: parent.data?.name ?? '',
        adjust: adjust > 0 ? `+${adjust}` : adjust,
      })}
    </Note>
  );
};

const Prices = ({
  plan,
  currency,
  roomTypes,
}: {
  plan: Plan;
  currency: string;
  roomTypes: RoomType[];
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [editing, setEditing] = useState<Rate | 'new' | null>(null);
  const input = { ratePlanId: plan.parentId ?? plan.id };
  const rates = useQuery(orpc.rate.list.queryOptions({ input }));
  const manage = !plan.parentId && can('pms.rate.manage');
  const names = new Map(roomTypes.map((type) => [type.id, type.name]));
  const items = rates.data?.items ?? [];

  if (editing) {
    return (
      <TabBody>
        <DetailSection title={editing === 'new' ? t('New price') : t('Edit price')}>
          <RateForm
            ratePlanId={plan.id}
            rate={editing === 'new' ? undefined : editing}
            roomTypes={roomTypes}
            currency={currency}
            done={() => setEditing(null)}
          />
        </DetailSection>
      </TabBody>
    );
  }

  return (
    <TabBody>
      {plan.parentId && <ParentNote parentId={plan.parentId} adjust={plan.adjustPercent} />}
      <RecordRows
        loading={rates.isPending}
        error={rates.error}
        empty={!items.length && t('No prices yet')}
        icon={FIELD_ICONS.ratePlan}
        hint={
          plan.parentId
            ? t('no-parent-prices-hint', 'This plan follows its parent, which has no prices yet.')
            : t('no-prices-hint', 'Set what each room type costs, by season if it changes.')
        }
      >
        {items.map((rate) => (
          <LineRow
            key={rate.id}
            name={names.get(rate.roomTypeId) ?? ''}
            amount={
              <Money
                amount={plan.parentId ? adjusted(rate.amount, plan.adjustPercent) : rate.amount}
                currency={currency}
              />
            }
            detail={<Season rate={rate} />}
            date={
              <Extras
                rate={rate}
                currency={currency}
                adjust={plan.parentId ? plan.adjustPercent : null}
              />
            }
            actions={manage && <RateActions rate={rate} onEdit={() => setEditing(rate)} />}
          />
        ))}
      </RecordRows>
      {manage && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setEditing('new')}>
          <IconPlus />
          {t('Add price')}
        </Button>
      )}
    </TabBody>
  );
};

const PlanPrices = ({ plan }: { plan: Plan }) => {
  const input = { propertyId: plan.propertyId };
  const property = useQuery(orpc.property.get.queryOptions({ input: { id: plan.propertyId } }));
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input }));

  return (
    <Loaded query={property}>
      {(loaded) => (
        <Prices plan={plan} currency={loaded.currency} roomTypes={roomTypes.data?.items ?? []} />
      )}
    </Loaded>
  );
};

export const RatePlanPrices = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useRatePlan(contentId)}>{(plan) => <PlanPrices plan={plan} />}</Loaded>
);
