import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowTime } from '~/components/DateRows.tsx';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Rules } from '@/properties/types/form.ts';
import { INHERIT, triOf } from '@/properties/utils/propertyValues.ts';
import { PolicySource } from './PolicySource.tsx';

const useInherit = () => {
  const { t } = useTranslation('pms');

  return {
    inherit: { inherit: t('Workspace default'), yes: t('Yes'), no: t('No') },
    yesNo: (value: boolean) => (value ? t('Yes') : t('No')),
  };
};

const TaxRules = ({ property }: { property: Rules }) => {
  const { t } = useTranslation('pms');
  const { values, sources } = property.policy;
  const { inherit, yesNo } = useInherit();

  return (
    <>
      <RowInput
        label={t('Tax')}
        unit="%"
        hint={<PolicySource source={sources.taxPercent} value={`${values.taxPercent}%`} />}
        icon={FIELD_ICONS.percent}
        name="taxPercent"
        type="number"
        min={0}
        max={100}
        step="0.01"
        defaultValue={property.taxPercent ?? ''}
      />
      <RowSelect
        label={t('Tax included')}
        hint={<PolicySource source={sources.taxIncluded} value={yesNo(values.taxIncluded)} />}
        icon={FIELD_ICONS.percent}
        name="taxIncluded"
        options={INHERIT}
        names={inherit}
        defaultValue={triOf(property.taxIncluded)}
      />
    </>
  );
};

export const PropertyRules = ({ property }: { property: Rules }) => {
  const { t } = useTranslation('pms');
  const { values, sources } = property.policy;
  const { inherit, yesNo } = useInherit();
  const workspace = inherit.inherit;

  return (
    <PanelSection title={t('Rules')} nested>
      <p className="text-xs text-muted-foreground">
        {t('rules-hint', 'Clear a field or choose Workspace default to follow Settings.')}
      </p>
      <RowTime
        label={t('Check-in')}
        unsetLabel={workspace}
        hint={<PolicySource source={sources.checkInTime} value={values.checkInTime} />}
        icon={FIELD_ICONS.time}
        name="checkInTime"
        defaultValue={property.checkInTime ?? ''}
      />
      <RowTime
        label={t('Check-out')}
        unsetLabel={workspace}
        hint={<PolicySource source={sources.checkOutTime} value={values.checkOutTime} />}
        icon={FIELD_ICONS.time}
        name="checkOutTime"
        defaultValue={property.checkOutTime ?? ''}
      />
      <RowInput
        label={t('Hold for')}
        unit={t('min')}
        hint={
          <PolicySource
            source={sources.holdMinutes}
            value={`${values.holdMinutes} ${t('min')}`}
            hint={t('hold-hint', 'How long an unconfirmed booking keeps its room')}
          />
        }
        icon={FIELD_ICONS.time}
        name="holdMinutes"
        type="number"
        min={1}
        defaultValue={property.holdMinutes ?? ''}
      />
      <TaxRules property={property} />
      <RowSelect
        label={t('Inspection')}
        hint={
          <PolicySource
            source={sources.requireInspection}
            value={yesNo(values.requireInspection)}
            hint={t('inspection-hint', 'A supervisor checks each cleaned room')}
          />
        }
        icon={FIELD_ICONS.amenities}
        name="requireInspection"
        options={INHERIT}
        names={inherit}
        defaultValue={triOf(property.requireInspection)}
      />
    </PanelSection>
  );
};
