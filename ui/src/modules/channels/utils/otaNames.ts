// Channex names an OTA by its channel code on a connection (CTrip) and by the first letters
// of a booking's unique id on a booking (CTP-1234). Both name the same OTAs. OFL marks a
// booking made on Channex itself, not sent by an OTA.
const NAMES = new Map([
  ['CTrip', 'Trip.com'],
  ['CTP', 'Trip.com'],
  ['BookingCom', 'Booking.com'],
  ['BDC', 'Booking.com'],
  ['Agoda', 'Agoda'],
  ['AGO', 'Agoda'],
  ['Expedia', 'Expedia'],
  ['EXP', 'Expedia'],
  ['AirBNB', 'Airbnb'],
  ['ABB', 'Airbnb'],
  ['Hostelworld', 'Hostelworld'],
  ['HWL', 'Hostelworld'],
  ['GoogleHotelARI', 'Google'],
  ['GHA', 'Google'],
  ['VRBO', 'Vrbo'],
  ['VRB', 'Vrbo'],
  ['GMT', 'MakeMyTrip'],
  ['OFL', 'Channex'],
]);

/** An OTA's name from its channel or booking code, else the name the channel manager sent. */
export const otaName = (code: string, sent = '') => NAMES.get(code) ?? (sent || code);
