import { contactQueries, contactSearchQueries } from '@erxes/core-contract/client';
import { ContactLink, ContactRelationInput, PanelFormRow } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DetailRow } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { COMPANY_TYPE } from '~/lib/records.ts';

/** The one core company a booking is for, kept in a hidden `companyId` field. Empty means a person booked for themselves. */
export const CompanyRow = ({ initial }: { initial: string | null }) => {
  const { t } = useTranslation('pms');
  const [id, setId] = useState(initial);

  return (
    <PanelFormRow label={t('Company')} icon={FIELD_ICONS.company}>
      <ContactRelationInput
        kind="company"
        value={id ? [id] : []}
        onValueChange={(ids) => setId(ids.at(-1) ?? null)}
        contacts={contactQueries}
        contactSearch={contactSearchQueries}
        scope="pms-reservation.companyId"
      />
      <input type="hidden" name="companyId" value={id ?? ''} />
    </PanelFormRow>
  );
};

/** The company a booking is for, linked to its core record. */
export const CompanyFact = ({ id }: { id: string | null }) => {
  const { t } = useTranslation('pms');

  return (
    id && (
      <DetailRow label={t('Company')} icon={FIELD_ICONS.company}>
        <ContactLink contentType={COMPANY_TYPE} contentId={id} contacts={contactQueries} />
      </DetailRow>
    )
  );
};
