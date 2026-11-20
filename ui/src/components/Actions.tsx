import { type Icon, IconDots } from '@tabler/icons-react';
import { Button, DropdownMenu, PanelSection } from 'erxes-ui';
import { type ReactNode, useState } from 'react';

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
