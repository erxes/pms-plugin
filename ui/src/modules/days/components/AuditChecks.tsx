import { IconAlertTriangle, IconCircleCheck, IconListCheck, IconLock } from '@tabler/icons-react';
import { Badge, Button, useFormat, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useOpenRecordAction } from '~/lib/recordAction.ts';
import { RECORDS } from '~/lib/records.ts';
import { useCheckText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';

type Check = Audit['checks'][number];

type Item = Check['items'][number];

const RECORD_TYPES = {
  shift: RECORDS.shift.type,
  reservation: RECORDS.reservation.type,
  folio: RECORDS.folio.type,
  check: RECORDS.check.type,
};

/** Voids a restaurant check left open: its panel opens on the void form, which asks why. */
const VoidButton = ({ checkId }: { checkId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const openAction = useOpenRecordAction(RECORDS.check);

  if (!can('pms.check.work')) return null;

  return (
    <Button variant="outline" size="sm" onClick={() => openAction(checkId, 'void')}>
      {t('Void check')}
    </Button>
  );
};

/**
 * One record a check found: its number, guest and room, since when it is open, and the buttons
 * that open it to fix and, for a restaurant check, void it.
 */
const ItemRow = ({ item, fix }: { item: Item; fix: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { open } = useOpenRecord();
  const openRecord = () => open({ contentType: RECORD_TYPES[item.record], contentId: item.id });

  const who = [
    item.guest,
    item.room && t('Room {{number}}', { number: item.room }),
    item.since && t('audit-opened', 'Opened {{when}}', { when: format.relative(item.since) }),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
      <span className="font-medium tabular-nums">{item.label}</span>
      {who && (
        <span
          className="min-w-0 flex-1 text-muted-foreground"
          title={item.since ? format.dateTime(item.since) : undefined}
        >
          {who}
        </span>
      )}
      <div className="ml-auto flex gap-2">
        <Button variant="secondary" size="sm" onClick={openRecord}>
          {fix}
        </Button>
        {item.record === 'check' && <VoidButton checkId={item.id} />}
      </div>
    </li>
  );
};

const CheckRow = ({ check }: { check: Check }) => {
  const { t } = useTranslation('pms');
  const text = useCheckText()(check.kind);
  const Icon = check.blocks ? IconLock : IconAlertTriangle;

  return (
    <li className="flex gap-3 px-4 py-3">
      <Icon
        className={`mt-0.5 size-5 shrink-0 ${check.blocks ? 'text-destructive-text' : 'text-warning-text'}`}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{text.title}</span>
          <Badge variant="secondary">{check.count}</Badge>
          <Badge variant={check.blocks ? 'destructive' : 'warning'} className="ml-auto">
            {check.blocks
              ? t('audit-blocks', 'Blocks the close')
              : t('audit-warns', 'Warning only')}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{text.hint}</p>
        {check.items.length > 0 && (
          <ul className="divide-y">
            {check.items.map((item) => (
              <ItemRow key={item.id} item={item} fix={text.fix} />
            ))}
          </ul>
        )}
        {check.count > check.items.length && (
          <span className="text-sm text-muted-foreground">
            {t('audit-more', '+{{count}} more', { count: check.count - check.items.length })}
          </span>
        )}
      </div>
    </li>
  );
};

/** The checks with nothing open, named on one line so the open ones stand out. */
const ClearChecks = ({ checks }: { checks: Check[] }) => {
  const { t } = useTranslation('pms');
  const checkText = useCheckText();

  return (
    <li className="flex gap-3 px-4 py-3">
      <IconCircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <span className="font-medium">{t('audit-clear', 'Clear')}</span>
        {checks.map((check) => (
          <Badge key={check.kind} variant="secondary">
            {checkText(check.kind).title}
          </Badge>
        ))}
      </div>
    </li>
  );
};

/**
 * What still stands open at the end of the day, the checks that block the close first; the
 * checks with nothing open share one line.
 */
export const AuditChecks = ({ checks }: { checks: Check[] }) => {
  const { t } = useTranslation('pms');
  const open = checks.filter((check) => check.count > 0);
  const clear = checks.filter((check) => check.count === 0);

  return (
    <Group title={t('Audit checks')} count={open.length || undefined} icon={IconListCheck}>
      <ul className="divide-y">
        {[...open.filter((check) => check.blocks), ...open.filter((check) => !check.blocks)].map(
          (check) => (
            <CheckRow key={check.kind} check={check} />
          ),
        )}
        {clear.length > 0 && <ClearChecks checks={clear} />}
      </ul>
    </Group>
  );
};
