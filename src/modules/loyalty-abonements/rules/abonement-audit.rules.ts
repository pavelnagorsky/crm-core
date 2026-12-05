import { LoyaltyAccount, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';
import { certificateDayLabel } from '../../loyalty-certificates/rules/certificate-notice.rules.js';
import { formatCertificateSerial } from '../../loyalty/rules/certificate-code.rules.js';

const NONE = '-';

type Titled = Pick<LoyaltyAccount, 'name' | 'serialNumber'>;

/** «Массаж спины ×10 · № 000031»: the template name of the sale and the number. */
export function abonementAuditTitle(account: Titled): string {
  return `${account.name} · ${formatCertificateSerial(account.serialNumber ?? 0)}`;
}

function change(field: string, from: string, to: string): AuditFieldChange {
  return { field, from, to };
}

function visits(value: Prisma.Decimal | number): string {
  return String(typeof value === 'number' ? value : value.toNumber());
}

function dayOrNone(day: Date | string | null): string {
  return day ? certificateDayLabel(day) : NONE;
}

function withReason(
  changes: AuditFieldChange[],
  reason: string | null,
): AuditFieldChange[] {
  return reason ? [...changes, change('reason', NONE, reason)] : changes;
}

/** ABONEMENT_WRITTEN_OFF: visits of the abonement before and after, the service, the reason. */
export function writtenOffPayload(
  before: Titled & Pick<LoyaltyAccount, 'balance'>,
  after: Pick<LoyaltyAccount, 'balance'>,
  counterTitle: string | null,
  reason: string,
): EntityAuditPayload {
  const changes = [change('visits', visits(before.balance), visits(after.balance))];
  if (counterTitle) changes.push(change('counter', NONE, counterTitle));
  return { title: abonementAuditTitle(before), changes: withReason(changes, reason) };
}

/** ABONEMENT_FROZEN: the freeze days and the last day before and after. */
export function frozenPayload(
  before: Titled & Pick<LoyaltyAccount, 'validUntil'>,
  after: Pick<LoyaltyAccount, 'validUntil'>,
  freeze: { startDate: Date; endDate: Date; days: number },
  reason: string | null,
): EntityAuditPayload {
  const period =
    freeze.days > 0
      ? `${certificateDayLabel(freeze.startDate)} - ${certificateDayLabel(freeze.endDate)}`
      : NONE;
  return {
    title: abonementAuditTitle(before),
    changes: withReason(
      [
        change('freeze', NONE, period),
        change(
          'validUntil',
          dayOrNone(before.validUntil),
          dayOrNone(after.validUntil),
        ),
      ],
      reason,
    ),
  };
}

/** ABONEMENT_CLIENT_CHANGED: who owned it and who owns it now. */
export function clientChangedPayload(
  account: Titled,
  before: { firstName: string; lastName: string } | null,
  after: { firstName: string; lastName: string },
  reason: string | null,
): EntityAuditPayload {
  const name = (client: { firstName: string; lastName: string } | null) =>
    client ? `${client.firstName} ${client.lastName}`.trim() : NONE;
  return {
    title: abonementAuditTitle(account),
    changes: withReason([change('client', name(before), name(after))], reason),
  };
}

/** ABONEMENT_EXTENDED: the new last day, and the visits an expired abonement got back. */
export function extendedPayload(
  before: Titled & Pick<LoyaltyAccount, 'validUntil' | 'balance'>,
  after: Pick<LoyaltyAccount, 'validUntil' | 'balance'>,
  reason: string,
): EntityAuditPayload {
  const changes = [
    change(
      'validUntil',
      dayOrNone(before.validUntil),
      dayOrNone(after.validUntil),
    ),
  ];
  if (!after.balance.eq(before.balance))
    changes.push(
      change('visits', visits(before.balance), visits(after.balance)),
    );
  return { title: abonementAuditTitle(before), changes: withReason(changes, reason) };
}

/** ABONEMENT_REFUNDED: the visits that went, the money given back, the reason. */
export function refundedPayload(
  before: Titled & Pick<LoyaltyAccount, 'balance'>,
  refund: { amount: Prisma.Decimal; currency: string },
  reason: string,
): EntityAuditPayload {
  return {
    title: abonementAuditTitle(before),
    changes: withReason(
      [
        change('visits', visits(before.balance), visits(0)),
        change(
          'refund',
          NONE,
          `${MoneyUtils.format(refund.amount)} ${refund.currency}`,
        ),
      ],
      reason,
    ),
  };
}

/** ABONEMENT_EXPIRED: the visits that burnt. */
export function expiredPayload(
  before: Titled & Pick<LoyaltyAccount, 'balance' | 'validUntil'>,
  after: Pick<LoyaltyAccount, 'balance'>,
): EntityAuditPayload {
  return {
    title: abonementAuditTitle(before),
    changes: [
      change('visits', visits(before.balance), visits(after.balance)),
      change('validUntil', dayOrNone(before.validUntil), NONE),
    ],
  };
}
