import { memberQueries } from '@erxes/core-contract/client';
import type { QueryKey } from '@tanstack/react-query';
import { type Member, type MemberQueries, memberName, useMembersById } from 'erxes-ui';
import { orpc } from '~/orpc.ts';

type Listed = Awaited<ReturnType<typeof orpc.member.list.call>>;

export type Work = Parameters<typeof orpc.member.assignable.call>[0]['work'];

/** The most members one call names, as core's own picker asks. */
const PAGE = 100;

/** PMS hands out names, not addresses: erxes-ui's member has an email, left empty. */
const asTeam = ({ items }: Listed): { data: Member[] } => ({
  data: items.map((member) => ({ ...member, email: null })),
});

/** Members as erxes-ui's pickers read them, from a PMS procedure. */
const membersQuery = (
  queryKey: QueryKey,
  list: (signal: AbortSignal) => Promise<Listed>,
  staleTime: number,
): MemberQueries['team'] => ({
  queryKey,
  queryFn: async ({ signal }) => asTeam(await list(signal)),
  staleTime,
});

/**
 * Colleagues for pickers and names, read through PMS: core lists its team only to members who may
 * manage it, and a housekeeper or cashier still needs to see who did what.
 */
export const pmsMembers: MemberQueries = {
  team: membersQuery(['pms', 'members'], (signal) => orpc.member.list.call({}, { signal }), 60_000),
  byIds: (ids) =>
    membersQuery(
      ['pms', 'members', ids],
      (signal) => orpc.member.list.call({ ids: ids.slice(0, PAGE) }, { signal }),
      300_000,
    ),
  me: memberQueries.me,
};

/**
 * The members a picker offers for the work in the property: those whose role does it and who may
 * open the property. Without a property, every colleague; the API still refuses the wrong one.
 */
export const assignableMembers = (propertyId: string | undefined, work: Work): MemberQueries =>
  propertyId
    ? {
        ...pmsMembers,
        team: membersQuery(
          ['pms', 'members', propertyId, work],
          (signal) => orpc.member.assignable.call({ propertyId, work }, { signal }),
          60_000,
        ),
      }
    : pmsMembers;

/** Members' names by id, read through PMS: an id core no longer knows shows as itself. */
export const useMemberNames = (ids: readonly string[]) => {
  const members = useMembersById([...ids], pmsMembers);

  return (id: string) => {
    const member = members.get(id);

    return member ? memberName(member) : id;
  };
};
