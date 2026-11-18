import { type Icon, IconDots } from '@tabler/icons-react';
import {
  Button,
  DropdownMenu,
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
import { type ComponentProps, type ReactNode, useId, useRef, useState } from 'react';
import { ErrorMessage } from '~/lib/errors.ts';
import { useLabel } from '~/lib/format.ts';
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
    <span className="flex min-h-7 items-center px-2 text-xs wrap-break-word">
      {children || '—'}
    </span>
  </PanelField>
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

export interface PanelAction {
  label: string;
  icon: Icon;
  onClick: () => void;
  destructive?: boolean;
  hidden?: boolean;
}

export const ActionsMenu = ({ label, actions }: { label: string; actions: PanelAction[] }) => {
  const shown = actions.filter((action) => !action.hidden);

  if (!shown.length) return null;

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={<Button variant="ghost" size="icon" aria-label={label} />}>
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        {shown.map(({ label: name, icon: ActionIcon, onClick, destructive }) => (
          <DropdownMenu.Item
            key={name}
            variant={destructive ? 'destructive' : undefined}
            onClick={onClick}
          >
            <ActionIcon />
            {name}
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

export type DetailAction = {
  key: string;
  label: string;
  icon: Icon;
  hidden?: boolean;
} & ({ form: (done: () => void) => ReactNode } | { run: () => void });

export const WithActions = ({
  actions,
  children,
}: {
  actions: DetailAction[];
  children: ReactNode;
}) => {
  const [active, setActive] = useState<string | null>(null);
  const shown = actions.filter((action) => !action.hidden);
  const current = shown.find((action) => action.key === active);

  if (current && 'form' in current) {
    return (
      <PanelSection title={current.label} icon={current.icon}>
        {current.form(() => setActive(null))}
      </PanelSection>
    );
  }

  return (
    <>
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b p-3">
          {shown.map((action) => (
            <Button
              key={action.key}
              variant="outline"
              size="sm"
              onClick={() => ('run' in action ? action.run() : setActive(action.key))}
            >
              <action.icon />
              {action.label}
            </Button>
          ))}
        </div>
      )}
      {children}
    </>
  );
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
  const formRef = useRef<HTMLFormElement>(null);

  if (readOnly) {
    return (
      <fieldset disabled className="flex flex-col gap-1 p-3">
        {children}
      </fieldset>
    );
  }

  return (
    <form
      ref={formRef}
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        save(new FormData(event.currentTarget));
      }}
    >
      <PanelFormLayout
        onCancel={onCancel ?? (() => formRef.current?.reset())}
        saving={pending}
        saveLabel={submit}
      >
        {children}
        {next && <p className="pt-2 text-xs text-muted-foreground">{next}</p>}
        <ErrorText error={error} />
      </PanelFormLayout>
    </form>
  );
};

interface Row {
  label: string;
  icon: Icon;
  name: string;
  hint?: string;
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
  ...props
}: Row & ComponentProps<typeof Textarea>) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} required={props.required} htmlFor={id}>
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
}: Row & { defaultChecked?: boolean }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id}>
      <Switch id={id} name={name} defaultChecked={defaultChecked} />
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
