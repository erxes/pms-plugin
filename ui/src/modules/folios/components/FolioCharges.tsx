import { IconArrowsExchange, IconBan, IconReceipt, IconToolsKitchen2 } from '@tabler/icons-react';
import { Button, type TRecordSlotProps, useFormat, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText, Money } from '~/components/Cells.tsx';
import { ActionsMenu } from '~/components/Actions.tsx';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { RECORDS } from '~/lib/records.ts';
import { MoveForm, VoidForm } from './ChargeForms.tsx';
import { useChargeName } from '@/folios/hooks/useChargeName.ts';
import { useFolio } from '@/folios/hooks/useFolio.ts';
import { LineRow } from '~/components/LineRow.tsx';
import type { Item } from '@/folios/types/folio.ts';
import { TabBody } from '~/components/TabBody.tsx';

type Active = { kind: 'void' | 'move'; item: Item };

/** The restaurant check a charge came from, which the desk opens to explain the line. */
const CheckLink = ({ item }: { item: Item }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();

  if (!item.checkId || !item.checkNumber || !can('pms.check.view')) return null;

  const checkId = item.checkId;

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => open({ contentType: RECORDS.check.type, contentId: checkId })}
    >
      <IconToolsKitchen2 />
      {t('folio-check-link', { defaultValue: 'Check {{number}}', number: item.checkNumber })}
    </Button>
  );
};

const ItemDetail = ({ item }: { item: Item }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const format = useFormat();
  const kind = `${valueName(item.kind)} · ${format.number(item.quantity)}`;

  return item.voidedAt ? `${kind} · ${t('Voided')}: ${item.voidReason ?? ''}` : kind;
};

const ActiveForm = ({
  folio,
  active,
  done,
}: {
  folio: FolioDetail;
  active: Active;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');

  if (active.kind === 'void') {
    return (
      <DetailSection title={t('Void')} icon={IconBan}>
        <VoidForm item={active.item} propertyId={folio.propertyId} done={done} />
      </DetailSection>
    );
  }

  return (
    <DetailSection title={t('Move to another folio')} icon={IconArrowsExchange}>
      <MoveForm folio={folio} item={active.item} done={done} />
    </DetailSection>
  );
};

const Charges = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [active, setActive] = useState<Active | null>(null);
  const adjust = folio.status === 'open' && can('pms.folio.adjust');
  const chargeName = useChargeName();

  if (active) {
    return (
      <TabBody>
        <ActiveForm folio={folio} active={active} done={() => setActive(null)} />
      </TabBody>
    );
  }

  return (
    <TabBody>
      <RecordRows
        loading={false}
        error={null}
        empty={!folio.items.length && t('No charges yet')}
        icon={IconReceipt}
        hint={t(
          'no-charges-hint',
          'Room nights post at check-in. Services and orders post their own.',
        )}
      >
        {folio.items.map((item) => (
          <LineRow
            key={item.id}
            name={chargeName(item)}
            amount={<Money amount={item.amount} currency={folio.currency} />}
            detail={<ItemDetail item={item} />}
            date={<DayText value={item.serviceDate} />}
            muted={Boolean(item.voidedAt)}
            footer={<CheckLink item={item} />}
            actions={
              <ActionsMenu
                label={t('Charge actions')}
                actions={[
                  {
                    label: t('Void'),
                    icon: IconBan,
                    destructive: true,
                    hidden: !adjust || Boolean(item.voidedAt),
                    onClick: () => setActive({ kind: 'void', item }),
                  },
                  {
                    label: t('Move'),
                    icon: IconArrowsExchange,
                    hidden: !adjust || Boolean(item.voidedAt),
                    onClick: () => setActive({ kind: 'move', item }),
                  },
                ]}
              />
            }
          />
        ))}
      </RecordRows>
    </TabBody>
  );
};

export const FolioCharges = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useFolio(contentId)}>{(folio) => <Charges folio={folio} />}</Loaded>
);
