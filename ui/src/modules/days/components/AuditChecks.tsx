import { IconAlertTriangle, IconCircleCheck, IconListCheck, IconLock } from '@tabler/icons-react';
import { Badge, Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useCheckText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';

type Check = Audit['checks'][number];

type Item = Check['items'][number];

const RECORD_TYPES = {
  shift: RECORDS.shift.type,
  reservation: RECORDS.reservation.type,
  folio: RECORDS.folio.type,
};

/** One record a check found: its number, guest and room, and the button that opens it to fix. */
const ItemRow = ({ item, fix }: { item: Item; fix: string }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const openRecord = () => open({ contentType: RECORD_TYPES[item.record], contentId: item.id });

  const who = [item.guest, item.room && t('Room {{number}}', { number: item.room })]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
      <span className="font-medium tabular-nums">{item.label}</span>
      {who && <span className="min-w-0 flex-1 text-muted-foreground">{who}</span>}
      <Button variant="secondary" size="sm" className="ml-auto" onClick={openRecord}>
        {fix}
      </Button>
    </li>
  );
};

const CheckRow = ({ check }: { check: Check }) => {
  const { t } = useTranslation('pms');
  const text = useCheckText()(check.kind);
  const clear = check.count === 0;
  const Icon = clear ? IconCircleCheck : check.blocks ? IconLock : IconAlertTriangle;
  const tone = clear ? 'text-success' : check.blocks ? 'text-destructive' : 'text-warning-text';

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
              className={`text-sm ${check.blocks ? 'text-destructive' : 'text-muted-foreground'}`}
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
