type ForeignPayment = {
  amount: number;
  changeGiven: number;
  foreignAmount: number | null;
  foreignRefunded: number;
};

/**
 * The foreign cash a payment can still hand back. The guest's change is theirs already, so only
 * the share of the notes the folio kept goes back, rounded down so no more leaves the drawer.
 */
export const foreignLeft = ({
  amount,
  changeGiven,
  foreignAmount,
  foreignRefunded,
}: ForeignPayment) =>
  foreignAmount === null
    ? 0
    : Math.floor((foreignAmount * amount) / (amount + changeGiven)) - foreignRefunded;
