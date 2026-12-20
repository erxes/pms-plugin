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
  const clear = check.count === 0;
  const Icon = clear ? IconCircleCheck : check.blocks ? IconLock : IconAlertTriangle;

  const tone = clear
    ? 'text-success'
    : check.blocks
      ? 'text-destructive-text'
      : 'text-warning-text';

  return (
    <li className="flex gap-3 px-4 py-3">
      <Icon className={`mt-0.5 size-5 shrink-0 ${tone}`} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{text.title}</span>
          <Badge variant={clear ? 'secondary' : check.blocks ? 'destructive' : 'warning'}>
            {check.count}
          </Badge>
          {!clear && (
            <span
              className={`text-sm ${check.blocks ? 'text-destructive-text' : 'text-muted-foreground'}`}
            >
              {check.blocks ? t('Must clear') : t('audit-warns', 'Does not block the close')}
            </span>
          )}
        </div>
        {!clear && <p className="text-sm text-muted-foreground">{text.hint}</p>}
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

/** What still stood open at the end of the day: the mandatory checks block the close. */
export const AuditChecks = ({ checks }: { checks: Check[] }) => {
  const { t } = useTranslation('pms');
  const open = checks.filter((check) => check.count > 0).length;

  return (
    <Group title={t('Audit checks', 'Checks')} count={open} icon={IconListCheck}>
      <ul className="divide-y">
        {checks.map((check) => (
          <CheckRow key={check.kind} check={check} />
        ))}
      </ul>
    </Group>
  );
};
