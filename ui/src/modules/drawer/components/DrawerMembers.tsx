import { createContext, type ReactNode, use, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Drawer } from '@/drawer/types.ts';

const Names = createContext<ReadonlyMap<string, string>>(new Map());

/** Only the participants the drawer API identified for this shift or report. */
export const DrawerMembers = ({
  members,
  children,
}: {
  members: Drawer['members'];
  children: ReactNode;
}) => {
  const names = useMemo(
    () => new Map(members.map((member) => [member.id, member.name])),
    [members],
  );

  return <Names value={names}>{children}</Names>;
};

export const DrawerMember = ({ id }: { id: string | null }) => {
  const { t } = useTranslation('pms');
  const names = use(Names);

  if (!id) return t('Member unavailable');

  return names.get(id) ?? t('drawer-member-id', 'Member {{id}}', { id });
};
