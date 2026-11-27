import { IconRefresh } from '@tabler/icons-react';
import { matchQuery, type QueryKey, useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Button, cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** Refetches the page's queries; spins while any of them is loading. */
export const RefreshButton = ({ queryKeys }: { queryKeys: QueryKey[] }) => {
  const { t } = useTranslation('pms');
  const queryClient = useQueryClient();

  const fetching =
    useIsFetching({
      predicate: (query) => queryKeys.some((queryKey) => matchQuery({ queryKey }, query)),
    }) > 0;

  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={t('Refresh')}
      title={t('Refresh')}
      disabled={fetching}
      onClick={() => {
        for (const queryKey of queryKeys) void queryClient.invalidateQueries({ queryKey });
      }}
    >
      <IconRefresh className={cn(fetching && 'animate-spin')} />
    </Button>
  );
};
