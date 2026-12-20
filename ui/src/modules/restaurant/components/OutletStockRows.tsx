import { unitQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import type { Outlet } from '@/restaurant/types.ts';

/** The option that clears the row: the place names no unit of this kind. */
const NONE = 'none';

const UnitRow = ({
  kind,
  label,
  hint,
  value,
}: {
  kind: 'branch' | 'department';
  label: string;
  hint: string;
  value: string | null | undefined;
}) => {
  const { t } = useTranslation('pms');
  const units = useQuery(unitQueries.list(kind));
  const rows = units.data?.data ?? [];

  return (
    <RowSelect
      label={label}
      icon={FIELD_ICONS.address}
      name={kind}
      options={[NONE, ...rows.map((unit) => unit.id)]}
      names={{
        [NONE]: t('None'),
        ...Object.fromEntries(rows.map((unit) => [unit.id, unit.name])),
      }}
      loading={units.isPending}
      defaultValue={value ?? NONE}
      hint={hint}
    />
  );
};

/** Core's branch and department whose stock the outlet's goods leave. */
export const OutletStockRows = ({ outlet }: { outlet?: Outlet }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <UnitRow
        kind="branch"
        label={t('Stock branch')}
        value={outlet?.branchId}
        hint={t(
          'outlet-branch-hint',
          'Goods sold here leave the stock of this branch and department in erxes. With neither, they leave the organisation’s only stock, until another outlet names one.',
        )}
      />
      <UnitRow
        kind="department"
        label={t('Stock department')}
        value={outlet?.departmentId}
        hint={t('outlet-department-hint', 'Alone or with the branch: together they are one place.')}
      />
    </>
  );
};

/** The rows' values as the API takes them. */
export const stockPlaceOf = (form: FormData) => {
  const unit = (kind: string) => {
    const value = text(form, kind);

    return value && value !== NONE ? value : null;
  };

  return { branchId: unit('branch'), departmentId: unit('department') };
};
