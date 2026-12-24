import { IconAlertTriangle, IconCircleCheck, IconListCheck, IconLock } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Checkbox, RecordList, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { GroupAction, RowActions } from '@/days/components/CheckActions.tsx';
import { useCheckText, useExceptionText } from '@/days/hooks/useAuditText.ts';
import type {
  AuditGroup,
  CheckGroup,
  ClearGroup,
  ExceptionKind,
  ReviewGroup,
} from '@/days/utils/auditGroups.ts';

type Item = CheckGroup['items'][number];

interface Scope {
  propertyId: string;
  day: string;
  currency: string;
}

/** Who and where a row is: the guest, the room, and since when it is open or the stay's dates. */
const useItemText = () => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const date = (day: string) => format.date(`${day}T00:00:00`);

  return (item: Item) =>
    [
      item.guest,
      item.room && t('Room {{number}}', { number: item.room }),
      item.since && t('audit-opened', 'Opened {{when}}', { when: format.relative(item.since) }),
      item.checkIn && item.checkOut && `${date(item.checkIn)} – ${date(item.checkOut)}`,
    ]
      .filter(Boolean)
      .join(' · ');
};

/**
 * Every record of a check: the first page the audit carries until the member asks for the rest,
 * then the check's pages from the start, 50 at a time.
 */
const useGroupItems = ({ propertyId, day }: Scope, group: CheckGroup) => {
  const [more, setMore] = useState(false);

  const pages = useInfiniteQuery(
    orpc.day.checkItems.infiniteOptions({
      input: (cursor: string | undefined) => ({ propertyId, day, kind: group.kind, cursor }),
      enabled: more,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const loaded = pages.data?.pages.flatMap((page) => page.items);
  const items = more && loaded ? loaded : group.items;
  const left = group.count - items.length;

  const showMore = () => (more ? void pages.fetchNextPage() : setMore(true));

  return { items, left, showMore, loading: pages.isFetching, error: pages.error };
};

/** One check with something left: its records, each with the fixes it takes, and the check's own. */
const CheckList = ({ scope, group }: { scope: Scope; group: CheckGroup }) => {
  const { t } = useTranslation('pms');
  const text = useCheckText()(group.kind);
  const itemText = useItemText();
  const { items, left, showMore, loading, error } = useGroupItems(scope, group);
  const Icon = group.blocking ? IconLock : IconAlertTriangle;

  return (
    <RecordList.Provider listId={`pms-day-close-${group.kind}`}>
      <RecordList
        groups={[
          {
            id: group.kind,
            label: text.title,
            icon: (
              <Icon
                aria-hidden
                className={group.blocking ? 'text-destructive-text' : 'text-warning-text'}
              />
            ),
            rows: items,
            action: (
              <GroupAction
                kind={group.kind}
                propertyId={scope.propertyId}
                day={scope.day}
                count={group.count}
              />
            ),
          },
        ]}
        rowId={(item) => item.id}
        rowLabel={(item) => item.label}
        selectable={false}
        className="[&_[data-record-row]]:h-auto"
        renderRow={(item) => (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
            <span className="font-medium tabular-nums">{item.label}</span>
            <span className="min-w-0 flex-1 text-muted-foreground wrap-anywhere">
              {itemText(item)}
            </span>
            <span className="ml-auto flex gap-2">
              <RowActions kind={group.kind} item={item} day={scope.day} />
            </span>
          </div>
        )}
      />
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">{text.hint}</span>
        {left > 0 && (
          <Button variant="ghost" size="sm" disabled={loading} onClick={showMore}>
            {t('audit-more', '+{{count}} more', { count: left })}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
    </RecordList.Provider>
  );
};

/** What the close keeps as it stands: each kind is ticked to say it was looked at. */
const ReviewList = ({
  scope,
  group,
  onTick,
}: {
  scope: Scope;
  group: ReviewGroup;
  onTick: (kind: ExceptionKind, ticked: boolean) => void;
}) => {
  const { t } = useTranslation('pms');
  const text = useExceptionText();

  return (
    <RecordList.Provider listId="pms-day-close-review">
      <RecordList
        groups={[
          {
            id: 'review',
            label: t('Exceptions'),
            icon: (
              <IconListCheck
                aria-hidden
                className={group.clear ? 'text-success' : 'text-warning-text'}
              />
            ),
            rows: group.items,
          },
        ]}
        rowId={(exception) => exception.kind}
        rowLabel={(exception) => text(exception.kind).title}
        selectable={false}
        className="[&_[data-record-row]]:h-auto"
        renderRow={(exception) => {
          const id = `pms-day-close-${exception.kind}`;

          return (
            <div className="flex w-full min-w-0 items-start gap-3 py-2 text-sm">
              <Checkbox
                id={id}
                aria-labelledby={`${id}-label`}
                aria-describedby={`${id}-hint`}
                className="mt-0.5"
                checked={exception.ticked}
                onCheckedChange={(checked) => onTick(exception.kind, checked)}
              />
              <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-col">
                <span id={`${id}-label`} className="font-medium">
                  {text(exception.kind).title}
                </span>
                <span id={`${id}-hint`} className="text-xs text-muted-foreground">
                  {text(exception.kind).hint}
                </span>
              </label>
              <span className="text-right tabular-nums">
                {exception.amount === null ? (
                  exception.count
                ) : (
                  <Money amount={exception.amount} currency={scope.currency} />
                )}
              </span>
            </div>
          );
        }}
      />
    </RecordList.Provider>
  );
};

/** The checks with nothing left, named so the member sees what was looked at. */
const ClearList = ({ group }: { group: ClearGroup }) => {
  const { t } = useTranslation('pms');
  const text = useCheckText();

  return (
    <RecordList.Provider listId="pms-day-close-clear">
      <RecordList
        groups={[
          {
            id: 'clear',
            label: t('audit-clear', 'Clear'),
            icon: <IconCircleCheck aria-hidden className="text-success" />,
            rows: group.kinds,
          },
        ]}
        rowId={(kind) => kind}
        rowLabel={(kind) => text(kind).title}
        selectable={false}
        renderRow={(kind) => (
          <span className="text-sm text-muted-foreground">{text(kind).title}</span>
        )}
      />
    </RecordList.Provider>
  );
};

/**
 * The day close as a checklist: what stops it first, each record with its fix on the row, then
 * the warnings, the exceptions to tick, and the clear checks last.
 */
export const AuditChecklist = ({
  scope,
  groups,
  onTick,
}: {
  scope: Scope;
  groups: AuditGroup[];
  onTick: (kind: ExceptionKind, ticked: boolean) => void;
}) => (
  <div className="flex flex-col">
    {groups.map((group) => {
      switch (group.kind) {
        case 'review':
          return <ReviewList key="review" scope={scope} group={group} onTick={onTick} />;
        case 'clear':
          return <ClearList key="clear" group={group} />;
        default:
          return <CheckList key={group.kind} scope={scope} group={group} />;
      }
    })}
  </div>
);
