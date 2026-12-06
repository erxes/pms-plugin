import { useState } from 'react';

export const useBilling = () => {
  const [deposit, setDeposit] = useState(false);
  const [master, setMaster] = useState(false);

  // A deposit is paid to the master folio, so asking for one keeps it on; staff's own choice
  // comes back when the deposit is off again.
  return { deposit, setDeposit, master: deposit || master, setMaster };
};

export type Billing = ReturnType<typeof useBilling>;
