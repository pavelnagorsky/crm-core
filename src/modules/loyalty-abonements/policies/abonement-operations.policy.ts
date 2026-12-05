import { Prisma } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AccountOperationsPolicy } from '../../loyalty-cabinet/interfaces/account-operations-policy.interface.js';
import { accountPublication } from '../../loyalty-cabinet/rules/account-publication.rules.js';
import { ABONEMENT_POLICY } from '../../loyalty/policies/abonement.policy.js';
import {
  AbonementClientChanged,
  AbonementExtended,
  AbonementRefunded,
} from '../events/abonement.events.js';
import {
  clientChangedPayload,
  extendedPayload,
  refundedPayload,
} from '../rules/abonement-audit.rules.js';

const ZERO = new Prisma.Decimal(0);

/**
 * Events, audit and refund check of the manual operations on an abonement. «Вернуть» checks the
 * amount against the price before the transaction, so the check under the lock has nothing to do.
 */
export const ABONEMENT_OPERATIONS_POLICY: AccountOperationsPolicy = {
  ledger: ABONEMENT_POLICY,
  clientChanged: (before, previous, client, reason) => {
    // The ledger refuses to unlink an abonement before anything is published.
    if (!client) throw new Error(`Abonement ${before.id} cannot lose its client`);
    return accountPublication(
      AbonementClientChanged,
      { accountId: before.id, fromClientId: before.clientId ?? '', toClientId: client.id },
      {
        eventType: AuditEvent.ABONEMENT_CLIENT_CHANGED,
        payload: clientChangedPayload(before, previous, client, reason),
      },
    );
  },
  extended: (before, after, validUntil, reason) =>
    accountPublication(
      AbonementExtended,
      {
        accountId: before.id,
        validUntilFrom: before.validUntil ? TimeUtils.dateOnlyStr(before.validUntil) : '',
        validUntilTo: validUntil,
      },
      {
        eventType: AuditEvent.ABONEMENT_EXTENDED,
        payload: extendedPayload(before, after, reason),
      },
    ),
  voided: (before, reason, amount, currency) => {
    const refunded = amount ?? ZERO;
    return accountPublication(
      AbonementRefunded,
      { accountId: before.id, refundAmount: refunded.toFixed(2) },
      {
        eventType: AuditEvent.ABONEMENT_REFUNDED,
        payload: refundedPayload(before, { amount: refunded, currency }, reason),
      },
    );
  },
  assertRefund: () => undefined,
};
