import { IconClock, IconPlus, IconTrash } from '@tabler/icons-react';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { TimeSelect } from '~/components/DateRows.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';

/** A property keeps at most this many shift times. */
const MOST = 12;

interface Period {
  name: string;
  startsAt: string;
  endsAt: string;
}

export type PeriodRow = Period & { key: string };

const rowOf = (period: Period): PeriodRow => ({ ...period, key: crypto.randomUUID() });

const usable = (row: Period) => row.name.trim() !== '' && row.startsAt !== row.endsAt;

/** When a shift runs: one ending before it starts ends the next day. */
const PeriodSpan = ({ row }: { row: Period }) => {
  const { t } = useTranslation('pms');
  const times = { start: row.startsAt, end: row.endsAt };

  if (row.startsAt === row.endsAt) {
    return (
      <p role="alert" className="text-sm text-destructive-text">
        {t('shift-same-times', 'A shift ends at another time than it starts')}
      </p>
    );
  }

  return (
    <p className="text-xs text-muted-foreground">
      {row.endsAt < row.startsAt
        ? t('shift-overnight', '{{start}} – {{end}} (next day)', times)
        : t('shift-span', '{{start}} – {{end}}', times)}
    </p>
  );
};

const PeriodLine = ({
  row,
  disabled,
  onEdit,
  onRemove,
}: {
  row: PeriodRow;
  disabled?: boolean;
  onEdit: (patch: Partial<Period>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex items-center gap-2">
        <Input
          className="min-w-0 flex-1"
          aria-label={t('Shift name')}
          placeholder={t('shift-name-example', 'Day')}
          maxLength={200}
          disabled={disabled}
          value={row.name}
          onChange={(event) => onEdit({ name: event.target.value })}
        />
        <TimeSelect
          className="w-24 shrink-0"
          aria-label={t('Starts at')}
          disabled={disabled}
          value={row.startsAt}
          onChange={(startsAt) => onEdit({ startsAt })}
        />
        <TimeSelect
          className="w-24 shrink-0"
          aria-label={t('Ends at')}
          disabled={disabled}
          value={row.endsAt}
          onChange={(endsAt) => onEdit({ endsAt })}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={t('Remove shift time')}
          onClick={onRemove}
        >
          <IconTrash />
        </Button>
      </div>
      <PeriodSpan row={row} />
    </li>
  );
};

/** The shift times being edited: each row's name, start and end, and when it runs. */
export const PeriodRows = ({
  rows,
  disabled = false,
  onChange,
}: {
  rows: PeriodRow[];
  disabled?: boolean;
  onChange: (rows: PeriodRow[]) => void;
}) => {
  const { t } = useTranslation('pms');

  const add = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled || rows.length >= MOST}
      onClick={() => {
        const last = rows.at(-1);

        onChange([
          ...rows,
          rowOf({ name: '', startsAt: last?.endsAt ?? '08:00', endsAt: last?.startsAt ?? '20:00' }),
        ]);
      }}
    >
      <IconPlus />
      {t('Add shift time')}
    </Button>
  );

  if (rows.length === 0) {
    return (
      <Blank
        icon={IconClock}
        title={t('no-shift-times', 'No shift times')}
        hint={t(
          'no-shift-times-hint',
          'A shift opened without them has no planned end, so it never shows as overdue.',
        )}
        action={add}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y">
        {rows.map((row) => (
          <PeriodLine
            key={row.key}
            row={row}
            disabled={disabled}
            onEdit={(patch) =>
              onChange(rows.map((item) => (item.key === row.key ? { ...item, ...patch } : item)))
            }
            onRemove={() => onChange(rows.filter((item) => item.key !== row.key))}
          />
        ))}
      </ul>
      <div>{add}</div>
    </div>
  );
};

const PeriodsForm = ({ propertyId, periods }: { propertyId: string; periods: Period[] }) => {
  const { t } = useTranslation('pms');
  const { readOnly } = useAccess();
  const [rows, setRows] = useState(() => periods.map(rowOf));
  const [changed, setChanged] = useState(false);
  const save = useMutation(orpc.shiftPeriod.save.mutationOptions(useAfterChange()));

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      aria-label={t('Shift times')}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(
          {
            propertyId,
            periods: rows.map(({ name, startsAt, endsAt }) => ({
              name: name.trim(),
              startsAt,
              endsAt,
            })),
          },
          { onSuccess: () => setChanged(false) },
        );
      }}
    >
      <PeriodRows
        rows={rows}
        disabled={readOnly || save.isPending}
        onChange={(next) => {
          setRows(next);
          setChanged(true);
        }}
      />
      {!readOnly && (
        <Button
          type="submit"
          size="sm"
          className="self-end"
          disabled={!changed || save.isPending || !rows.every(usable)}
        >
          {t('Save')}
        </Button>
      )}
    </form>
  );
};

/** Settings › Cash shifts › Shift times: when the property's shifts run, in its local time. */
export const ShiftPeriods = ({ propertyId }: { propertyId: string | undefined }) => {
  const { t } = useTranslation('pms');

  const list = useQuery(
    orpc.shiftPeriod.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  return (
    <Section
      id="shifts"
      title={t('Shift times')}
      description={t(
        'shift-times-hint',
        'A shift opened in one of these times is due to close at its end; after that it shows as overdue. Times are the property’s local time.',
      )}
    >
      <ErrorText error={list.error} />
      {propertyId && list.data ? (
        <PeriodsForm key={propertyId} propertyId={propertyId} periods={list.data.items} />
      ) : (
        !list.error && <Skeleton className="h-24 w-full" />
      )}
    </Section>
  );
};
