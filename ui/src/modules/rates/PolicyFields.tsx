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

export const PolicyFields = ({
  tiers,
  disabled,
  onChange,
}: {
  tiers: Tier[];
  disabled?: boolean;
  onChange?: (tiers: Tier[]) => void;
}) => {
  const { t } = useTranslation('pms');
  const [rows, setRows] = useState(() => tiers.map(rowOf));

  const change = (next: Row[]) => {
    setRows(next);
    onChange?.(next.map(({ withinDays, penaltyPercent }) => ({ withinDays, penaltyPercent })));
  };

  const edit = (key: string, patch: Partial<Tier>) =>
    change(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-2">
          <InputGroup>
            <InputGroup.Input
              name="withinDays"
              type="number"
              min={0}
              max={3650}
              required
              disabled={disabled}
              aria-label={t('Days before arrival')}
              value={row.withinDays}
              onChange={(event) => edit(row.key, { withinDays: numberOf(event.target.value) })}
            />
            <InputGroup.Addon align="end">{t('days before')}</InputGroup.Addon>
          </InputGroup>
          <InputGroup>
            <InputGroup.Input
              name="penaltyPercent"
              type="number"
              min={0}
              max={100}
              required
              disabled={disabled}
              aria-label={t('Penalty %')}
              value={row.penaltyPercent}
              onChange={(event) => edit(row.key, { penaltyPercent: numberOf(event.target.value) })}
            />
            <InputGroup.Addon align="end">%</InputGroup.Addon>
          </InputGroup>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled}
            aria-label={t('Remove tier')}
            onClick={() => change(rows.filter((item) => item.key !== row.key))}
          >
            <IconTrash />
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => change([...rows, rowOf({ withinDays: 0, penaltyPercent: 100 })])}
        >
          <IconPlus />
          {t('Add tier')}
        </Button>
      </div>
    </div>
  );
};
