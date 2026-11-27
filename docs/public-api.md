# Portal API

For a hotel's own website, booking engine, mobile app or server. Rooms left and prices are always decided here, never by the caller. Money is in the currency's smallest unit (₮150,000 is `15000000`).

**Address:** `https://<plugin address>/portal/v1`. Settings › Website API shows it. Before 2026-11-23 it was `/public/v1`, which still answers while sites move.

**Portal token:** each property's website is on a portal in erxes, picked when the property is made or later in Settings › Website API, which shows its **portal ID**. A website with no portal has no keys. PMS issues no keys:

1. In erxes, open Settings › API keys › Portal keys and make a key for the website's portal, of one of two kinds:
   - **Publishable** (`erxpk_…`) for a website or mobile app: it goes inside the app, where anyone can read it. A browser may trade it and call only from the website's web addresses; a mobile app sends no `Origin`.
   - **Secret** (`erxp_…`) for your own server: keep it there, never in browser or app code. A browser holding a secret key's token gets 403 `ORIGIN_NOT_ALLOWED`.
2. Trade it for a 15-minute token: `POST <erxes address>/core/v1/portal-auth/token` with `{ "key": "<portal key>" }`. Ask again before it lapses.
3. Send the `accessToken` as `X-Portal-Token`. Browsers may call from any page (no cookies): the token decides.

Revoking the key in erxes stops its tokens within 15 minutes. Turning the property's Website API off stops every call at once. What the website may do (catalog, availability, booking) is set per property in Settings › Website API.

**Without a portal token:** a customer token core issued to its agent for a property's portal also works alone, sent as `Authorization: Bearer <token>`. It acts as that property's website and answers 401 while its API is off or for a portal no property uses. A guest's own token always needs `X-Portal-Token` with it.

**Property:** a portal token serves its own active property. List it with `GET /properties` or send its id in calls that take `propertyId`. Another property answers 404. Each property has its own Website API settings and portal. Set the domain to the public site's host name.

**Existing websites:** each keeps its portal id (its old website id) and what it may do; its PMS key stops working. Make a portal key for its portal in erxes. Existing reservations keep their numbers and booking codes.

**Errors** carry `code`, `status` and `message`. Branch on `code`; `message` is English, for logs. Bad input answers 400 `BAD_REQUEST` with `data.issues` naming each bad field. Other refusals have their own code and, where it helps, `data` (`NOT_FOUND` names the `record`, `TAKEN` the `field`); `/api/openapi/portal.json` lists them. 401 no portal token, a wrong or lapsed one, or the API is off, 403 `ORIGIN_NOT_ALLOWED` a browser without a publishable key's token from its own address, 403 `API_OFF` group off, 429 too many calls, 413 a body over 100 KB. 402 `READ_ONLY` answers a call that changes something once the plugin left the hotel's plan; reading still works. 409 `CONTACT_HOTEL` means erxes refused the step (a customer, a payment): tell the guest to contact the hotel. Anything else that goes wrong on our side answers 500 in the same shape.

**Limits** are per visitor in each organisation: 1200 calls a minute. A publishable key's caller is one visitor by address, at 300. A server with a secret key is one visitor unless it names the visitor it calls for in `X-Visitor-Ip` (their IP address). Past a limit, calls answer 429 until the minute ends; the `RateLimit` header says when. Each API server counts on its own, so with several servers the limit is that many times higher.

**Language:** the calls that read the hotel's text take `?lang=mn` or `?lang=en`: `GET /properties`, `GET /properties/{id}`, `GET /availability`, `GET /tables/{tableId}`, `GET /orders/{id}`, `GET /me/reservations/{number}/services` and `GET /me/reservations/{number}/orders`. Each text staff translated into that language comes in place of the one they typed: a property's name, description and policies; a room type's name, description, beds and amenities; a rate plan's, a service's and a dish's name and description; an outlet's and a hall's name. A text nobody translated, a call without `lang` and a language staff cannot translate into answer with the text as typed. The fields and their types stay the same in every language. Staff type the translations in each record's Translations tab. An order keeps the dish's or the service's name as typed, which is the name the kitchen and the desk know; reading it back with `lang` shows that dish's or service's name in the language asked for.

| Group        | Route                                                                            | Purpose                                                                                                              |
| ------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Catalog      | `GET /properties`                                                                | The active property for this portal, in an array                                                                     |
| Catalog      | `GET /properties/{id}`                                                           | Details, policies, check-in times, tax, room types with photos and "from" prices, rate plans with cancellation rules |
| Availability | `GET /availability?propertyId=&checkIn=&checkOut=&adults=&children=&roomTypeId=` | Rooms left per room type, and each rate plan's price per night and total                                             |
| Booking      | `POST /holds`, `GET /holds/{id}`, `POST /holds/{id}/release`                     | Keep a room for a while, or give it back                                                                             |
| Booking      | `POST /reservations`                                                             | Book the held room for a guest                                                                                       |
| Booking      | `POST /reservations/lookup`, `/pay`, `/cancel`                                   | With the booking code and email: read, pay online, cancel                                                            |
| Restaurant   | `GET /tables/{tableId}`                                                          | A table's restaurant or bar and the dishes on sale there                                                             |
| Restaurant   | `POST /tables/{tableId}/orders`, `GET /orders/{id}`, `POST /orders/{id}/pay`     | Order from the table, pay online, then follow the order to the table                                                 |

## Room types

Each room type in `GET /properties/{id}` has:

- `images`: photo addresses, main image first, from the room type's product in erxes (Products › its images). Put them straight in `<img src>`: `<plugin address>/public/images/{orgId}/{roomTypeId}/{fileId}` needs no token and redirects to a storage link that lasts a minute. It answers 404 once the room type, the property or the website's catalog is off, or the photo leaves the product. The list is empty while erxes does not answer.
- `fromPrice`: the cheapest night, for one adult, over the next 60 nights from today in the property's time zone, across the active rate plans, on nights with a room free. It is a night's price as `/availability` shows it: before tax unless `taxIncluded`. Minimum and maximum stays are left out, so a stay may cost more a night. `null`: no such night has a price.

## Availability

`checkIn` and `checkOut` are `YYYY-MM-DD` in the property's time zone; the check-out day is free for the next guest. A stay is 1 to 365 nights, from today on. `available` is the fewest rooms free on any night. A sold-out room type lists no offers. An offer with `price: null` gives the reason in `unavailable` (minimum stay, too many guests, no price for a night). A `roomTypeId` that does not exist answers 404, and one of another property answers 400 `WRONG_PROPERTY`, the same as `POST /holds`.

A cancellation rule `{ withinDays: 2, penaltyPercent: 50 }` means cancelling 2 days or less before check-in costs half the stay. A rate plan without its own rules uses the organisation's.

## Booking

1. `POST /holds` with `propertyId`, `roomTypeId`, `checkIn`, `checkOut` and an `idempotencyKey`. The room is kept for the hold time in Settings (30 minutes unless changed); `expiresAt` says until when. Two websites asking for the last room at once: one gets it, the other gets 409 `NO_AVAILABILITY`. The same `idempotencyKey` again returns the first hold (see `live`: it may have run out); with another room type or other nights it answers 409 `TAKEN`. A website reaches only the holds it placed, never the desk's.
2. `POST /reservations` with `holdId`, `ratePlanId`, `adults`, `children`, `guest` (`firstName`, `lastName`, `email`, `phone`), `specialRequests` and an `idempotencyKey`. A hold that ran out answers 409 `HOLD_GONE`: hold again. The answer has the reservation `number` and a 12-letter booking `code`: give both to the guest.
   - Rate plan without a deposit, or a deposit that comes to nothing: the reservation is `confirmed`; the guest pays at the hotel.
   - Rate plan with a deposit: the reservation is `pending` and keeps the room until `heldUntil`. Call `POST /reservations/pay` and show its `qrImage`, `shortUrl` or bank app `links`. Once core's payment gateway says it is paid, the reservation is `confirmed`. Poll `POST /reservations/lookup` until it is. Asking to pay after `heldUntil` answers 409 `HOLD_GONE` and takes no money. A deposit paid late, once the room is gone, leaves the reservation pending for staff to refund.
   - `payBy: "bank_transfer"` (default `online`), for a property whose `GET /properties/{id}` has `bankTransfer` (the bank's `code`, `name` and `nameMn`, `accountNumber`, `recipient`; `null` when it takes none, which answers 409 `METHOD_OFF`): the answer's `bankTransfer` adds the `amount` to send (the deposit while `pending`, else the stay) and the `reference` to write in the transfer note (the reservation number). The booking stays unpaid until staff record the transfer; a recorded deposit confirms it.
3. `POST /reservations/pay` again within 30 minutes returns the same invoice, never payable past `heldUntil`. For a confirmed reservation it asks for what is left of the stay.

`/reservations/lookup`, `/pay` and `/cancel` take the booking `code` and the `email` typed when booking (any case). A wrong pair answers 404. Only bookings made on the website can be found this way. `paid` is what the hotel holds: what was paid less what was refunded, and `/pay` asks for the rest. `cancellationFee` is what cancelling now costs; cancelling posts it to the folio and staff refund the rest. Repeating a create call with the same `idempotencyKey` returns the first result, code included; the same key with another hold or rate plan answers 409 `TAKEN` with `data.field` `idempotencyKey`.

Limits on top of the 1200, a minute: 120 holds and reservations, 60 lookups, 60 payments, 60 cancels, each counted on its own. A server that names no visitor shares them between all its guests, so one busy visitor can use them up for everyone. A publishable key's caller, or a server that sends `X-Visitor-Ip`, gets 10 a minute of each per visitor instead.

## Restaurant

A table's QR code opens `https://<website domain>/t/<table id>`; the domain is the one in Settings › Website. That page calls:

1. `GET /tables/{tableId}`: the table, its outlet and the `dishes` on sale, each with its `price` in the currency's smallest unit before tax as the menu shows it, its `categoryId` (erxes product category), `prepMinutes` and `dietary` tags. A table of another property, turned off, or at an outlet turned off answers 404.
2. `POST /tables/{tableId}/orders` with `lines` (`dishId`, `quantity` 1 to 50, `note`), a `note` and an `idempotencyKey`. The dishes are priced from the menu now, with the property's tax. The answer is the order, `pending`, with its `total` and a `payment`: show its `qrImage`, `shortUrl` or bank app `links`. The same `idempotencyKey` again returns the first order.
3. Once core's payment gateway says it is paid, the order becomes a check at the table, its dishes go to the kitchen and its charges settle the folio the guest paid. Poll `GET /orders/{id}`: `status` goes from `pending` to `preparing`, `ready` and `served` as the kitchen works. Until then `POST /orders/{id}/pay` answers the order's invoice, or a new one once that lapsed. One not paid within 15 minutes reads `expired` and its pay answers 409 `WRONG_STATUS`: the guest orders again. Staff never see an order unpaid.

Limits on top of the 1200, a minute: 120 orders and 120 payments, each counted on its own, or 20 of each per visitor for a publishable key's caller or a server that sends `X-Visitor-Ip`. Guests on a restaurant's wifi share one address, so they share those 20.

## Customers

Guests sign in with erxes, not with this API. They sign in to the property's website: its portal in erxes, the same one the portal token is for.

1. Staff put the website on a portal: a new one or one made in erxes Settings › Portals, when making the property or in Settings › Website API › Portal, which then shows the **portal ID**. The portal's name and web addresses (`https://book.example.mn`, or `http://localhost:3000` while developing; no path, up to 20) are edited in Settings › Portals. Every sign-in call below sends the website's portal token as `X-Portal-Token`, the same token this API takes; it names the portal, so no call names it.
2. **Create an account:** `GET /core/v1/portal/auth/fields` lists the extra fields guests may fill in. `POST /core/v1/portal/auth/sign-up` with `{ "kind": "email", "value": "saraa@example.com", "firstName", "lastName"?, "birthDate"?, "customFields"? }` emails a 6-digit code; `POST /core/v1/portal/auth/sign-up/confirm` with `{ "kind", "value", "code" }` makes the account and signs in. An address that already has one gets a code too, and confirming it signs in.
3. **Sign in:** `POST /core/v1/portal/auth/code` with `{ "kind": "email", "value" }` emails a code to an address with an account (any other gets none, with the same answer); `POST /core/v1/portal/auth/sign-in` with the `code`. Both ways return `accessToken`, `refreshToken` and `expiresIn`; `POST /core/v1/portal/auth/refresh` with `{ "refreshToken" }` gets new ones. Phone codes are refused until erxes can send texts.

A browser must run on one of the website's web addresses, with a publishable key's token traded from that same address: erxes and this API refuse other origins with 403 `ORIGIN_NOT_ALLOWED`. Apps and servers send no origin. A token for another portal, another plugin's or another hotel's, answers 401.

- **When booking:** send the token as `Authorization: Bearer <token>` with `X-Portal-Token` on `POST /reservations`. The guest becomes the booker and sees the booking under `/me`. With any `Authorization` header, a token that is invalid, expired or for another portal makes every call answer 401, so send it only for a signed-in guest.
- **Their own bookings at this property:** the `/me` routes need the guest's token with `X-Portal-Token`; without it they answer 401: `GET /me`, `GET /me/reservations` (latest check-in first, 100 at a time; `limit` and `offset` reach the rest), `GET /me/reservations/{number}`, `POST /me/reservations/{number}/pay`, `POST /me/reservations/{number}/cancel` (optional `reason`). Before 2026-11-23 these were `/customer/me`, `/customer/reservations` … with the guest's token alone; that address still answers while apps move.
- **What they see:** website bookings made while signed in, and bookings the hotel made with them as the booker (the desk finds the booker by email or phone). A website booking made without signing in, even with the same email or phone, is found only with its code. Another guest's booking answers 404.
- **Pay and cancel** work as on the website API, for website bookings only. Others answer 409 `NOT_BOOKED_ONLINE`: the hotel changes them.
- **Services during a stay:** `GET /me/reservations/{number}/services` lists the property's menu (massage, pool, laundry: what the hotel put on it), with prices in the smallest unit of `currency` and `description` as HTML; `taxIncluded: false` means the property's `taxPercent` comes on top of a price when it is charged. `POST /me/reservations/{number}/orders` with `serviceId`, an `idempotencyKey` (8 to 200 characters, new for each order), optional `quantity` (1 to 99, default 1), `wantedAt` (an ISO time the guest asks for, not a booked slot; it must fall in the stay, else 400 `OUTSIDE_STAY`, and in the service's hours, else 409 `SERVICE_CLOSED`) and `note` orders one while the guest is checked in; before check-in or after check-out it answers 409 `NOT_IN_HOUSE`. Sending the same key again returns the first order; the same key for another service answers 409 `TAKEN`. A stay holds 20 open orders: the next answers 409 `TOO_MANY_ORDERS` until staff settle some. A stay at another property answers 404, as its booking does. `GET /me/reservations/{number}/orders` lists the stay's orders, newest first. `POST /me/reservations/{number}/orders/{id}/cancel` (optional `reason`) takes one back while it is `requested`; once staff accept it, it answers 409 `WRONG_STATUS` and the guest asks the hotel. Staff mark an order done and its price goes on the stay's folio.
- Service menu entries include optional daily `opensAt` and `closesAt` times in `HH:mm`, the property's `timezone`, and `durationMinutes` for one session. Each unset field is `null`. If `weeklyHours` is present, it replaces the daily times. Its seven entries run Sunday through Saturday. A `null` day is closed, and a closing time earlier than its opening time continues into the next day. Send `wantedAt` as an ISO timestamp with an offset. An order copies the menu duration unless the guest supplies a different positive whole number of minutes or explicitly sends `null`. The saved duration stays with that order if the menu changes.
- **Turned off:** while the website API is off, `/me` answers 401 like every other route (the old `/customer` address 403). While booking is off, pay and cancel answer 403 `BOOKING_OFF`.
- **Limits** on `/me` are per guest, on top of the visitor's: 300 calls a minute, 20 payments and cancels, 20 service orders and their cancels.

The token lasts 15 minutes; a signed-out guest's token works until then.
