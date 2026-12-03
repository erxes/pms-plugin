import { Checkbox, PanelFormRow, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowTime } from '~/components/DateRows.tsx';
import { RowSelect } from '~/components/Panel.tsx';
import type { Property } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { triOf, INHERIT } from '@/properties/utils/propertyValues.ts';
import { GUEST_DETAILS } from '@/settings/constants/formOptions.ts';
import { PolicySource } from './PolicySource.tsx';

const GuestDetails = ({ property }: { property: Property }) => {
  const { t } = useTranslation('pms');
  const [mode, setMode] = useState(property.requiredGuestDetails === null ? 'inherit' : 'own');
  const { values, sources } = property.policy;

  const names = {
    phone: t('Phone'),
    email: t('Email'),
    nationality: t('Nationality'),
    document: t('ID document'),
  };

  return (
    <>
      <RowSelect
        label={t('Needed before check-in')}
        icon={FIELD_ICONS.guests}
        name="guestDetailsMode"
        hint={
          <PolicySource
            source={sources.requiredGuestDetails}
            value={
              values.requiredGuestDetails.map((detail) => names[detail]).join(', ') || t('Nothing')
            }
          />
        }
        options={['inherit', 'own']}
        names={{ inherit: t('Workspace default'), own: t('This property') }}
        defaultValue={mode}
        onChange={setMode}
      />
      {mode === 'own' && (
        <PanelFormRow label={t('Guests')} icon={FIELD_ICONS.guests}>
          <span className="flex flex-wrap gap-3 text-xs">
            {GUEST_DETAILS.map((detail) => (
              <label key={detail} className="flex items-center gap-1">
                <Checkbox
                  name="requiredGuestDetails"
                  value={detail}
                  defaultChecked={values.requiredGuestDetails.includes(detail)}
                />
                {names[detail]}
              </label>
            ))}
          </span>
        </PanelFormRow>
      )}
    </>
  );
};

export const PropertyOperations = ({ property }: { property: Property }) => {
  const { t } = useTranslation('pms');
  const { values, sources } = property.policy;

  return (
    <PanelSection title={t('Operations')} nested>
      <RowTime
        label={t('Day closes at')}
        unsetLabel={t('Workspace default')}
        latest="12:00"
        hint={<PolicySource source={sources.dayClosesAt} value={values.dayClosesAt} />}
        icon={FIELD_ICONS.time}
        name="dayClosesAt"
        defaultValue={property.dayClosesAt ?? ''}
      />
      <RowSelect
        label={t('Mark no-shows when the day closes')}
        hint={
          <PolicySource source={sources.autoNoShow} value={t(values.autoNoShow ? 'Yes' : 'No')} />
        }
        icon={FIELD_ICONS.guests}
        name="autoNoShow"
        options={INHERIT}
        names={{ inherit: t('Workspace default'), yes: t('Yes'), no: t('No') }}
        defaultValue={triOf(property.autoNoShow)}
      />
      <GuestDetails property={property} />
    </PanelSection>
  );
};
