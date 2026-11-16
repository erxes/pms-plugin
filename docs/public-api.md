# Website API

For a hotel's own website or booking engine. Rooms left and prices are always decided here, never by the caller. Money is in the currency's smallest unit (₮150,000 is `15000000`).

**Address:** `https://<plugin address>/public/v1`. Settings › Website API shows it.

**Key:** create one in Settings › Website API and send it as `x-api-key`. Keep it on your server, never in browser or mobile app code. Replacing the key stops the old one at once; turning the API off stops every call and keeps the key.

**What a key sees:** only its own organisation, only active properties, and only the properties staff chose (all when none are chosen). Another property answers 404, as if it did not exist. Each group of calls is turned on in Settings; a group that is off answers 403.

**Errors** carry `code`, `status` and `message`; a 400 adds `data.issues` naming each bad field. 400 bad input, 401 no key, a wrong key or the API is off, 403 group off, 404 not found, 429 too many calls.

**Limits** are per organisation: 1200 calls a minute. Past it, calls answer 429 until the minute ends; the `RateLimit` header says when. Each API server counts on its own, so with several servers the limit is that many times higher.

| Group        | Route                                                                            | Purpose                                                                                |
| ------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Catalog      | `GET /properties`                                                                | The properties the website shows                                                       |
| Catalog      | `GET /properties/{id}`                                                           | Details, policies, check-in times, tax, room types, rate plans with cancellation rules |
| Availability | `GET /availability?propertyId=&checkIn=&checkOut=&adults=&children=&roomTypeId=` | Rooms left per room type, and each rate plan's price per night and total               |

## Availability

`checkIn` and `checkOut` are `YYYY-MM-DD` in the property's time zone; the check-out day is free for the next guest. A stay is 1 to 365 nights, from today on. `available` is the fewest rooms free on any night. A sold-out room type lists no offers. An offer with `price: null` gives the reason in `unavailable` (minimum stay, too many guests, no price for a night).

A cancellation rule `{ withinDays: 2, penaltyPercent: 50 }` means cancelling 2 days or less before check-in costs half the stay. A rate plan without its own rules uses the organisation's.

## Not here yet

Booking (hold, reserve, pay a deposit, look up and cancel) and signed-in guests come next. Photos: PMS stores none yet.
