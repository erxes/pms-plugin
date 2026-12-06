import { type Icon, IconDots } from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { openFormOf } from '~/lib/actions.ts';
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

/** How many actions stay buttons; the rest wait in the ··· menu beside them. */
const BUTTONS = 3;

/**
 * A detail under its actions. The first action is what the member most likely does next and
 * is the filled button, the next two quiet ones; the rest, and every destructive one, are in
 * the ··· menu. One with a form swaps the detail for it. `top` (the record's notes) stays above
 * both, so it is still in view while a form is open.
 */
export const WithActions = ({
  actions,
  children,
  top,
  openAction,
  onActionClosed,
}: {
  actions: DetailAction[];
  children: ReactNode;
  top?: ReactNode;
  openAction?: string;
  onActionClosed?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [active, setActive] = useState<string | null>(null);
  // The form open now, kept while the member still sees it.
  const [held, setHeld] = useState<string | null>(null);
  const shown = actions.filter((action) => !action.hidden);
  const current = openFormOf(actions, openAction ?? active, held);

  // No form open (closed some other way): nothing is held, so a hidden one cannot come back.
  if (!(current && 'form' in current) && held !== null) setHeld(null);
  const buttons = shown.filter((action) => !action.destructive).slice(0, BUTTONS);
  const rest = shown.filter((action) => !buttons.includes(action));
  const start = (action: DetailAction) => ('run' in action ? action.run() : setActive(action.key));

  if (current && 'form' in current) {
    // Set while rendering: React renders again before painting.
    if (held !== current.key) setHeld(current.key);

    return (
      <>
        {top}
        <DetailSection title={current.label} icon={current.icon}>
          {current.form(() => {
            setActive(null);
            setHeld(null);
            onActionClosed?.();
          })}
        </DetailSection>
      </>
    );
  }

  return (
    <>
      {top}
      {shown.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pt-3">
          {buttons.map((action, index) => (
            <Button
              key={action.key}
              variant={index === 0 ? 'default' : 'secondary'}
              size="sm"
              onClick={() => start(action)}
            >
              <action.icon />
              {action.label}
            </Button>
          ))}
          <ActionsMenu
            label={t('More actions')}
            actions={rest.map((action) => ({ ...action, onClick: () => start(action) }))}
          />
        </div>
      )}
      {children}
    </>
  );
};
