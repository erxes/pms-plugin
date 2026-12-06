import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import {
  bankTransferSchema,
  type BankTransferValues,
} from '@/settings/forms/bankTransferSchema.ts';

type Property = Outputs['property']['list']['items'][number];

const valuesOf = (property: Property): BankTransferValues => ({
  on: property.bankTransferOn,
  bankCode: property.bankCode ?? '',
  accountNumber: property.bankAccountNumber,
  recipient: property.bankRecipient,
});

/** The property's bank-transfer account as a form, saved by its own Save button. */
export const useBankTransferForm = (property: Property, disabled: boolean) => {
  const { t } = useTranslation('pms');

  const form = useForm<BankTransferValues>({
    resolver: zodResolver(bankTransferSchema(t)),
    defaultValues: valuesOf(property),
    disabled,
  });

  const save = useMutation(
    orpc.property.setBankTransfer.mutationOptions(
      useAfterChange((saved: Outputs['property']['setBankTransfer']) => {
        form.reset({ ...saved, bankCode: saved.bankCode ?? '' });
        toast({ title: t('bank-transfer-saved', 'Bank transfer saved') });
      }),
    ),
  );

  const submit = form.handleSubmit(({ on, bankCode, accountNumber, recipient }) => {
    const account = { propertyId: property.id, accountNumber, recipient };

    save.mutate(on ? { ...account, on, bankCode } : { ...account, on, bankCode: bankCode || null });
  });

  useUnsaved(form.formState.isDirty);

  return { form, submit, saving: save.isPending };
};
