import type { Client } from '@pms/api';
import { randomInt } from 'node:crypto';
import type { coreClient } from './fixtures.ts';

type NewRole = Parameters<Client['role']['create']>[0];

const PASSWORD = 'Role-scoped-test-1';

/**
 * Signs the page in, in Mongolian, as a new member who works in one property. Core's role grants
 * only `core`; everything in PMS comes from a PMS role: `role`, or a new one with `permissions`.
 * `pms` keeps the owner's session, so a spec can go on setting things up with it.
 */
export const signInAsMember = async (
  { api, pms }: { api: ReturnType<typeof coreClient>; pms: Client },
  {
    propertyId,
    fullName,
    core = [],
    outletIds,
    ...given
  }: {
    propertyId: string;
    fullName: string;
    /** Core permissions, such as `team.view`. */
    core?: string[];
    outletIds?: string[];
  } & ({ permissions: NewRole['permissions'] } | { roleId: string }),
) => {
  const tag = randomInt(100_000_000, 1_000_000_000);
  const name = `${fullName} ${tag}`;
  const email = `member-${tag}@e2e.test`;
  const coreRole = await api.roles.create({ name, permissions: core });

  const roleId =
    'roleId' in given
      ? given.roleId
      : (await pms.role.create({ name, permissions: given.permissions })).id;

  const member = await api.users.invite({
    email,
    role: coreRole.key,
    password: PASSWORD,
    fullName,
  });

  await pms.staff.assign({ userId: member.id, propertyId, roleId, outletIds });
  await api.auth.signOut();
  await api.auth.signIn({ email, password: PASSWORD });
  await api.auth.onboarded({ language: 'mn' });
};
