import { useQuery } from '@tanstack/react-query';
import { Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { orpc } from '~/orpc.ts';

/** The value that stands for every outlet, since a select item needs one. */
const EVERY = 'all';

/** Counts one outlet's checks, or every outlet's. Hidden while the property has one or none. */
export const OutletFilter = ({
  propertyId,
  outletId,
  onOutlet,
}: {
  propertyId: string;
  outletId: string | null;
  onOutlet: (outletId: string | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const outlets = useQuery(orpc.outlet.list.queryOptions({ input: { propertyId } }));
  const list = outlets.data ?? [];

  if (list.length < 2) return null;

  const chosen = list.find((outlet) => outlet.id === outletId);

  return (
    <Select
      value={chosen?.id ?? EVERY}
      onValueChange={(value) => onOutlet(value === EVERY ? null : value)}
    >
      <Select.Trigger aria-label={t('Outlet')} className="w-fit">
        <Select.Value>{chosen?.name ?? t('All outlets')}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        <Select.Item value={EVERY}>{t('All outlets')}</Select.Item>
        {list.map((outlet) => (
          <Select.Item key={outlet.id} value={outlet.id}>
            {outlet.name}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};
