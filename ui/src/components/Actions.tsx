import { type Icon, IconDots } from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { DetailSection } from './Panel.tsx';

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
  /** It ends or undoes the record, such as Cancel: never the filled button. */
  destructive?: boolean;
} & ({ form: (done: () => void) => ReactNode } | { run: () => void });

const variantOf = (action: DetailAction, primary: DetailAction | undefined) => {
  if (action === primary) return 'default';

  return action.destructive ? 'ghost' : 'secondary';
};

/**
 * A detail under its actions. The first action is what the member most likely does next and
 * is the filled button; the rest are quiet and wrap. One with a form swaps the detail for it.
 */
export const WithActions = ({
  actions,
  children,
  openAction,
  onActionClosed,
}: {
  actions: DetailAction[];
  children: ReactNode;
  openAction?: string;
  onActionClosed?: () => void;
}) => {
  const [active, setActive] = useState<string | null>(null);
  const shown = actions.filter((action) => !action.hidden);
  const current = shown.find((action) => action.key === (openAction ?? active));
  const primary = shown.find((action) => !action.destructive);

  if (current && 'form' in current) {
    return (
      <DetailSection title={current.label} icon={current.icon}>
        {current.form(() => {
          setActive(null);
          onActionClosed?.();
        })}
      </DetailSection>
    );
  }

  return (
    <>
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-3">
          {shown.map((action) => (
            <Button
              key={action.key}
              variant={variantOf(action, primary)}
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
