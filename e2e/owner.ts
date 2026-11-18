/** The synthetic owner of a fresh database, created by the e2e setup project. */
export const OWNER = {
  organizationName: 'E2E PMS',
  firstName: 'Olivia',
  lastName: 'Owner',
  email: 'owner@e2e.test',
  password: 'E2e-owner-pass-1',
};

/** The hotel every spec works in, made once by the setup project. */
export const HOTEL = {
  code: 'KHN',
  name: 'Хангай буудал',
  timezone: 'Asia/Ulaanbaatar',
  currency: 'MNT',
};

export const ROOM_TYPE = { code: 'STD', name: 'Стандарт' };

export const RATE_PLAN = { code: 'BAR', name: 'Үндсэн үнэ' };

/** A night's price in the currency's smallest unit, möngö: ₮150,000. */
export const NIGHT = 15_000_000;

/** The shared hotel's rooms. Specs that book take a hotel of their own (fixtures.ts). */
export const ROOMS = ['101', '102', '103', '104', '105', '106', '107', '108', '109', '110'];
