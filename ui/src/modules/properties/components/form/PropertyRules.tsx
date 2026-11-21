import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowTime } from '~/components/DateRows.tsx';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Rules } from '@/properties/types/form.ts';
import { INHERIT, triOf } from '@/properties/utils/propertyValues.ts';

export const PropertyRules = ({ property }: { property: Rules }) => {
  const { t } = useTranslation('pms');
  const settings = t('As in settings');
  const inherit = { inherit: settings, yes: t('Yes'), no: t('No') };

  return (
    <PanelSection title={t('Rules')} nested>
      <p className="text-xs text-muted-foreground">
        {t('rules-hint', 'Empty fields follow Settings.')}
      </p>
      <RowTime
        label={t('Check-in')}
        unsetLabel={settings}
        icon={FIELD_ICONS.time}
        name="checkInTime"
        defaultValue={property.checkInTime ?? ''}
      />
      <RowTime
        label={t('Check-out')}
        unsetLabel={settings}
        icon={FIELD_ICONS.time}
        name="checkOutTime"
        defaultValue={property.checkOutTime ?? ''}
      />
      <RowInput
        label={t('Hold for')}
        unit={t('min')}
        hint={t('hold-hint', 'How long an unconfirmed booking keeps its room')}
        icon={FIELD_ICONS.time}
        name="holdMinutes"
        type="number"
        min={1}
        defaultValue={property.holdMinutes ?? ''}
      />
      <RowInput
        label={t('Tax')}
        unit="%"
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
        icon={FIELD_ICONS.percent}
        name="taxIncluded"
        options={INHERIT}
        names={inherit}
        defaultValue={triOf(property.taxIncluded)}
      />
      <RowSelect
        label={t('Inspection')}
        hint={t('inspection-hint', 'A supervisor checks each cleaned room')}
        icon={FIELD_ICONS.amenities}
        name="requireInspection"
        options={INHERIT}
        names={inherit}
        defaultValue={triOf(property.requireInspection)}
      />
    </PanelSection>
  );
};
