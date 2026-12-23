import { Checkbox } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_BRANCHES } from '@/mto/forms/answers.ts';
import type { MtoRegistration } from '@/mto/hooks/useMto.ts';
import { TILE } from './AnswerInput.tsx';

export const BranchPicker = ({
  branches,
  value,
  onChange,
}: {
  branches: MtoRegistration['branches'];
  value: string[];
  onChange: (ids: string[]) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const full = value.length >= MAX_BRANCHES;

  return (
    <section className="grid gap-3 border-t pt-5" aria-labelledby={id}>
      <h4 id={id} className="text-sm font-semibold text-muted-foreground">
        {t('mto-branches', 'Branch associations')}
      </h4>
      <div className="flex items-center justify-between gap-3 rounded-lg bg-primary/5 px-4 py-3 text-sm">
        <span className="text-muted-foreground">
          {t('mto-branches-hint', 'Choose up to {{max}}.', { max: MAX_BRANCHES })}
        </span>
        <span className="font-semibold text-primary-text tabular-nums">
          {value.length} / {MAX_BRANCHES}
        </span>
      </div>
      {branches.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('mto-no-branches', 'MTO has no branch association for this membership type.')}
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {branches.map((branch) => {
            const chosen = value.includes(branch.id);

            return (
              <label key={branch.id} className={TILE}>
                <Checkbox
                  className="mt-0.5"
                  checked={chosen}
                  disabled={!chosen && full}
                  onCheckedChange={(checked) =>
                    onChange(
                      checked ? [...value, branch.id] : value.filter((item) => item !== branch.id),
                    )
                  }
                />
                <span className="min-w-0 wrap-break-word">{branch.name}</span>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
};
