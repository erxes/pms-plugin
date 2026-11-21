import { checked, text } from '~/lib/form.ts';
import type { Receipt } from '@/folios/types/receipt.ts';

/**
 * The receipt a payment gets: none when "No eBarimt receipt" is on, otherwise
 * for whoever the one field names. 8 digits is a person's consumer number,
 * anything else a company's register or tax number; empty is a person.
 */
export const receiptOf = (form: FormData) => {
  if (checked(form, 'noReceipt')) return { taxReceipt: false };

  const value = text(form, 'receiptFor');

  if (!value) return { taxReceipt: true };

  return {
    taxReceipt: true,
    taxBuyer: /^\d{8}$/u.test(value) ? { consumerNo: value } : { companyNo: value },
  };
};

export const buyerOf = (receipt: Receipt) =>
  receipt.customerName ?? receipt.customerTin ?? receipt.consumerNo;

/** An issued receipt still in force: core prints and emails only that one. */
export const inForce = (receipt: Receipt) =>
  receipt.kind === 'put' && receipt.status === 'success' && !receipt.inactiveAt;
