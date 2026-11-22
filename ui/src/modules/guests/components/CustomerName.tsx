import { contactQueries, orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { ContactLink } from 'erxes-ui';
import { GuestName } from '~/components/Cells.tsx';
import { CUSTOMER_TYPE } from '~/lib/records.ts';
import { contactIdFor } from '@/guests/utils/customerLink.ts';

export const CustomerName = ({ id, name }: { id: string | null; name: string | null }) => {
  const { data } = useQuery(core.auth.me.queryOptions({ staleTime: 60_000, retry: false }));
  const contactId = contactIdFor(id, data?.permissions);

  return contactId ? (
    <ContactLink
      contentType={CUSTOMER_TYPE}
      contentId={contactId}
      contacts={contactQueries}
      placeholder={name ?? undefined}
    />
  ) : (
    <GuestName name={name} />
  );
};
