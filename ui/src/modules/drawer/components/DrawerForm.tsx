import { useQueryClient } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useInvalidField } from '~/lib/errors.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsavedForm } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';

/** A refused command can mean another cashier changed the drawer while the form was open. */
export const useDrawerChange = (done: () => void) => {
  const client = useQueryClient();
  const after = useAfterChange();
  const current = { queryKey: orpc.drawer.current.key() };

  return {
    onSuccess: async (result: { id: string }) => {
      after.onSuccess(result);
      await client.refetchQueries(current, { cancelRefetch: false });
      done();
    },
    onError: (error: Error) => {
      after.onError(error);
      void client.invalidateQueries(current);
    },
  };
};

export const DrawerForm = ({
  label,
  pending,
  available,
  blocked,
  error,
  save,
  done,
  children,
}: {
  label: string;
  pending: boolean;
  available: boolean;
  blocked?: boolean;
  error: unknown;
  save: (data: FormData) => void;
  done: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const form = useUnsavedForm();
  const showInvalid = useInvalidField();
  const disabled = pending || !available || blocked;

  return (
    <form
      {...form.props}
      aria-label={label}
      aria-busy={pending}
      className="space-y-3 border-t pt-3"
      onInvalidCapture={showInvalid}
      onSubmit={(event) => {
        event.preventDefault();

        if (!disabled) save(new FormData(event.currentTarget));
      }}
    >
      <fieldset disabled={pending} className="max-w-2xl space-y-2">
        <legend className="mb-2 text-sm font-semibold">{label}</legend>
        {children}
      </fieldset>
      {!available && (
        <p role="alert" className="text-sm text-warning-text">
          {t(
            'drawer-form-no-longer-available',
            'The shift changed. Close this form to see the available actions.',
          )}
        </p>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={disabled}>
          {label}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={done}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  );
};
