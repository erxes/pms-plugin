import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { label } from '../lib/format.ts';

export const StatusFilter = <S extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly S[];
  value: readonly S[];
  onChange: (next: S[]) => void;
}) => {
  const { t } = useTranslation('pms');

  const toggle = (status: S) =>
    onChange(
      value.includes(status) ? value.filter((chosen) => chosen !== status) : [...value, status],
    );

  return (
    <div className="flex flex-wrap gap-1">
      {options.map((status) => (
        <Button
          key={status}
          size="sm"
          variant={value.includes(status) ? 'secondary' : 'ghost'}
          aria-pressed={value.includes(status)}
          onClick={() => toggle(status)}
        >
          {t(label(status))}
        </Button>
      ))}
    </div>
  );
};

export const LoadMore = ({
  more,
  loading,
  onMore,
}: {
  more: boolean;
  loading: boolean;
  onMore: () => void;
}) => {
  const { t } = useTranslation('pms');

  return more ? (
    <div>
      <Button variant="outline" disabled={loading} onClick={onMore}>
        {t('Load more')}
      </Button>
    </div>
  ) : null;
};
