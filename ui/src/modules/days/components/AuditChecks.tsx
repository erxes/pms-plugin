import { IconAlertTriangle, IconCircleCheck, IconLock } from '@tabler/icons-react';
import { Badge, Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import { RECORDS } from '~/lib/records.ts';
import type { Audit } from '@/days/types.ts';

type Check = Audit['checks'][number];

const useCheckText = () => {
  const { t } = useTranslation('pms');

  return (kind: Check['kind']) =>
    ({
      open_shifts: {
        title: t('audit-open_shifts', 'Cash shifts still open'),
        hint: t('audit-open_shifts-hint', 'Count and close them: the day cannot close before.'),
      },
      pending_arrivals: {
        title: t('audit-pending_arrivals', 'Arrivals not checked in'),
        hint: t('audit-pending_arrivals-hint', 'Check them in, or mark them as no-show.'),
      },
      pending_departures: {
        title: t('audit-pending_departures', 'Departures not checked out'),
        hint: t('audit-pending_departures-hint', 'Check them out, or extend the stay.'),
      },
      pending_payments: {
        title: t('audit-pending_payments', 'Payments not completed'),
        hint: t('audit-pending_payments-hint', 'Payments still waiting from the day.'),
      },
      unsettled_folios: {
        title: t('audit-unsettled_folios', 'Folios left with a balance'),
        hint: t('audit-unsettled_folios-hint', 'Guests who left without settling the bill.'),
      },
      receipt_errors: {
        title: t('audit-receipt_errors', 'Receipts not sent'),
        hint: t('audit-receipt_errors-hint', 'eBarimt receipts that failed; send them again.'),
      },
    })[kind];
};

const RECORD_TYPES = {
  shift: RECORDS.shift.type,
  reservation: RECORDS.reservation.type,
  folio: RECORDS.folio.type,
};

const CheckRow = ({ check }: { check: Check }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const text = useCheckText()(check.kind);
  const clear = check.count === 0;
  const Icon = clear ? IconCircleCheck : check.blocks ? IconLock : IconAlertTriangle;
  const tone = clear ? 'text-success' : check.blocks ? 'text-destructive' : 'text-warning-text';

  return (
    <li className="flex gap-3 py-3">
      <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{text.title}</span>
          <Badge variant={clear ? 'secondary' : check.blocks ? 'destructive' : 'warning'}>
            {check.count}
          </Badge>
          {check.blocks && !clear && (
            <span className="text-sm text-destructive">{t('Must clear')}</span>
          )}
        </div>
        {!clear && <p className="text-sm text-muted-foreground">{text.hint}</p>}
        {check.items.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {check.items.map((item) => (
              <Button
                key={item.id}
                variant="secondary"
                size="sm"
                onClick={() => open({ contentType: RECORD_TYPES[item.record], contentId: item.id })}
              >
                {item.label}
              </Button>
            ))}
            {check.count > check.items.length && (
              <span className="self-center text-sm text-muted-foreground">
                {t('audit-more', '+{{count}} more', { count: check.count - check.items.length })}
              </span>
            )}
          </div>
        )}
      </div>
    </li>
  );
};

/** What still stood open at the end of the day: open shifts block the close, the rest warn. */
export const AuditChecks = ({ checks }: { checks: Check[] }) => {
  const { t } = useTranslation('pms');
  const open = checks.filter((check) => check.count > 0).length;

  return (
    <Group title={t('Checks')} count={open} icon={IconAlertTriangle}>
      <ul className="divide-y">
        {checks.map((check) => (
          <CheckRow key={check.kind} check={check} />
        ))}
      </ul>
    </Group>
  );
};
