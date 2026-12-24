/**
 * Procedures that take no property guard, by path: they serve what every property shares. Each
 * that shows property data limits it to the member's properties (`accessibleProperties`).
 */
export const SHARED: ReadonlySet<string> = new Set([
  // What the UI asks first: the member's permissions and the properties they work in.
  'settings.me',
  // A member's own phone for push notices: personal, with no property data.
  'device.register',
  'device.unregister',
  // The properties themselves, each member's limited to the ones they work in.
  'property.list',
  // Postings Accounting refused, each member's limited to the properties they work in.
  'accounting.refused',
  // Tags are the organisation's, one list for every property's reservations.
  'reservation.listTags',
  // Guests are core customers, shared by every property; their stays are limited per member.
  'guest.list',
  'guest.get',
  'guest.create',
  'guest.import',
  'guest.update',
  // The organisation's one Channex account: whether a key is saved, and its hint. Saving it spans
  // every property (`acrossProperties`).
  'channel.account',
  // The Channex properties of the organisation's one account, to connect a property to.
  'channel.properties',
  // Core portals are the organisation's; a property's website goes on one.
  'website.portals',
  'mto.registration',
  'mto.startRegistration',
  'mto.submitRegistration',
  'mto.submitRenewal',
  'mto.uploadFile',
  'mto.jobs',
  'mto.createJob',
  'mto.updateJob',
  'mto.removeJob',
  'mto.jobApplications',
  // Whether that membership is active, which unlocks MTO's member pages: the organisation's too.
  'mto.membership',
  // Colleagues' names, shown on records from any property the member may see.
  'member.list',
]);
