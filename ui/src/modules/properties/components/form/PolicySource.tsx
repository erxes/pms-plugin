import { Badge } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Property } from '~/lib/api.ts';

type Sources = Property['policy']['sources'];

/** Where a rule's value comes from: the property, or the workspace default, shown with its value. */
export const PolicySource = ({
  source,
  value,
  hint,
}: {
  source: Sources[keyof Sources];
  value: ReactNode;
  hint?: string;
}) => {
  const { t } = useTranslation('pms');
  const own = source === 'property';

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge size="sm" variant={own ? 'info' : 'muted'}>
        {own ? t('This property') : t('Workspace default')}
      </Badge>
      {!own && value}
      {hint && <span>· {hint}</span>}
    </span>
  );
};
