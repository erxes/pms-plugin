import { orpc as core } from '@erxes/core-contract/client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import type { Inputs } from '~/lib/api.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import type { ActiveProperty } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';

type Input = Inputs['payment']['reconcileBankTransfers'];

type Line = Input['lines'][number];

type StatementInput = { id: string; account: string } & DayRange;

type Credits = { lines: Line[] } | { error: 'conflict' | 'too_many' };

const BANK_KINDS: Record<string, string> = {
  '040000': 'tdb',
  '050000': 'khanbank',
  '150000': 'golomt',
};

const same = (left: Line, right: Line) =>
  left.date === right.date &&
  left.amount === right.amount &&
  left.description === right.description;

/** Read the entire selected period before recording anything. */
const statementCredits = async (
  input: StatementInput,
  page = 1,
  credits = new Map<string, Line>(),
): Promise<Credits> => {
  const statement = await core.banks.statement.call({ ...input, page });

  for (const { id, date, amount, description } of statement.lines) {
    if (amount <= 0) continue;

    const line = { id, date, amount, description };
    const previous = credits.get(id);

    if (previous && !same(previous, line)) return { error: 'conflict' };

    credits.set(id, line);
  }

  if (credits.size > 500 || (page === 20 && statement.more)) return { error: 'too_many' };

  return statement.more
    ? statementCredits(input, page + 1, credits)
    : { lines: [...credits.values()] };
};

export const useBankReconciliation = (property: ActiveProperty, range: DayRange) => {
  const { t } = useTranslation('pms');
  const [connectionId, setConnectionId] = useState('');
  const kind = BANK_KINDS[property.bankCode ?? ''];
  const configured = property.bankTransferOn && Boolean(property.bankAccountNumber && kind);
  const connections = useQuery(core.banks.connections.queryOptions({ enabled: configured }));

  const active = (connections.data?.data ?? []).filter(
    (connection) => connection.status === 'active' && connection.kind === kind,
  );

  const selected = active.find(({ id }) => id === connectionId) ?? active[0];
  const after = useAfterSave();

  const reconciliation = useMutation({
    ...after,
    mutationFn: async (id: string) => {
      const account = await core.banks.account.call({ id, account: property.bankAccountNumber });

      if (
        (account.number !== property.bankAccountNumber &&
          account.iban !== property.bankAccountNumber) ||
        account.currency !== property.currency
      ) {
        throw new Error(
          t('bank-account-mismatch', 'The bank returned a different account or currency.'),
        );
      }

      const statement = await statementCredits({
        id,
        account: property.bankAccountNumber,
        ...range,
      });

      if ('error' in statement) {
        throw new Error(
          statement.error === 'conflict'
            ? t(
                'bank-credit-conflict',
                'The bank returned different details for the same transaction.',
              )
            : t(
                'bank-too-many-credits',
                'Choose a shorter period to reconcile all the transactions.',
              ),
        );
      }

      return orpc.payment.reconcileBankTransfers.call({
        propertyId: property.id,
        bankCode: property.bankCode ?? '',
        accountNumber: property.bankAccountNumber,
        currency: property.currency,
        lines: statement.lines,
      });
    },
  });

  return { active, configured, connections, selected, setConnectionId, reconciliation };
};
