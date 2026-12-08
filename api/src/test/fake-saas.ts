const plans = new Map<string, 'full' | 'warning' | 'read_only' | 'off'>();

/** What core says the organisation's plan lets the plugin do (`full` unless set). */
export const setPlanAccess = (org: string, access: 'full' | 'warning' | 'read_only' | 'off') => {
  plans.set(org, access);
};

export const fakeSaas = (org: string) => ({
  pluginPlan: async () => ({
    saas: true,
    tier: 'pro' as const,
    status: 'active' as const,
    access: plans.get(org) ?? ('full' as const),
    readOnlyUntil: null,
    bundles: [],
  }),
});
