import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
import { LoyaltyAccount, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { certificateDayLabel } from './certificate-notice.rules.js';

const NONE = '-';

/** «Подарок 50 · K7M-4QX2»: the template name of the sale and the code. */
export function certificateAuditTitle(
  account: Pick<LoyaltyAccount, 'name' | 'code'>,
): string {
  return `${account.name} · ${formatCertificateCode(account.code ?? '')}`;
}

function change(field: string, from: string, to: string): AuditFieldChange {
  return { field, from, to };
}

function personName(
  client: { firstName: string; lastName: string } | null,
): string {
  return client ? `${client.firstName} ${client.lastName}`.trim() : NONE;
}

/** CERTIFICATE_CLIENT_CHANGED: who it was linked to and who it is linked to now. */
export function clientChangedPayload(
  account: Pick<LoyaltyAccount, 'name' | 'code'>,
  before: { firstName: string; lastName: string } | null,
  after: { firstName: string; lastName: string } | null,
  reason: string | null,
): EntityAuditPayload {
  const changes = [change('client', personName(before), personName(after))];
  if (reason) changes.push(change('reason', NONE, reason));
  return { title: certificateAuditTitle(account), changes };
}

/** CERTIFICATE_EXTENDED: the new last day, and the balance an expired certificate got back. */
export function extendedPayload(
  before: Pick<LoyaltyAccount, 'name' | 'code' | 'validUntil' | 'balance'>,
  after: Pick<LoyaltyAccount, 'validUntil' | 'balance'>,
  reason: string,
): EntityAuditPayload {
  const changes = [
    change(
      'validUntil',
      certificateDayLabel(certificateValidUntilOf(before)),
      certificateDayLabel(certificateValidUntilOf(after)),
    ),
  ];
  if (!after.balance.eq(before.balance))
    changes.push(
      change(
        'balance',
        MoneyUtils.format(before.balance),
        MoneyUtils.format(after.balance),
      ),
    );
  changes.push(change('reason', NONE, reason));
  return { title: certificateAuditTitle(before), changes };
}

/** CERTIFICATE_VOIDED: the balance written off, the refund of money if any, and the reason. */
export function voidedPayload(
  before: Pick<LoyaltyAccount, 'name' | 'code' | 'balance'>,
  reason: string,
  refund: { amount: Prisma.Decimal; currency: string } | null,
): EntityAuditPayload {
  const changes = [
    change('balance', MoneyUtils.format(before.balance), MoneyUtils.format(0)),
  ];
  if (refund)
    changes.push(
      change(
        'refund',
        NONE,
        `${MoneyUtils.format(refund.amount)} ${refund.currency}`,
      ),
    );
  changes.push(change('reason', NONE, reason));
  return { title: certificateAuditTitle(before), changes };
}

/** CERTIFICATE_EXPIRED: the balance that burnt. */
export function expiredPayload(
  before: Pick<LoyaltyAccount, 'name' | 'code' | 'balance' | 'validUntil'>,
): EntityAuditPayload {
  return {
    title: certificateAuditTitle(before),
    changes: [
      change(
        'balance',
        MoneyUtils.format(before.balance),
        MoneyUtils.format(0),
      ),
      change(
        'validUntil',
        certificateDayLabel(certificateValidUntilOf(before)),
        NONE,
      ),
    ],
  };
}
