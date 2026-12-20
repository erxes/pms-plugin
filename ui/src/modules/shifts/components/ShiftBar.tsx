import { IconArrowsExchange, IconCashRegister, IconLock } from '@tabler/icons-react';
import { Badge, Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useCurrentShift, useShiftsOn } from '@/shifts/hooks/useShift.ts';
import { useOpenRecordAction } from '~/lib/recordAction.ts';
import type { Shift } from '@/shifts/types.ts';

/**
 * The member's shift in a page header: with none, Open shift; with one, its drawer and period,
 * the cash the drawer should hold, Overdue past the period's end, and its cash and close actions.
 */
export const ShiftBarView = ({
  shift,
  currency,
  onOpen,
  onView,
  onCash,
  onClose,
}: {
  shift: Shift | null;
  currency: string;
  onOpen: () => void;
  onView: () => void;
  onCash: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  if (!shift) {
    return (
      <Button variant="outline" onClick={onOpen}>
        <IconCashRegister />
        {t('Open shift')}
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Button variant="ghost" onClick={onView}>
        <IconCashRegister />
        {shift.periodName ? `${shift.drawerName} · ${shift.periodName}` : shift.drawerName}
      </Button>
      <span className="text-sm text-muted-foreground">
        {t('Expected cash')}: <Money amount={shift.expectedCash} currency={currency} />
      </span>
      {shift.overdue && <Badge variant="warning">{t('shift-overdue', 'Overdue')}</Badge>}
      <Button variant="outline" onClick={onCash}>
        <IconArrowsExchange />
        {t('Cash in/out')}
      </Button>
      <Button variant="outline" onClick={onClose}>
        <IconLock />
        {t('Close shift')}
      </Button>
    </div>
  );
};

/** The shift bar for a property that uses cash shifts; nothing when it does not. */
export const ShiftBar = ({ propertyId, currency }: { propertyId: string; currency: string }) => {
  const on = useShiftsOn(propertyId);
  const current = useCurrentShift(propertyId);
  const { open, openNew } = useOpenRecord();
  const openAction = useOpenRecordAction(RECORDS.shift);

  if (!on || current.data === undefined) return null;

  const shift = current.data;

  return (
    <ShiftBarView
      shift={shift}
      currency={currency}
      onOpen={() => openNew(RECORDS.shift.type, { propertyId })}
      onView={() => shift && open({ contentType: RECORDS.shift.type, contentId: shift.id })}
      onCash={() => shift && openAction(shift.id, 'cash')}
      onClose={() => shift && openAction(shift.id, 'close')}
    />
  );
};
