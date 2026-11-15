import { Button, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText, Money } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { Section } from '../components/Page.tsx';
import { Act, RowActions } from '../frontdesk/RowActions.tsx';
import { useAccess } from '../lib/access.tsx';
import type { FolioDetail } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { AddChargeSheet, AdjustSheet, TransferSheet, VoidSheet } from './ChargeSheets.tsx';
import type { Item } from './types.ts';

type Open = { kind: 'charge' | 'adjust' } | { kind: 'void' | 'move'; item: Item };

const Quantity = ({ value }: { value: number }) => useFormat().number(value);

const Voided = ({ item }: { item: Item }) => {
  const { t } = useTranslation('pms');

  return item.voidedAt ? (
    <span className="text-xs text-destructive">{`${t('Voided')}: ${item.voidReason ?? ''}`}</span>
  ) : null;
};

const ItemActions = ({ item, onOpen }: { item: Item; onOpen: (open: Open) => void }) => {
  const { t } = useTranslation('pms');

  return item.voidedAt ? null : (
    <RowActions>
      <Act onClick={() => onOpen({ kind: 'void', item })}>{t('Void')}</Act>
      <Act onClick={() => onOpen({ kind: 'move', item })}>{t('Move')}</Act>
    </RowActions>
  );
};

const columnsOf = (currency: string, onOpen: ((open: Open) => void) | null): Column<Item>[] => [
  { header: 'Date', cell: (row) => <DayText value={row.serviceDate} /> },
  { header: 'Kind', cell: (row) => label(row.kind) },
  { header: 'Description', cell: (row) => row.description },
  { header: 'Quantity', cell: (row) => <Quantity value={row.quantity} /> },
  { header: 'Amount', cell: (row) => <Money amount={row.amount} currency={currency} /> },
  { header: 'Voided', cell: (row) => <Voided item={row} /> },
  { header: 'Actions', cell: (row) => onOpen && <ItemActions item={row} onOpen={onOpen} /> },
];

export const FolioItems = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [open, setOpen] = useState<Open | null>(null);
  const editable = folio.status === 'open';
  const adjust = editable && can('pms.folio.adjust');
  const close = () => setOpen(null);

  return (
    <Section
      title={t('Charges')}
      actions={
        <>
          {editable && can('pms.folio.charge') && (
            <Button variant="outline" onClick={() => setOpen({ kind: 'charge' })}>
              {t('Add charge')}
            </Button>
          )}
          {adjust && (
            <Button variant="outline" onClick={() => setOpen({ kind: 'adjust' })}>
              {t('Adjust or discount')}
            </Button>
          )}
        </>
      }
    >
      <DataList
        rows={folio.items}
        rowKey={(row) => row.id}
        columns={columnsOf(folio.currency, adjust ? setOpen : null)}
        empty={t('No charges yet')}
      />
      <AddChargeSheet folio={folio} open={open?.kind === 'charge'} onClose={close} />
      <AdjustSheet folio={folio} open={open?.kind === 'adjust'} onClose={close} />
      <VoidSheet item={open?.kind === 'void' ? open.item : null} onClose={close} />
      <TransferSheet
        folio={folio}
        item={open?.kind === 'move' ? open.item : null}
        onClose={close}
      />
    </Section>
  );
};
