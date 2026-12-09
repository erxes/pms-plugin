const plans = new Map<string, 'full' | 'warning' | 'read_only' | 'off'>();

/** What core says the organisation's plan lets the plugin do (`full` unless set). */
export const setPlanAccess = (org: string, access: 'full' | 'warning' | 'read_only' | 'off') => {
  plans.set(org, access);
};

const down = new Set<string>();

/** Core fails to answer for the organisation's plan from now on. */
export const failPlan = (org: string) => {
  down.add(org);
};

export const fakeSaas = (org: string) => ({
  pluginPlan: async () => {
    if (down.has(org)) throw new Error('core is down');

    return {
      saas: true,
      tier: 'pro' as const,
      status: 'active' as const,
      access: plans.get(org) ?? ('full' as const),
      readOnlyUntil: null,
      bundles: [],
    };
  },
});
