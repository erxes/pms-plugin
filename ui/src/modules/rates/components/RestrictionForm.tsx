import { IconBan, IconBroadcast, IconDoorEnter, IconDoorExit } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowRange } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSelect, RowSwitch } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { WeekdaysRow } from '@/rates/components/WeekdaysRow.tsx';
import { NONE, RESTRICTION_SCOPES } from '@/rates/constants/rateOptions.ts';
import { useRestrictionChoices } from '@/rates/hooks/useRestrictionChoices.ts';
import { useRestrictionText } from '@/rates/hooks/useRestrictionText.ts';
import type { Restriction } from '@/rates/types/restriction.ts';
import { restrictionFieldsOf } from '@/rates/utils/restrictionFields.ts';
import { rulesOf } from '@/rates/utils/restrictionRules.ts';

/** The longest stay a rule can name, as the API allows. */
const MAX_NIGHTS = 365;

const Rules = ({ restriction }: { restriction?: Restriction }) => {
  const { t } = useTranslation('pms');

  const stay = {
    icon: FIELD_ICONS.nights,
    type: 'number',
    min: 1,
    max: MAX_NIGHTS,
    step: 1,
    unit: t('nights'),
  };

  return (
    <PanelSection nested title={t('Restricts')}>
      <RowSwitch
        label={t('Stop sell')}
        icon={IconBan}
        hint={t('stop-sell-hint', 'No stay can include these nights')}
        name="stopSell"
        defaultChecked={restriction?.stopSell}
      />
      <RowSwitch
        label={t('Closed to arrival')}
        icon={IconDoorEnter}
        hint={t('closed-to-arrival-hint', 'No stay can start on these days')}
        name="closedToArrival"
        defaultChecked={restriction?.closedToArrival}
      />
      <RowSwitch
        label={t('Closed to departure')}
        icon={IconDoorExit}
        hint={t('closed-to-departure-hint', 'No stay can end on these days')}
        name="closedToDeparture"
        defaultChecked={restriction?.closedToDeparture}
      />
      <RowInput
        {...stay}
        label={t('Min stay')}
        name="minStay"
        hint={t('restriction-stay-hint', 'For stays that arrive on these days. Empty: no limit')}
        defaultValue={restriction?.minStay ?? ''}
      />
      <RowInput
        {...stay}
        label={t('Max stay')}
        name="maxStay"
        defaultValue={restriction?.maxStay ?? ''}
      />
    </PanelSection>
  );
};

const namesOf = (items: { id: string; name: string }[], all: string) => ({
  [NONE]: all,
  ...Object.fromEntries(items.map((item) => [item.id, item.name])),
});

const Targets = ({
  restriction,
  propertyId,
}: {
  restriction?: Restriction;
  propertyId: string;
}) => {
  const { t } = useTranslation('pms');
  const { scopes } = useRestrictionText();
  const { roomTypes, ratePlans, loading } = useRestrictionChoices(propertyId);

  return (
    <>
      <RowSelect
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name="roomTypeId"
        loading={loading}
        options={[NONE, ...roomTypes.map((type) => type.id)]}
        names={namesOf(roomTypes, t('All room types'))}
        defaultValue={restriction?.roomTypeId ?? NONE}
      />
      <RowSelect
        label={t('Rate plan')}
        icon={FIELD_ICONS.ratePlan}
        name="ratePlanId"
        loading={loading}
        options={[NONE, ...ratePlans.map((plan) => plan.id)]}
        names={namesOf(ratePlans, t('All rate plans'))}
        defaultValue={restriction?.ratePlanId ?? NONE}
      />
      <RowSelect
        label={t('Applies to')}
        icon={IconBroadcast}
        name="appliesTo"
        hint={t(
          'restriction-scope-hint',
          'All bookings: the front desk, the website and channels. Channel bookings only: online travel sites such as Trip.com',
        )}
        options={RESTRICTION_SCOPES}
        names={scopes}
        defaultValue={restriction?.appliesTo ?? 'everywhere'}
      />
    </>
  );
};

export const RestrictionForm = ({
  restriction,
  propertyId,
  readOnly,
  done,
  onCancel,
}: {
  restriction?: Restriction;
  propertyId: string;
  readOnly?: boolean;
  done?: (restriction: Restriction) => void;
  onCancel?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [empty, setEmpty] = useState(false);
  const after = useAfterSave(done);
  const create = useMutation(orpc.restriction.create.mutationOptions(after));
  const update = useMutation(orpc.restriction.update.mutationOptions(after));
  const mutation = restriction ? update : create;

  const save = (form: FormData) => {
    const fields = restrictionFieldsOf(form);
    const refuses = rulesOf(fields).length > 0;

    setEmpty(!refuses);

    if (!refuses) return;

    if (restriction) return update.mutateAsync({ id: restriction.id, ...fields });

    return create.mutateAsync({ propertyId, ...fields });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      readOnly={readOnly}
      pending={mutation.isPending}
      error={
        empty
          ? { message: t('restricts-nothing', 'Turn on a rule or set a stay length') }
          : mutation.error
      }
    >
      <RowRange
        label={t('Dates')}
        icon={FIELD_ICONS.date}
        names={['dateFrom', 'dateTo']}
        required
        hint={t('restriction-dates-hint', 'Both days included')}
        defaultValue={{ from: restriction?.dateFrom ?? '', to: restriction?.dateTo ?? '' }}
      />
      <WeekdaysRow days={restriction?.daysOfWeek} />
      <Rules restriction={restriction} />
      <Targets restriction={restriction} propertyId={propertyId} />
    </PanelForm>
  );
};
