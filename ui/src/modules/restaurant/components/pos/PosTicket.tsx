import { IconChefHat, IconDots } from '@tabler/icons-react';
import { Button, Dialog, DropdownMenu, Kbd, usePageHotkey } from 'erxes-ui';
import { type RefObject, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DetailAction } from '~/components/Actions.tsx';
import { Money } from '~/components/Cells.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useCheckActions, useSendToKitchen } from '@/restaurant/components/CheckPanel.tsx';
import { useCheckEdits } from '@/restaurant/hooks/useCheckLines.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { isUnpaid, owedOf } from '@/restaurant/utils/pay.ts';
import { PosCheckHeader } from './PosCheckHeader.tsx';
import { PosCartLines } from './PosCartLines.tsx';
import { CheckTotals } from './PosReceipt.tsx';
import { RoomCharge } from './RoomCharge.tsx';

/** The check's other actions, each form in a dialog over the screen. */
const More = ({ actions }: { actions: DetailAction[] }) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState<DetailAction>();
  const shown = actions.filter((action) => !action.hidden && action.key !== 'send');

  if (!shown.length) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenu.Trigger
          render={<Button variant="outline" size="icon" aria-label={t('More')} />}
        >
          <IconDots />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          {shown.map((action) => (
            <DropdownMenu.Item
              key={action.key}
              variant={action.destructive ? 'destructive' : undefined}
              onClick={() => ('run' in action ? action.run() : setOpen(action))}
            >
              <action.icon />
              {action.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu>
      <Dialog open={Boolean(open)} onOpenChange={(next) => !next && setOpen(undefined)}>
        <Dialog.Content className="sm:max-w-lg">
          <Dialog.Header>
            <Dialog.Title>{open?.label}</Dialog.Title>
          </Dialog.Header>
          {open && 'form' in open && open.form(() => setOpen(undefined))}
        </Dialog.Content>
      </Dialog>
    </>
  );
};

/** Opens the payment for what the check still asks for. */
const PayButton = ({
  check,
  pay,
  disabled,
  onPay,
}: {
  check: CheckRecord;
  pay: RefObject<HTMLButtonElement | null>;
  disabled: boolean;
  onPay: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <Button
      ref={pay}
      size="lg"
      variant={check.roomReservationId ? 'outline' : 'default'}
      className="h-12 w-full justify-between"
      disabled={disabled}
      onClick={onPay}
    >
      <span>
        {t('Pay')} <Money amount={owedOf(check)} currency={check.currency} />
      </span>
      <Kbd className="hidden lg:block" aria-hidden>
        F9
      </Kbd>
    </Button>
  );
};

const CheckoutActions = ({
  check,
  busy,
  canPay,
  actions,
  pay,
  onSend,
  onPay,
  onDone,
}: {
  check: CheckRecord;
  busy: boolean;
  canPay: boolean;
  actions: DetailAction[];
  pay: RefObject<HTMLButtonElement | null>;
  onSend: () => void;
  onPay: () => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="sticky bottom-0 flex flex-col gap-2 border-t bg-background p-3">
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="flex-1"
          disabled={!check.unsent || busy}
          onClick={onSend}
        >
          <IconChefHat />
          {t('Send to kitchen')}
          {check.unsent > 0 && ` (${check.unsent})`}
        </Button>
        <More actions={actions} />
      </div>
      <RoomCharge check={check} disabled={busy} onDone={onDone} />
      <PayButton
        check={check}
        pay={pay}
        disabled={busy || !check.lines.length || !canPay}
        onPay={onPay}
      />
    </div>
  );
};

/**
 * The table's ticket: what it ordered and where each line is in the kitchen, what it comes to with
 * tax, then send the new lines to the kitchen and take the payment.
 */
export const PosTicket = ({
  check,
  quickNotes,
  onSplit,
  busy,
  onPay,
  onDone,
}: {
  check: CheckRecord;
  quickNotes: string[];
  onSplit: (checkId: string) => void;
  busy: boolean;
  /** Opens the payment, which takes over the register. */
  onPay: () => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const pay = useRef<HTMLButtonElement>(null);
  const send = useSendToKitchen();
  const actions = useCheckActions(check, { bill: false, onSplit });
  const work = check.status === 'open' && can('pms.check.work') && !readOnly;
  const unpaid = isUnpaid(check) && can('pms.check.pay') && !readOnly;
  const edits = useCheckEdits(check.id);

  usePageHotkey('f9', () => pay.current?.click(), {
    when: () => Boolean(pay.current?.offsetParent && !pay.current.disabled),
  });

  return (
    <section aria-label={t('Check')} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <PosCheckHeader check={check} edits={work ? edits : null} onNew={onDone} />
      <PosCartLines check={check} quickNotes={quickNotes} edits={work ? edits : null} />
      <CheckTotals check={check} />
      {work && (
        <CheckoutActions
          check={check}
          busy={busy || send.isPending}
          canPay={can('pms.check.pay')}
          actions={actions}
          pay={pay}
          onSend={() => send.mutate({ id: check.id })}
          onPay={onPay}
          onDone={onDone}
        />
      )}
      {!work && (
        <div className="flex flex-col gap-2 border-t p-2.5">
          {unpaid && <PayButton check={check} pay={pay} disabled={busy} onPay={onPay} />}
          <div className="flex gap-2">
            <Button variant={unpaid ? 'outline' : 'default'} className="flex-1" onClick={onDone}>
              {t('pos-new-check', 'New check')}
            </Button>
            <More actions={actions} />
          </div>
        </div>
      )}
    </section>
  );
};
