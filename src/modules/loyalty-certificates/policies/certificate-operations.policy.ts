import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AccountOperationsPolicy } from '../../loyalty-cabinet/interfaces/account-operations-policy.interface.js';
import { accountPublication } from '../../loyalty-cabinet/rules/account-publication.rules.js';
import {
  CertificateClientChanged,
  CertificateExtended,
  CertificateVoided,
} from '../../loyalty/events/loyalty.events.js';
import { CERTIFICATE_POLICY } from '../../loyalty/policies/certificate.policy.js';
import {
  clientChangedPayload,
  extendedPayload,
  voidedPayload,
} from '../rules/certificate-audit.rules.js';
import { assertRefundWithinBalance } from '../rules/certificate-void.rules.js';

/** Events, audit and refund check of the manual operations on a certificate. */
export const CERTIFICATE_OPERATIONS_POLICY: AccountOperationsPolicy = {
  ledger: CERTIFICATE_POLICY,
  clientChanged: (before, previous, client, reason) =>
    accountPublication(
      CertificateClientChanged,
      { accountId: before.id, clientId: client?.id ?? null },
      {
        eventType: AuditEvent.CERTIFICATE_CLIENT_CHANGED,
        payload: clientChangedPayload(before, previous, client, reason),
      },
    ),
  extended: (before, after, validUntil, reason) =>
    accountPublication(
      CertificateExtended,
      { accountId: before.id, validUntil },
      {
        eventType: AuditEvent.CERTIFICATE_EXTENDED,
        payload: extendedPayload(before, after, reason),
      },
    ),
  voided: (before, reason, amount, currency) =>
    accountPublication(
      CertificateVoided,
      { accountId: before.id },
      {
        eventType: AuditEvent.CERTIFICATE_VOIDED,
        payload: voidedPayload(before, reason, amount ? { amount, currency } : null),
      },
    ),
  assertRefund: (before, amount) => assertRefundWithinBalance(amount, before.balance),
};
