import { IconChefHat, IconDots, IconReceipt2, IconUsers } from '@tabler/icons-react';
import { Button, Dialog, DropdownMenu, useOpenRecord } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DetailAction } from '~/components/Actions.tsx';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useCheckActions, useSendToKitchen } from '@/restaurant/components/CheckPanel.tsx';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';
import { LineDialog } from './LineDialog.tsx';
import { PayDialog } from './PayDialog.tsx';

const LINE_TONES: Record<CheckLine['status'], string> = {
  new: 'bg-warning/15 text-warning-text',
  sent: 'bg-muted text-muted-foreground',
  ready: 'bg-success/15 text-success-text',
  served: 'text-muted-foreground',
};

const LineState = ({ status }: { status: CheckLine['status'] }) => {
  const { t } = useTranslation('pms');

  const names = {
    new: t('line-new', 'New'),
    sent: t('line-sent', 'Cooking'),
    ready: t('line-ready', 'Ready'),
    served: t('line-served', 'Served'),
  };

  return (
    <span className={`self-start rounded-sm px-1.5 text-xs font-medium ${LINE_TONES[status]}`}>
      {names[status]}
    </span>
  );
};

const Lines = ({
  check,
  onPick,
}: {
  check: CheckRecord;
  onPick: ((line: CheckLine) => void) | null;
}) => {
  const { t } = useTranslation('pms');

  if (!check.lines.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <Blank
          icon={IconReceipt2}
          title={t('check-empty', 'Nothing on the check yet')}
          hint={
            check.status === 'open'
              ? onPick && t('pos-empty-check', 'Tap a dish or drink to add it.')
              : t('pos-check-closed', 'This check is closed: nothing more goes on it.')
          }
        />
      </div>
    );
  }

  return (
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
      {check.lines.map((line) => (
        <li key={line.id}>
          <button
            type="button"
            className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm hover:bg-accent disabled:hover:bg-transparent"
            disabled={!onPick}
            onClick={() => onPick?.(line)}
          >
            <span className="w-5 flex-none font-semibold tabular-nums">{line.quantity}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium wrap-anywhere">{line.name}</span>
              {line.note && (
                <span className="text-xs text-muted-foreground italic wrap-anywhere">
                  {line.note}
                </span>
              )}
              <LineState status={line.status} />
            </span>
            <span className="flex-none tabular-nums">
              <Money amount={line.quantity * line.unitPrice} currency={check.currency} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
};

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

const Heading = ({ check }: { check: CheckRecord }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  return (
    <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
      <h2 className="text-base font-semibold">
        {check.tableName ? t('Table {{table}}', { table: check.tableName }) : check.number}
      </h2>
      {check.covers && (
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <IconUsers className="size-3.5" aria-hidden />
          {check.covers}
        </span>
      )}
      {check.status !== 'open' && <StatusBadge status={check.status} />}
      <button
        type="button"
        className="ml-auto text-sm text-muted-foreground hover:underline"
        onClick={() => open({ contentType: RECORDS.check.type, contentId: check.id })}
      >
        {check.number}
      </button>
    </header>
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
  onDone,
}: {
  check: CheckRecord;
  quickNotes: string[];
  onSplit: (checkId: string) => void;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [line, setLine] = useState<CheckLine>();
  const [paying, setPaying] = useState(false);
  const send = useSendToKitchen();
  const actions = useCheckActions(check, { bill: false, onSplit });
  const work = check.status === 'open' && can('pms.check.work');

  return (
    <section
      aria-label={t('Check')}
      className="flex min-h-80 flex-col overflow-hidden rounded-lg border bg-background lg:min-h-0 lg:w-80 lg:flex-none"
    >
      <Heading check={check} />
      <Lines check={check} onPick={work ? setLine : null} />
      <Totals check={check} />
      {work && (
        <div className="flex gap-2 border-t p-2.5">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={!check.unsent || send.isPending}
            onClick={() => send.mutate({ id: check.id })}
          >
            <IconChefHat />
            {t('Send')}
            {check.unsent > 0 && ` (${check.unsent})`}
          </Button>
          <Button
            className="flex-1"
            disabled={!check.lines.length || !can('pms.payment.manage')}
            onClick={() => setPaying(true)}
          >
            {t('Pay')}
          </Button>
          <More actions={actions} />
        </div>
      )}
      {!work && (
        <div className="flex gap-2 border-t p-2.5">
          <Button className="flex-1" onClick={onDone}>
            {t('Back to the tables')}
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
      <PayDialog
        check={check}
        open={paying}
        onClose={() => setPaying(false)}
        onDone={() => {
          setPaying(false);
          onDone();
        }}
      />
    </section>
  );
};
