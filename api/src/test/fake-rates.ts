const rates = new Map<string, number>();

/** The rate core holds for today: one `currency` in the organisation's own (none unless set). */
export const setRate = (org: string, currency: string, rate: number | null) => {
  if (rate === null) rates.delete(`${org}:${currency}`);
  else rates.set(`${org}:${currency}`, rate);
};

/** Core's Settings › Exchange rates for one organisation. */
export const fakeExchangeRates = (org: string) => ({
  getActiveRate: async ({ rateCurrency }: { rateCurrency: string }) => {
    const rate = rates.get(`${org}:${rateCurrency}`);

    return rate === undefined ? null : { rate };
  },
});
