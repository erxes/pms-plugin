import type { Icon } from '@tabler/icons-react';
import {
  Input,
  InputGroup,
  PanelField,
  PanelFormLayout,
  PanelFormRow,
  PanelSection,
  Select,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
} from 'erxes-ui';
import { type ComponentProps, Fragment, type ReactNode, useId, useState } from 'react';
import { ErrorMessage, useInvalidField } from '~/lib/errors.ts';
import { useLabel } from '~/lib/format.ts';
import { useUnsavedForm } from '~/lib/unsaved.ts';
import { ErrorText } from './Page.tsx';
import { StatusBadge } from './StatusBadge.tsx';

export const DetailRow = ({
  label,
  icon,
  children,
}: {
  label: string;
  icon: Icon;
  children: ReactNode;
}) => (
  <PanelField label={label} icon={icon} cell={false}>
    <span className="flex min-h-7 min-w-0 flex-wrap items-center gap-1 px-2 py-1 text-sm wrap-anywhere">
      {children || '—'}
    </span>
  </PanelField>
);

export const DetailSection = ({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: Icon;
  children: ReactNode;
}) => (
  <div className="min-w-0 px-3 py-2">
    <PanelSection title={title} icon={icon} nested>
      {children}
    </PanelSection>
  </div>
);

export const PanelTitle = ({
  loading,
  error,
  status,
  children,
}: {
  loading: boolean;
  error: unknown;
  status?: string;
  children: ReactNode;
}) => {
  if (loading) return <Skeleton className="h-4 w-32" />;

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">{error ? <ErrorMessage error={error} /> : children}</span>
      {status && <StatusBadge status={status} />}
    </span>
  );
};

export const Loaded = <T,>({
  query,
  children,
}: {
  query: { data: T | undefined; error: unknown };
  children: (data: T) => ReactNode;
}) => {
  if (query.data !== undefined) return children(query.data);

  return query.error ? <ErrorText error={query.error} /> : <Spinner area="lg" />;
};

export const PanelForm = ({
  save,
  onCancel,
  pending,
  error,
  submit,
  readOnly,
  next,
  children,
}: {
  save: (form: FormData) => void;
  onCancel?: () => void;
  pending: boolean;
  error: unknown;
  submit?: string;
  readOnly?: boolean;
  next?: string;
  children: ReactNode;
}) => {
  // An edit is unsaved from its first change until it is sent or cancelled, so a property
  // switch asks before dropping it.
  const unsaved = useUnsavedForm();
  // Cancel starts the rows again: a date, a picker or a switch keeps its value in state,
  // which the form's own reset does not reach.
  const [round, setRound] = useState(0);
  // Each Save press says its failure again, even one that reads as before.
  const [tries, setTries] = useState(0);
  const showInvalid = useInvalidField();

  if (readOnly) {
    return (
      <fieldset disabled className="flex flex-col gap-1 p-3">
        {children}
      </fieldset>
    );
  }

  return (
    <form
      {...unsaved.props}
      className="flex min-h-0 flex-1 flex-col"
      onInvalidCapture={showInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        unsaved.settle();
        setTries(tries + 1);
        save(new FormData(event.currentTarget));
      }}
    >
      <PanelFormLayout
        onCancel={() => {
          unsaved.settle();

          if (onCancel) return onCancel();

          unsaved.reset();
          setRound(round + 1);
        }}
        saving={pending}
        saveLabel={submit}
      >
        <Fragment key={round}>{children}</Fragment>
        {next && <p className="pt-2 text-xs text-muted-foreground">{next}</p>}
        <ErrorText error={error} tries={tries} />
      </PanelFormLayout>
    </form>
  );
};

interface Row {
  label: string;
  icon: Icon;
  name: string;
  hint?: ReactNode;
}

export const RowInput = ({
  label,
  icon,
  hint,
  unit,
  ...props
}: Row & { unit?: string } & ComponentProps<typeof Input>) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={props.required} htmlFor={id}>
      {unit ? (
        <InputGroup>
          <InputGroup.Input id={id} {...props} />
          <InputGroup.Addon align="end">{unit}</InputGroup.Addon>
        </InputGroup>
      ) : (
        <Input id={id} variant="bordered" text="sm" {...props} />
      )}
    </PanelFormRow>
  );
};

export const RowTextarea = ({
  label,
  icon,
  hint,
  error,
  ...props
}: Row & { error?: string } & ComponentProps<typeof Textarea>) => {
  const id = useId();

  return (
    <PanelFormRow
      label={label}
      icon={icon}
      hint={hint}
      error={error}
      required={props.required}
      htmlFor={id}
    >
      <Textarea id={id} rows={2} className="field-sizing-content max-h-48 resize-none" {...props} />
    </PanelFormRow>
  );
};

export const RowSwitch = ({
  label,
  icon,
  hint,
  name,
  defaultChecked,
  checked,
  disabled,
  onCheckedChange,
}: Omit<Row, 'name'> &
  // A switch kept in state needs no name: the form reads the state, not the field.
  Partial<Pick<Row, 'name'>> &
  Pick<
    ComponentProps<typeof Switch>,
    'defaultChecked' | 'checked' | 'disabled' | 'onCheckedChange'
  >) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id}>
      <Switch
        id={id}
        name={name}
        defaultChecked={defaultChecked}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </PanelFormRow>
  );
};

export const RowSelect = ({
  label,
  icon,
  hint,
  name,
  options,
  names,
  defaultValue,
  required,
  placeholder,
  loading,
  onChange,
}: Row & {
  placeholder?: string;
  options: readonly string[];
  names?: Record<string, string>;
  defaultValue?: string;
  required?: boolean;
  /** The options' names are still loading: the row waits, and a save keeps `defaultValue`. */
  loading?: boolean;
  onChange?: (value: string) => void;
}) => {
  const valueName = useLabel();
  const id = useId();
  const nameOf = (option: string) => names?.[option] ?? valueName(option);

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={required} htmlFor={id}>
      {loading ? (
        <>
          <Skeleton className="h-8 w-full" />
          <input type="hidden" name={name} value={defaultValue ?? ''} />
        </>
      ) : (
        <Select
          name={name}
          defaultValue={defaultValue ?? ''}
          required={required}
          onValueChange={(value) => onChange?.(value ?? '')}
        >
          <Select.Trigger id={id}>
            <Select.Value>
              {(value: string) =>
                value ? nameOf(value) : <span className="text-muted-foreground">{placeholder}</span>
              }
            </Select.Value>
          </Select.Trigger>
          <Select.Content>
            {options.map((option) => (
              <Select.Item key={option} value={option}>
                {nameOf(option)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
    </PanelFormRow>
  );
};
