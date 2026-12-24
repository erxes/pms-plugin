import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';

export const OUTLET_QUERY = 'outlet';

/** The check the point of sale shows. */
export const CHECK_QUERY = 'check';

/**
 * The property's open outlets the member works at and the one picked, kept in the address so a
 * reload stays.
 */
export const useOutletChoice = (propertyId: string) => {
  const [params, setParams] = useSearchParams();
  const { outletIds } = useAccess();

  const outlets = useQuery(orpc.outlet.list.queryOptions({ input: { propertyId, active: true } }));

  const all = (outlets.data ?? []).filter((one) => !outletIds || outletIds.includes(one.id));
  const outlet = all.find((one) => one.id === params.get(OUTLET_QUERY)) ?? all[0];

  // Another outlet's floor shows no check of this one.
  const choose = (id: string) =>
    setParams(
      (now) => {
        now.set(OUTLET_QUERY, id);
        now.delete(CHECK_QUERY);

        return now;
      },
      { replace: true },
    );

  return { outlets: all, outlet, choose, query: outlets };
};
