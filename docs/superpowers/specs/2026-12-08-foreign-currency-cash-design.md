# Foreign-currency cash payments

## Why

A foreign guest pays part of the bill in dollars and the rest in tugrik. PMS keeps a folio and its
payments in the property's one currency, so today the desk converts by hand and the dollars, the
rate and the original amount are lost to the drawer count and to Accounting.

## Goals

- The desk takes cash in a currency the property accepts (USD, EUR, CNY…) on a folio in the
  property's currency, and splits a bill across currencies as separate payments.
- The amount is converted at core's rate in force that day (Settings › Exchange rates). Staff
  cannot edit it. No rate for that day refuses the payment and says to enter it in core.
- Each payment keeps its currency, the foreign amount and the rate, next to the converted amount
  the folio balance uses.
- A refund of a foreign payment is handed back in that currency at the payment's rate.
- With cash shifts on, the drawer is counted per currency at open and close.
- Accounting gets a foreign payment or refund as a voucher in that currency; Accounting values it
  at its rate for the document date, the same rate PMS used.

## Non-goals

- Card, bank transfer or online payments in a foreign currency (the bank converts those).
- Folios, prices or invoices in more than one currency.
- A rate the desk types in, or a hotel-specific buy/sell spread.

## Anti-goals

- The folio balance and the ledger disagree on what a foreign payment was worth.
- A drawer count that mixes tugrik and dollars in one number.

## Approaches

1. **Columns on the payment (picked).** `folio_payments` gets `currency`, `foreignAmount` and
   `rate`, null for a payment in the property's currency. `amount` stays the converted amount, so
   balances, receipts and reports keep working unchanged.
2. A separate foreign-tender table: every balance, refund and drawer query would read two places.
3. Multi-currency folios: changes every total and report for a need only cash payments have.

## Decided

- Property setting: the foreign currencies its cash desk accepts (empty by default: nothing changes).
- Only the `cash` method takes a foreign currency.
- Change is given in the property's currency; the payment records the foreign amount received.
- The rate is fetched from core (`exchangeRates.getActiveRate`, scope `exchange_rates:read`) for the
  property's local date when the payment is recorded.

## Left to the builder

- Rounding of the converted amount to the property currency's minor unit.
- How drawer movements and shift counts store a per-currency amount.
- The UI layout of the currency picker and the converted amount in the payment form.
