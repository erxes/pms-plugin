import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, InputGroup } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface Tier {
  withinDays: number;
  penaltyPercent: number;
}

interface Row extends Tier {
  key: string;
}

const numberOf = (value: FormDataEntryValue | undefined) =>
  typeof value === 'string' && value.trim() ? Number.parseInt(value, 10) : 0;

export const policyOf = (form: FormData): Tier[] => {
  const penalties = form.getAll('penaltyPercent');

  return form.getAll('withinDays').map((days, index) => ({
    withinDays: numberOf(days),
    penaltyPercent: numberOf(penalties[index]),
  }));
};

const rowOf = (tier: Tier): Row => ({ ...tier, key: crypto.randomUUID() });

const nextTier = (rows: Row[]): Tier => {
  const longest = Math.max(-1, ...rows.map((row) => row.withinDays));

  return longest < 0
    ? { withinDays: 1, penaltyPercent: 100 }
    : { withinDays: longest + 7, penaltyPercent: 50 };
};

const PolicySummary = ({ tiers, whenEmpty }: { tiers: Tier[]; whenEmpty?: string }) => {
  const { t } = useTranslation('pms');

  const sorted = tiers
    .filter(
      (tier, index, all) =>
        all.findIndex((other) => other.withinDays === tier.withinDays) === index,
    )
    .toSorted((a, b) => a.withinDays - b.withinDays);

  if (sorted.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {whenEmpty ?? t('policy-free', 'Guests can cancel for free at any time.')}
      </p>
    );
  }

  const longest = sorted.at(-1)?.withinDays ?? 0;

  const lines = sorted.map((tier, index) => {
    const from = index === 0 ? 0 : (sorted[index - 1]?.withinDays ?? 0) + 1;

    const when =
      tier.withinDays === 0
        ? t('policy-arrival-day', 'On the arrival day')
        : from === tier.withinDays
          ? t('policy-day', 'Day {{count}} before arrival', { count: from })
          : t('policy-range', 'Days {{from}} to {{to}} before arrival', {
              from,
              to: tier.withinDays,
            });

    const cost =
      tier.penaltyPercent === 0
        ? t('policy-cost-free', 'free')
        : t('policy-cost', '{{percent}}% of the stay', { percent: tier.penaltyPercent });

    return { key: tier.withinDays, when, cost };
  });

  return (
    <ul className="flex flex-col gap-1 rounded-md bg-muted/50 p-3 text-sm">
      <li className="flex justify-between gap-4">
        <span className="text-muted-foreground">
          {t('policy-earlier', 'Earlier than day {{count}} before arrival', { count: longest })}
        </span>
        <span>{t('policy-cost-free', 'free')}</span>
      </li>
      {lines.toReversed().map((line) => (
        <li key={line.key} className="flex justify-between gap-4">
          <span className="text-muted-foreground">{line.when}</span>
          <span>{line.cost}</span>
        </li>
      ))}
    </ul>
  );
};

const PolicyRow = ({
  row,
  disabled,
  onEdit,
  onRemove,
}: {
  row: Row;
  disabled?: boolean;
  onEdit: (patch: Partial<Tier>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center gap-2">
      <InputGroup className="flex-1">
        <InputGroup.Input
          name="withinDays"
          type="number"
          inputMode="numeric"
          min={0}
          max={3650}
          required
          disabled={disabled}
          aria-label={t('Days before arrival')}
          value={row.withinDays}
          onChange={(event) => onEdit({ withinDays: numberOf(event.target.value) })}
        />
        <InputGroup.Addon align="end">{t('days before')}</InputGroup.Addon>
      </InputGroup>
      <InputGroup className="flex-1">
        <InputGroup.Input
          name="penaltyPercent"
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          required
          disabled={disabled}
          aria-label={t('Penalty %')}
          value={row.penaltyPercent}
          onChange={(event) => onEdit({ penaltyPercent: numberOf(event.target.value) })}
        />
        <InputGroup.Addon align="end">{t('% of stay')}</InputGroup.Addon>
      </InputGroup>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={disabled}
        aria-label={t('Remove tier')}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </div>
  );
};

export const PolicyFields = ({
  tiers,
  disabled,
  whenEmpty,
  onChange,
}: {
  tiers: Tier[];
  disabled?: boolean;
  whenEmpty?: string;
  onChange?: (tiers: Tier[]) => void;
}) => {
  const { t } = useTranslation('pms');
  const [rows, setRows] = useState(() => tiers.map(rowOf));

  const change = (next: Row[]) => {
    setRows(next);
    onChange?.(next.map(({ withinDays, penaltyPercent }) => ({ withinDays, penaltyPercent })));
  };

  const add = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      onClick={() => change([...rows, rowOf(nextTier(rows))])}
    >
      <IconPlus />
      {t('Add tier')}
    </Button>
  );

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-md border border-dashed p-4">
        <PolicySummary tiers={rows} whenEmpty={whenEmpty} />
        {add}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => (
        <PolicyRow
          key={row.key}
          row={row}
          disabled={disabled}
          onEdit={(patch) =>
            change(rows.map((item) => (item.key === row.key ? { ...item, ...patch } : item)))
          }
          onRemove={() => change(rows.filter((item) => item.key !== row.key))}
        />
      ))}
      <div>{add}</div>
      <PolicySummary tiers={rows} whenEmpty={whenEmpty} />
    </div>
  );
};
