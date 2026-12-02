import { randomUUID } from 'node:crypto';
import { assertUp, dataOf, missing, type OrgData } from './fake-org-data.ts';

/** Core's companies and saved views, as far as a pricing rule's audience asks them. */
export const fakeAudience = (data: OrgData) => ({
  companies: {
    list: async ({ ids, limit }: { ids?: string; limit?: number }) => {
      assertUp(data);

      return {
        data: (ids?.split(',') ?? [])
          .slice(0, limit)
          .map((id) => ({ id, tagIds: data.companyTags.get(id) ?? [] })),
      };
    },
  },
  views: {
    matches: async ({ viewId, recordIds }: { viewId: string; recordIds: string[] }) => {
      assertUp(data);

      const members = data.segments.get(viewId);

      if (!members) throw missing();

      return { recordIds: recordIds.filter((id) => members.includes(id)) };
    },
  },
});

/** The customer works at these companies in core, or left them on `endedAt`. */
export const linkCompanies = (
  org: string,
  customerId: string,
  companyIds: string[],
  endedAt: string | null = null,
) => {
  dataOf(org).companies.set(
    customerId,
    companyIds.map((id) => ({ id, endedAt })),
  );
};

/** The company's tags in core. */
export const tagCompany = (org: string, companyId: string, tagIds: string[]) => {
  dataOf(org).companyTags.set(companyId, tagIds);
};

/** A saved customer or company view (segment) in core and the records it holds. */
export const addSegment = (org: string, recordIds: string[]) => {
  const id = randomUUID();

  dataOf(org).segments.set(id, recordIds);

  return id;
};
