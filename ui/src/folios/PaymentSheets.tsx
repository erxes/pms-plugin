import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  FormInput,
  FormSelect,
  FormSheet,
  FormSwitch,
  ReasonSheet,
  SaveForm,
} from '../components/Forms.tsx';
import { pick } from '../housekeeping/options.ts';
import type { FolioDetail, Outputs } from '../lib/api.ts';
import { checked, optionalInt, text } from '../lib/form.ts';
import { toMajor, toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import type { Payment } from './types.ts';

const METHODS = ['cash', 'card', 'bank_transfer', 'other'] as const;

interface SheetProps {
  folio: FolioDetail;
  open: boolean;
  onClose: () => void;
}

const dueOf = (folio: FolioDetail) => toMajor(Math.max(folio.totals.balance, 0), folio.currency);

const amountOf = (form: FormData, currency: string) => {
  const value = text(form, 'amount');

  return value ? toMinor(value, currency) : undefined;
};

const RecordForm = ({ folio, onClose }: Omit<SheetProps, 'open'>) => {
  const { t } = useTranslation('pms');
  const record = useMutation(orpc.payment.record.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    record.mutate({
      folioId: folio.id,
      method: pick(METHODS, text(form, 'method'), 'cash'),
      amount: toMinor(text(form, 'amount'), folio.currency),
      reference: text(form, 'reference'),
    });

  return (
    <SaveForm save={save} error={record.error} pending={record.isPending} submit={t('Record')}>
      <div className="grid grid-cols-2 gap-4">
        <FormSelect label={t('Method')} name="method" options={METHODS} defaultValue="cash" />
        <FormInput
          label={`${t('Amount')} (${folio.currency})`}
          name="amount"
          type="number"
          min={0.01}
          step="0.01"
          required
          defaultValue={dueOf(folio)}
        />
      </div>
      <FormInput label={t('Reference')} name="reference" />
    </SaveForm>
  );
};

export const RecordSheet = ({ folio, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('Record payment')}>
      <RecordForm folio={folio} onClose={onClose} />
    </FormSheet>
  );
};

type Requested = Outputs['payment']['request'];

const imageOf = (qr: string) =>
  qr.startsWith('data:') || qr.startsWith('http') ? qr : `data:image/png;base64,${qr}`;

const PaymentLink = ({ requested }: { requested: Requested }) => {
  const { t } = useTranslation('pms');
  const nothingToShow = !requested.qrImage && !requested.shortUrl && !requested.links.length;

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
      <p>{t('The payment request was made. It is pending under Payments.')}</p>
      {nothingToShow && (
        <p className="text-muted-foreground">
          {t('No payment link is available yet. The payment gateway sent no link or QR code.')}
        </p>
      )}
      {requested.qrImage && (
        <img src={imageOf(requested.qrImage)} alt={t('Payment QR code')} className="size-48" />
      )}
      {requested.shortUrl && (
        <a href={requested.shortUrl} target="_blank" rel="noreferrer" className="underline">
          {requested.shortUrl}
        </a>
      )}
      {requested.links.map((link) => (
        <a key={link.link} href={link.link} target="_blank" rel="noreferrer" className="underline">
          {link.name}
        </a>
      ))}
    </div>
  );
};

const RequestForm = ({ folio }: { folio: FolioDetail }) => {
  const { t } = useTranslation('pms');
  const request = useMutation(orpc.payment.request.mutationOptions(useAfterChange()));

  const save = (form: FormData) =>
    request.mutate({
      folioId: folio.id,
      amount: amountOf(form, folio.currency),
      expiresInMinutes: optionalInt(form, 'expiresInMinutes') ?? undefined,
    });

  return request.data ? (
    <PaymentLink requested={request.data} />
  ) : (
    <SaveForm save={save} error={request.error} pending={request.isPending} submit={t('Request')}>
      <FormInput
        label={`${t('Amount')} (${folio.currency})`}
        name="amount"
        type="number"
        min={0.01}
        step="0.01"
        defaultValue={dueOf(folio)}
      />
      <FormInput label={t('Expires in minutes')} name="expiresInMinutes" type="number" min={1} />
    </SaveForm>
  );
};

export const RequestSheet = ({ folio, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('Request online payment')}>
      <RequestForm folio={folio} />
    </FormSheet>
  );
};

export const RemoveSheet = ({
  payment,
  onClose,
}: {
  payment: Payment | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  const remove = useMutation(orpc.payment.cancelRecorded.mutationOptions(useAfterChange(onClose)));

  return (
    <ReasonSheet
      open={payment !== null}
      onClose={onClose}
      title={t('Remove payment')}
      submit={t('Remove')}
      mutation={remove}
      onSubmit={(reason) => payment && remove.mutate({ paymentId: payment.id, reason })}
    />
  );
};

export const RefundSheet = ({
  currency,
  payment,
  onClose,
}: {
  currency: string;
  payment: Payment | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const refund = useMutation(orpc.payment.refund.mutationOptions(useAfterChange(onClose)));

  const left = payment ? toMajor(payment.paidAmount - payment.refundedAmount, currency) : 0;

  return (
    <ReasonSheet
      open={payment !== null}
      onClose={onClose}
      title={t('Refund')}
      submit={t('Refund')}
      mutation={refund}
      onSubmit={(reason, form) =>
        payment &&
        refund.mutate({
          paymentId: payment.id,
          amount: amountOf(form, currency),
          reason,
          manual: checked(form, 'manual'),
        })
      }
    >
      <FormInput
        label={`${t('Amount')} (${currency})`}
        name="amount"
        type="number"
        min={0.01}
        max={left}
        step="0.01"
        defaultValue={left}
      />
      <FormSwitch label={t('Refunded outside the gateway')} name="manual" />
    </ReasonSheet>
  );
};
