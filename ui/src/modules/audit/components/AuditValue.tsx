import { useQuery } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, NOT_AVAILABLE, YesNo } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { CustomerName } from '~/modules/guests/components/CustomerName.tsx';
import { useMoneyText } from '~/lib/money.ts';
import { orpc } from '~/orpc.ts';
import { useChargeName } from '@/folios/hooks/useChargeName.ts';
import type { FieldKind } from '@/audit/fields/types.ts';
import { AuditRef } from './AuditRef.tsx';

export interface ValueContext {
  /** The currency the entry's own `currency` column names, when it has one. */
  rowCurrency: string | undefined;
  /** What posted the entry's row, by its `source_type` column, when it has one. */
  rowSourceType: string | undefined;
  propertyCurrency: string | undefined;
  propertyId: string | undefined;
}

/** A guest by the name PMS keeps for them, opening the contact when the member may see it. */
const Customer = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');

  const guest = useQuery({
    ...orpc.guest.get.queryOptions({ input: { customerId: id } }),
    retry: false,
  });

  if (guest.data?.name) return <CustomerName id={id} name={guest.data.name} />;

  return guest.isPending ? '' : t('audit-changed', 'changed');
};

/**
 * One value of a change, written the way the field's kind reads: money in its currency, a day or
 * time in the hotel's format, a member or guest by name, a choice by its label. A value of a
 * shape the kind does not expect only says it changed, so no raw code reaches the page.
 */
export const AuditValue = ({
  kind,
  value,
  context,
}: {
  kind: FieldKind;
  value: unknown;
  context: ValueContext;
}): ReactNode => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const money = useMoneyText();
  const chargeName = useChargeName();
  const changed = t('audit-changed', 'changed');

  if (value === null || value === undefined || value === '') return NOT_AVAILABLE;

  switch (kind.kind) {
    case 'text':
      return typeof value === 'string' || typeof value === 'number' ? String(value) : changed;
    case 'chargeName':
      return typeof value === 'string'
        ? chargeName({ description: value, sourceType: context.rowSourceType ?? null })
        : changed;
    case 'number':
      return typeof value === 'number' ? format.number(value) : changed;
    case 'money': {
      if (typeof value !== 'number') return changed;

      const currency =
        kind.currency === 'property'
          ? context.propertyCurrency
          : (context.rowCurrency ?? context.propertyCurrency);

      return currency ? money(value, currency) : '';
    }

    case 'percent':
      return typeof value === 'number' ? `${format.number(value)}%` : changed;
    case 'date':
      return typeof value === 'string' ? format.date(`${value.slice(0, 10)}T00:00:00`) : changed;
    case 'time':
      return typeof value === 'string' ? value.slice(0, 5) : changed;
    case 'datetime':
      return typeof value === 'string' ? (
        <DateTimeText value={value} propertyId={context.propertyId} />
      ) : (
        changed
      );
    case 'boolean':
      return typeof value === 'boolean' ? <YesNo value={value} /> : changed;
    case 'enum': {
      const label = typeof value === 'string' ? kind.values[value] : undefined;

      return label ? t(label) : changed;
    }

    case 'member':
      return typeof value === 'string' ? <MemberName id={value} plain /> : changed;
    case 'customer':
      return typeof value === 'string' ? <Customer id={value} /> : changed;
    case 'ref':
      return typeof value === 'string' ? (
        <AuditRef to={kind.to} id={value} propertyId={context.propertyId} />
      ) : (
        changed
      );
    case 'list':
      if (!Array.isArray(value)) return changed;

      if (value.length === 0) return NOT_AVAILABLE;

      return value.map((item: unknown, index) => (
        <Fragment key={JSON.stringify(item)}>
          {index > 0 && ', '}
          <AuditValue kind={kind.of} value={item} context={context} />
        </Fragment>
      ));
    case 'changed':
      return changed;
    case 'hidden':
      return null;
  }
};
