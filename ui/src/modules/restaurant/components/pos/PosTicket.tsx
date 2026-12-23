import { IconChefHat, IconDots, IconPlus, IconUsers } from '@tabler/icons-react';
import { Button, Dialog, DropdownMenu, Kbd, useOpenRecord, usePageHotkey } from 'erxes-ui';
import { type ReactNode, type RefObject, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DetailAction } from '~/components/Actions.tsx';
import { Money } from '~/components/Cells.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useCheckActions, useSendToKitchen } from '@/restaurant/components/CheckPanel.tsx';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';
import { LineDialog } from './LineDialog.tsx';
import { PosPayment } from './PosPayment.tsx';
import { PosCartLines } from './PosCartLines.tsx';
import { RoomCharge } from './RoomCharge.tsx';

const Row = ({
  label,
  children,
  strong,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
}) => (
  <p className={`flex justify-between gap-2 text-sm ${strong ? 'font-semibold' : ''}`}>
    <span className={strong ? '' : 'text-muted-foreground'}>{label}</span>
    <span className="tabular-nums">{children}</span>
  </p>
);

const Totals = ({ check }: { check: CheckRecord }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-1 border-t bg-muted/40 px-3 py-2.5">
      <Row label={t('Subtotal')}>
        <Money amount={check.subtotal} currency={check.currency} />
      </Row>
      {check.discount > 0 && (
        <Row
          label={
            check.discountReason ? `${t('Discount')} · ${check.discountReason}` : t('Discount')
          }
        >
          −<Money amount={check.discount} currency={check.currency} />
        </Row>
      )}
      {check.tax > 0 && (
        <Row label={t('Tax')}>
          <Money amount={check.tax} currency={check.currency} />
        </Row>
      )}
      <Row label={t('To pay')} strong>
        <Money amount={check.due} currency={check.currency} />
      </Row>
      {check.paid !== null && (
        <Row label={t('Paid')}>
          <Money amount={check.paid} currency={check.currency} />
        </Row>
      )}
    </div>
  );
};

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

const Heading = ({ check, onNew }: { check: CheckRecord; onNew: () => void }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  const place = check.tableName
    ? t('Table {{table}}', { table: check.tableName })
    : check.roomReservationId
      ? t('Room {{number}}', { number: check.roomNumber ?? '' })
      : '';

  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
      {place && <h2 className="text-base font-semibold">{place}</h2>}
      {check.roomReservationId && check.guestName && (
        <span className="text-sm text-muted-foreground">{check.guestName}</span>
      )}
      {check.covers && (
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <IconUsers className="size-3.5" aria-hidden />
          {check.covers}
        </span>
      )}
      {check.status !== 'open' && <StatusBadge status={check.status} />}
      <button
        type="button"
        className={
          place
            ? 'ms-auto text-sm text-muted-foreground hover:underline'
            : 'text-base font-semibold hover:underline'
        }
        onClick={() => open({ contentType: RECORDS.check.type, contentId: check.id })}
      >
        {check.number}
      </button>
      <Button
        variant="ghost"
        size="icon"
        className={place ? undefined : 'ms-auto'}
        aria-label={t('pos-new-check', 'New check')}
        title={t('pos-new-check', 'New check')}
        onClick={onNew}
      >
        <IconPlus />
      </Button>
    </header>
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
    <div className="flex flex-col gap-2 border-t p-3">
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
      <Button
        ref={pay}
        size="lg"
        variant={check.roomReservationId ? 'outline' : 'default'}
        className="h-12 w-full justify-between"
        disabled={busy || !check.lines.length || !canPay}
        onClick={onPay}
      >
        <span>
          {t('Pay')} <Money amount={check.due} currency={check.currency} />
        </span>
        <Kbd className="hidden lg:block" aria-hidden>
          F9
        </Kbd>
      </Button>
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
  paying,
  onPaying,
  onDone,
}: {
  check: CheckRecord;
  quickNotes: string[];
  onSplit: (checkId: string) => void;
  busy: boolean;
  paying: boolean;
  onPaying: (paying: boolean) => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const [line, setLine] = useState<CheckLine>();
  const pay = useRef<HTMLButtonElement>(null);
  const send = useSendToKitchen();
  const actions = useCheckActions(check, { bill: false, onSplit });
  const work = check.status === 'open' && can('pms.check.work') && !readOnly;

  usePageHotkey('f9', () => pay.current?.click(), {
    when: () => Boolean(pay.current?.offsetParent && !pay.current.disabled),
  });

  if (paying) return <PosPayment check={check} onClose={() => onPaying(false)} onDone={onDone} />;

  return (
    <section aria-label={t('Check')} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <Heading check={check} onNew={onDone} />
      <PosCartLines check={check} busy={busy} onPick={work ? setLine : null} />
      <Totals check={check} />
      {work && (
        <CheckoutActions
          check={check}
          busy={busy || send.isPending}
          canPay={can('pms.payment.manage')}
          actions={actions}
          pay={pay}
          onSend={() => send.mutate({ id: check.id })}
          onPay={() => onPaying(true)}
          onDone={onDone}
        />
      )}
      {!work && (
        <div className="flex gap-2 border-t p-2.5">
          <Button className="flex-1" onClick={onDone}>
            {t('pos-new-check', 'New check')}
          </Button>
          <More actions={actions} />
        </div>
      )}
      <LineDialog
        line={line}
        currency={check.currency}
        quickNotes={quickNotes}
        onClose={() => setLine(undefined)}
      />
    </section>
  );
};
