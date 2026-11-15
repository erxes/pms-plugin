import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Input } from 'erxes-ui';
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

export const PolicyFields = ({ tiers }: { tiers: Tier[] }) => {
  const { t } = useTranslation('pms');
  const [rows, setRows] = useState(() => tiers.map(rowOf));

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{t('Cancellation policy')}</span>
      <p className="text-xs text-muted-foreground">
        {t(
          'policy-hint',
          'Cancelling this many days or fewer before arrival costs this share of the stay.',
        )}
      </p>
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-2">
          <Input
            name="withinDays"
            type="number"
            min={0}
            max={3650}
            required
            aria-label={t('Days before arrival')}
            placeholder={t('Days')}
            defaultValue={row.withinDays}
          />
          <Input
            name="penaltyPercent"
            type="number"
            min={0}
            max={100}
            required
            aria-label={t('Penalty %')}
            placeholder={t('Penalty %')}
            defaultValue={row.penaltyPercent}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('Remove tier')}
            onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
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
          onClick={() =>
            setRows((current) => [...current, rowOf({ withinDays: 0, penaltyPercent: 100 })])
          }
        >
          <IconPlus />
          {t('Add tier')}
        </Button>
      </div>
    </div>
  );
};

export const PolicyText = ({ tiers }: { tiers: Tier[] }) => {
  const { t } = useTranslation('pms');

  if (!tiers.length) return t('Free cancellation');

  return tiers
    .map((tier) =>
      t('policy-tier', '{{penalty}}% within {{days}} days', {
        penalty: tier.penaltyPercent,
        days: tier.withinDays,
      }),
    )
    .join(', ');
};
