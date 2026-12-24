import {
  IconArrowsExchange,
  IconExternalLink,
  IconFileAlert,
  IconFileText,
  IconHash,
} from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { buttonVariants, type RecordTableColumnDef } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DateTimeText } from '~/components/Cells.tsx';
import { ListPage, totalOf } from '~/components/ListPage.tsx';
import { column, CursorTable, TextCell } from '~/components/RecordList.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';

type Posting = Outputs['accounting']['refused']['items'][number];

const useColumns = (): RecordTableColumnDef<Posting>[] => {
  const { t } = useTranslation('pms');

  const types: Record<Posting['docType'], string> = {
    folio_day: t('posting-folio-day', 'Charges of a day'),
    folio_payment: t('posting-folio-payment', 'Payment'),
    folio_refund: t('posting-folio-refund', 'Refund'),
  };

  const operations: Record<Posting['operation'], string> = {
    sales: t('posting-sale', 'Sale'),
    advanceIn: t('posting-advance-in', 'Money in'),
    advanceOut: t('posting-advance-out', 'Money out'),
  };

  return [
    column<Posting>('docType', t('Document'), IconFileText, 180, (row) => (
      <TextCell>{types[row.docType]}</TextCell>
    )),
    column<Posting>('operation', t('Action'), IconArrowsExchange, 220, (row) => (
      <TextCell>
        {row.cancel ? `${operations[row.operation]} · ${t('Cancel')}` : operations[row.operation]}
      </TextCell>
    )),
    column<Posting>('reason', t('Reason'), IconFileAlert, 420, (row) => (
      <TextCell>{row.reason}</TextCell>
    )),
    column<Posting>('version', t('Version'), IconHash, 100, (row) => (
      <TextCell>{row.version}</TextCell>
    )),
    column<Posting>('updatedAt', t('Date'), FIELD_ICONS.date, 180, (row) => (
      <TextCell>
        <DateTimeText value={row.updatedAt} />
      </TextCell>
    )),
  ];
};

export const AccountingRefused = () => {
  const { t } = useTranslation('pms');

  const list = useInfiniteQuery(
    orpc.accounting.refused.infiniteOptions({
      input: (cursor: string | undefined) => ({ cursor }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <ListPage
      icon={IconFileAlert}
      title={t('Accounting')}
      allLabel={t('Refused postings')}
      recordType="pms:accounting_posting"
      id="pms-accounting-refused"
      fields={[]}
      count={totalOf(list.data)}
      action={
        <Link
          to="/accounting/settings/postings/documents"
          className={buttonVariants({ variant: 'outline' })}
        >
          <IconExternalLink aria-hidden />
          {t('Open in Accounting')}
        </Link>
      }
    >
      <CursorTable
        tableId="pms_accounting_refused"
        columns={useColumns()}
        rows={list.data?.pages.flatMap((page) => page.items) ?? []}
        loading={list.isPending}
        error={list.error}
        hasNextPage={list.hasNextPage}
        fetchNextPage={() => void list.fetchNextPage()}
        records={t('records-refused', 'refused postings')}
        empty={{
          title: t('no-refused-postings', 'Nothing was refused'),
          hint: t(
            'no-refused-postings-hint',
            'A charge, payment or refund that Accounting cannot take is listed here with its reason.',
          ),
        }}
      />
    </ListPage>
  );
};
