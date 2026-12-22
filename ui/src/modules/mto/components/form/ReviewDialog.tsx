import { IconArrowLeft, IconSend } from '@tabler/icons-react';
import { Button, Dialog, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Answers, Locations, Tab } from '@/mto/forms/answers.ts';
import {
  type ReviewAnswer,
  type ReviewContext,
  type ReviewGroup,
  reviewOf,
} from '@/mto/forms/review.ts';

const NONE = '—';

const AnswerList = ({ answers }: { answers: ReviewAnswer[] }) => (
  <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
    {answers.map(({ key, label, text }) => (
      <div key={key} className="grid min-w-0 content-start gap-0.5">
        <dt className="text-muted-foreground wrap-break-word">{label}</dt>
        <dd className="wrap-break-word whitespace-pre-line">{text ?? NONE}</dd>
      </div>
    ))}
  </dl>
);

const GroupReview = ({ group, showTitle }: { group: ReviewGroup; showTitle: boolean }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid gap-2">
      {showTitle && group.title && (
        <h5 className="text-sm font-semibold text-muted-foreground">{group.title}</h5>
      )}
      {group.repeat && group.rows.length === 0 && <p className="text-sm">{NONE}</p>}
      {group.rows.map((row, index) => (
        <div key={row.key} className="grid gap-2 border-b pb-2 last:border-b-0 last:pb-0">
          {group.repeat && (
            <p className="text-xs font-medium text-muted-foreground">
              {t('mto-review-entry', 'Entry {{number}}', { number: index + 1 })}
            </p>
          )}
          <AnswerList answers={row.answers} />
        </div>
      ))}
    </div>
  );
};

const useReviewContext = (locations: Locations, names: Record<string, string>): ReviewContext => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return {
    locations,
    names,
    yes: t('Yes'),
    no: t('No'),
    subdistrict: (number, capital) =>
      capital
        ? t('mto-khoroo', 'Khoroo {{number}}', { number })
        : t('mto-bag', 'Bag {{number}}', { number }),
    day: (isoDay) => format.date(`${isoDay}T00:00:00`),
  };
};

/** The answers as text, read before they go to MTO: back to edit, or send. */
export const ReviewDialog = ({
  open,
  tabs,
  answers,
  names,
  locations,
  branches,
  renewal,
  sending,
  onClose,
  onSubmit,
}: {
  open: boolean;
  tabs: Tab[];
  answers: Answers;
  names: Record<string, string>;
  locations: Locations;
  /** The chosen branch associations' names, or null when the form doesn't ask for them. */
  branches: string[] | null;
  renewal: boolean;
  sending: boolean;
  onClose: () => void;
  onSubmit: () => void;
}) => {
  const { t } = useTranslation('pms');
  const context = useReviewContext(locations, names);
  const review = open ? reviewOf(tabs, answers, context) : [];

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Content className="sm:max-w-2xl">
        <div className="flex min-h-0 flex-col gap-4">
          <Dialog.Header>
            <Dialog.Title>{t('mto-review-title', 'Check your answers')}</Dialog.Title>
            <Dialog.Description>
              {renewal
                ? t('mto-review-renewal-hint', 'This is the renewal form MTO will get.')
                : t('mto-review-hint', 'This is the registration MTO will get.')}
            </Dialog.Description>
          </Dialog.Header>
          <div className="styled-scroll grid max-h-160 gap-5 overflow-y-auto pr-1">
            {review.map((tab) => (
              <section key={tab.key} className="grid gap-3">
                <h4 className="font-semibold">{tab.title}</h4>
                {tab.groups.map((group) => (
                  <GroupReview
                    key={group.key}
                    group={group}
                    showTitle={group.title.trim() !== tab.title.trim()}
                  />
                ))}
              </section>
            ))}
            {branches && (
              <section className="grid gap-2">
                <h4 className="font-semibold">{t('mto-branches', 'Branch associations')}</h4>
                <p className="text-sm">{branches.length > 0 ? branches.join(', ') : NONE}</p>
              </section>
            )}
          </div>
          <Dialog.Footer>
            <Button variant="outline" disabled={sending} onClick={onClose}>
              <IconArrowLeft />
              {t('mto-review-back', 'Back to edit')}
            </Button>
            <Button disabled={sending} onClick={onSubmit}>
              <IconSend />
              {t('mto-review-submit', 'Submit')}
            </Button>
          </Dialog.Footer>
        </div>
      </Dialog.Content>
    </Dialog>
  );
};
