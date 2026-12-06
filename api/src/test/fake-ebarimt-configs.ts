// Core's eBarimt configs, in memory for fake-payments.ts and fake-recorded.ts.

/** Core's eBarimt configs: the default one on, a branch's off. */
const FAKE_EBARIMT_CONFIGS = [
  { id: 'ebarimt-1', name: 'Hotel LLC', isDefault: true, status: 'active' },
  { id: 'ebarimt-2', name: 'Branch', isDefault: false, status: 'disabled' },
].map((config) => ({
  ...config,
  posApiUrl: 'http://posapi.test',
  companyName: config.name,
  merchantTin: '1234567',
  posNo: '1',
  districtCode: '01',
  branchNo: '001',
  vatPercent: 10,
  cityTaxPercent: 1,
  classificationCode: '',
  rules: [],
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}));

const configs = new Map<string, typeof FAKE_EBARIMT_CONFIGS>();

/** Replaces the organisation's eBarimt configs in core; none given puts the usual ones back. */
export const setEbarimtConfigs = (org: string, ids?: string[]) => {
  if (ids)
    configs.set(
      org,
      FAKE_EBARIMT_CONFIGS.filter((config) => ids.includes(config.id)),
    );
  else configs.delete(org);
};

export const ebarimtConfigsOf = (org: string) => configs.get(org) ?? FAKE_EBARIMT_CONFIGS;
