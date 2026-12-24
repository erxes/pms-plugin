import {
  type ActivityInput,
  type CustomerNotificationInput,
  type NotificationInput,
  RoleKey,
} from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

interface Member {
  id: string;
  role: string;
  isActive: boolean;
  permissions: string[];
  /** When core made the member. */
  createdAt: Date;
}

interface Team {
  members: Member[];
  sent: NotificationInput[];
  guests: CustomerNotificationInput[];
  timeline: ActivityInput[];
  seen: Set<string>;
  down: boolean;
}

const teams = new Map<string, Team>();

/** Core's built-in roles that grant `*`: their members are listed for any permission. */
const EVERYTHING = ['owner', 'admin'];

const teamOf = (orgId: string) => {
  const known = teams.get(orgId);

  if (known) return known;

  const team: Team = {
    members: [],
    sent: [],
    guests: [],
    timeline: [],
    seen: new Set(),
    down: false,
  };

  teams.set(orgId, team);

  return team;
};

/**
 * A member core lists, with the permissions their role grants (a custom role's, say). Core names
 * them `Member <id>`.
 */
export const addMember = (
  orgId: string,
  id: string,
  role = 'member',
  isActive = true,
  permissions: string[] = [],
  createdAt = new Date(),
) => {
  teamOf(orgId).members.push({ id, role, isActive, permissions, createdAt });
};

export const sentNotifications = (orgId: string) => teamOf(orgId).sent;

export const sentToGuests = (orgId: string) => teamOf(orgId).guests;

/** Entries the plugin added to timelines itself (`POST /activities`). */
export const timelineEntries = (orgId: string) => teamOf(orgId).timeline;

export const setNotificationsDown = (orgId: string, down: boolean) => {
  teamOf(orgId).down = down;
};

/** One page of what core lists, `limit` at a time from `cursor` (the offset), as core pages. */
const page = <T>(all: T[], { limit, cursor }: { limit?: number; cursor?: string }) => {
  const start = cursor ? Number(cursor) : 0;
  const end = limit === undefined ? all.length : start + limit;
  const hasNextPage = end < all.length;

  return {
    data: all.slice(start, end),
    pageInfo: {
      hasNextPage,
      hasPreviousPage: start > 0,
      startCursor: null,
      endCursor: hasNextPage ? String(end) : null,
    },
    totalCount: all.length,
  };
};

export const teamFor = (orgId: string) => {
  const team = teamOf(orgId);

  return {
    users: {
      list: async (query: {
        ids?: string;
        role?: string;
        permission?: string;
        isActive?: boolean;
        status?: 'active' | 'disabled' | 'invited';
        limit?: number;
        cursor?: string;
      }) => {
        // As core: a role that is no role key is a bad request.
        if (query.role) RoleKey.parse(query.role);

        const ids = query.ids?.split(',');

        return page(
          team.members
            .filter(
              (member) =>
                (!ids || ids.includes(member.id)) &&
                (!query.role || member.role === query.role) &&
                (!query.permission ||
                  EVERYTHING.includes(member.role) ||
                  member.permissions.includes(query.permission)) &&
                (query.isActive === undefined || member.isActive === query.isActive) &&
                (!query.status || (query.status === 'active') === member.isActive),
            )
            .map(({ id, role, isActive, createdAt }) => ({
              id,
              role,
              fullName: `Member ${id}`,
              username: null,
              email: null,
              avatarUrl: null,
              status: isActive ? ('active' as const) : ('disabled' as const),
              createdAt: createdAt.toISOString(),
            })),
          query,
        );
      },
    },
    notifications: {
      create: async (input: NotificationInput) => {
        if (team.down) throw new ORPCError('SERVICE_UNAVAILABLE', { status: 503 });

        const fresh = input.userIds.filter((id) => !team.seen.has(`${id}:${input.dedupeKey}`));

        for (const id of fresh) team.seen.add(`${id}:${input.dedupeKey}`);

        if (fresh.length) team.sent.push({ ...input, userIds: fresh });

        return { created: fresh.length, skipped: input.userIds.length - fresh.length };
      },
    },
    activities: {
      create: async (input: ActivityInput) => {
        const seen = input.dedupeKey
          ? team.timeline.find((entry) => entry.dedupeKey === input.dedupeKey)
          : undefined;

        if (!seen) team.timeline.push(input);

        return {
          activity: { id: input.dedupeKey ?? String(team.timeline.length) },
          created: !seen,
        };
      },
      remove: async ({ id }: { id: string }) => {
        const index = team.timeline.findIndex((entry) => `key:${entry.dedupeKey}` === id);

        if (index < 0) throw new ORPCError('NOT_FOUND', { message: 'Entry not found' });

        team.timeline.splice(index, 1);

        return { ok: true as const };
      },
    },
    customerNotifications: {
      create: async (input: CustomerNotificationInput) => {
        const ids = input.customerIds ?? [];
        const fresh = ids.filter((id) => !team.seen.has(`customer:${id}:${input.dedupeKey}`));

        for (const id of fresh) team.seen.add(`customer:${id}:${input.dedupeKey}`);

        if (fresh.length) team.guests.push({ ...input, customerIds: fresh });

        return { created: fresh.length, skipped: ids.length - fresh.length };
      },
    },
  };
};
