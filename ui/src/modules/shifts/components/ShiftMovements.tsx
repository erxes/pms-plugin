import { IconExternalLink } from '@tabler/icons-react';
import { Button, type TRecordSlotProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { LineRow } from '~/components/LineRow.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { TabBody } from '~/components/TabBody.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useLabel } from '~/lib/format.ts';
import { usePropertyCurrency } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useShift } from '@/shifts/hooks/useShift.ts';
import type { Movement, ShiftDetail } from '@/shifts/types.ts';

/** Opens the folio a payment was taken on, for a member who may see folios. */
const FolioLink = ({ folioId }: { folioId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open, canOpen } = useOpenRecord();

  if (!canOpen || !can('pms.folio.view')) return null;

  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      aria-label={t('Open the folio')}
      title={t('Open the folio')}
      onClick={() => open({ contentType: RECORDS.folio.type, contentId: folioId })}
    >
      <IconExternalLink />
    </Button>
  );
};

const MovementRow = ({ movement, shift }: { movement: Movement; shift: ShiftDetail }) => {
  const name = useLabel();
  const currency = usePropertyCurrency(shift.propertyId) ?? '';

  return (
    <LineRow
      name={`${name(movement.kind)} · ${name(movement.method)}`}
      amount={<Money amount={movement.amount} currency={movement.currency ?? currency} />}
      detail={
        <>
          <MemberName id={movement.createdBy} />
          {movement.note && ` · ${movement.note}`}
        </>
      }
      date={<DateTimeText value={movement.createdAt} propertyId={shift.propertyId} />}
      actions={movement.folioId && <FolioLink folioId={movement.folioId} />}
    />
  );
};

const Movements = ({ shift }: { shift: ShiftDetail }) => {
  const { t } = useTranslation('pms');

  return (
    <TabBody>
      <RecordRows
        loading={false}
        error={null}
        empty={shift.movements.length === 0 && t('No money moved in this shift')}
      >
        {shift.movements.map((movement) => (
          <MovementRow key={movement.id} movement={movement} shift={shift} />
        ))}
      </RecordRows>
    </TabBody>
  );
};

/** Each payment, refund and cash move on the shift: who made it, when, and its folio. */
export const ShiftMovements = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useShift(contentId)}>{(shift) => <Movements shift={shift} />}</Loaded>
);
