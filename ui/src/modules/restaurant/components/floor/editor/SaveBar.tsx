import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

/** Discard and Save at a plan's foot, with what stops the save beside them. */
export const SaveBar = ({
  dirty,
  saving,
  allowed,
  problem = null,
  onDiscard,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  /** Whether the member may save the plan. */
  allowed: boolean;
  problem?: string | null;
  onDiscard: () => void;
  onSave: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center justify-end gap-2 border-t bg-background px-4 py-2">
      {problem && (
        <p role="alert" className="mr-auto truncate text-sm text-destructive-text">
          {problem}
        </p>
      )}
      <Button variant="ghost" disabled={!dirty || saving} onClick={onDiscard}>
        {t('Discard')}
      </Button>
      <Button disabled={!allowed || !dirty || saving || Boolean(problem)} onClick={onSave}>
        {t('Save')}
      </Button>
    </div>
  );
};
