import { PanelFormLayout, toast } from 'erxes-ui';
import { Fragment, type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePanelSaveButton } from '~/hooks/usePanelSaveButton.ts';
import { toastError, useErrorText, useInvalidField } from '~/lib/errors.ts';
import { useUnsavedForm } from '~/lib/unsaved.ts';
import { ErrorText } from './Page.tsx';

/** Save returns the write, or nothing when local validation refuses it. Named actions such as
 * Check in can run with their defaults and handle their own completion. */
type Submission =
  | { submit?: string; save: (form: FormData) => Promise<unknown> | undefined }
  | { submit: string; save: (form: FormData) => void };

type PanelFormProps = Submission & {
  onCancel?: () => void;
  pending: boolean;
  error: unknown;
  saveLabel?: string;
  /** Changes held outside named form fields, such as the weekly service hours. */
  changed?: boolean;
  readOnly?: boolean;
  next?: string;
  children: ReactNode;
};

const EditableForm = ({
  save,
  onCancel,
  pending,
  error,
  submit,
  saveLabel,
  changed = false,
  next,
  children,
}: PanelFormProps) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const form = useUnsavedForm(changed);
  const saving = useRef(false);
  const [round, setRound] = useState(0);
  const [tries, setTries] = useState(0);
  const showInvalid = useInvalidField();
  const isSave = submit === undefined;
  const disabled = () => pending || (isSave && !changed && !form.unsaved());
  const refresh = usePanelSaveButton(form.element, disabled, isSave);

  const send = async (data: FormData) => {
    if (saving.current || disabled()) return;

    saving.current = true;
    setTries((count) => count + 1);

    try {
      const write = save(data);

      if (!write) {
        if (!isSave) form.settle();

        return;
      }

      await write;
      form.settle(data);
      refresh();

      if (isSave) toast({ variant: 'success', title: t('Changes saved') });
    } catch (cause) {
      toastError(errorText(cause));
    } finally {
      saving.current = false;
    }
  };

  return (
    <form
      {...form.props}
      className="flex min-h-0 flex-1 flex-col"
      onInvalidCapture={showInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        void send(new FormData(event.currentTarget));
      }}
    >
      <PanelFormLayout
        onCancel={() => {
          form.settle();

          if (onCancel) return onCancel();

          form.reset();
          setRound((value) => value + 1);
        }}
        saving={pending}
        saveLabel={submit ?? saveLabel}
      >
        <Fragment key={round}>{children}</Fragment>
        {next && <p className="pt-2 text-xs text-muted-foreground">{next}</p>}
        <ErrorText error={error} tries={tries} />
      </PanelFormLayout>
    </form>
  );
};

export const PanelForm = (props: PanelFormProps) =>
  props.readOnly ? (
    <fieldset disabled className="flex flex-col gap-1 p-3">
      {props.children}
    </fieldset>
  ) : (
    <EditableForm {...props} />
  );
