import {
  IconAlertCircle,
  IconCalendarExclamation,
  IconHourglass,
  IconLock,
} from '@tabler/icons-react';
import { Alert, Button, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { useCheckText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';

interface Props {
  propertyId: string;
  audit: Audit;
  onPick: (day: string) => void;
}

/** A closed day: who closed it and when, or the reopen that waits for approval. */
const ClosedAlert = ({ propertyId, audit }: Props) => {
  const { t } = useTranslation('pms');
  const { close, reopenAsked } = audit;

  if (reopenAsked) {
    return (
      <Alert variant="warning">
        <IconHourglass aria-hidden />
        <Alert.Title>{t('audit-reopen-asked', 'Reopen waits for approval:')}</Alert.Title>
        <Alert.Description>
          <span>
            <MemberName id={reopenAsked.requestedBy} />
            {' · '}
            {reopenAsked.reason}
          </span>
        </Alert.Description>
      </Alert>
    );
  }

  return (
    <Alert>
      <IconLock aria-hidden />
      <Alert.Title>{t('Day closed')}</Alert.Title>
      <Alert.Description>
        {close ? (
          <span>
            {close.closedBy ? (
              <MemberName id={close.closedBy} />
            ) : (
              t('audit-closed-automatically', 'Closed on its own')
            )}
            {' · '}
            <DateTimeText value={close.createdAt} propertyId={propertyId} />
          </span>
        ) : (
          t(
            'audit-locked-before-first',
            'Days before the first close locked with it, so this day has no close of its own.',
          )
        )}
      </Alert.Description>
    </Alert>
  );
};

/** The last attempt at closing the open day, refused: who tried, when, and what stood. */
const RefusedAlert = ({ propertyId, audit }: Props) => {
  const { t } = useTranslation('pms');
  const checkText = useCheckText();
  const [last] = audit.attempts;

  if (!last) return null;

  const reasons = last.reasons.map((check) => checkText(check.kind).title).join(', ');

  return (
    <Alert variant="destructive">
      <IconAlertCircle aria-hidden />
      <Alert.Title>
        {last.attemptedBy
          ? t('audit-failed', 'Close failed: {{reasons}}', { reasons })
          : t('audit-failed-automatically', 'Automatic close failed: {{reasons}}', { reasons })}
      </Alert.Title>
      <Alert.Description>
        <span>
          {last.attemptedBy && (
            <>
              <MemberName id={last.attemptedBy} />
              {' · '}
            </>
          )}
          <DateTimeText value={last.createdAt} propertyId={propertyId} />
        </span>
      </Alert.Description>
    </Alert>
  );
};

/** How many ended days are still open, with the way to the first of them. */
const BehindAlert = ({ audit, onPick }: Props) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <Alert variant="warning">
      <IconCalendarExclamation aria-hidden />
      <Alert.Title>
        {audit.behind === 1
          ? t('audit-behind-one', 'The business date is 1 day behind')
          : t('audit-behind', 'The business date is {{count}} days behind', {
              count: audit.behind,
            })}
      </Alert.Title>
      <Alert.Description>
        <div className="flex flex-wrap items-center gap-2">
          {t('audit-behind-hint', 'Close each day in order, from the first still open.')}
          {audit.day !== audit.nextDay && (
            <Button variant="outline" size="sm" onClick={() => onPick(audit.nextDay)}>
              {t('audit-go-next', 'Go to {{day}}', {
                day: format.date(`${audit.nextDay}T00:00:00`),
              })}
            </Button>
          )}
        </div>
      </Alert.Description>
    </Alert>
  );
};

/**
 * The one line on the day's state: closed, or the reopen it waits for; while open, the last
 * close refused, else how far the business date is behind. Nothing when the open day is on time.
 */
export const DayAlert = (props: Props) => {
  const { audit } = props;
  const refused = audit.attempts[0]?.closed === false;

  if (audit.locked) return <ClosedAlert {...props} />;

  if (refused) return <RefusedAlert {...props} />;

  if (audit.behind > 0) return <BehindAlert {...props} />;

  return null;
};
