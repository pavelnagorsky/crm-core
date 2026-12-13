import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';

const NONE = '-';

/** «Бонусы · Мария Иванова»: the bonus account of a client in the journal. */
export function bonusAuditTitle(client: { firstName: string; lastName: string }): string {
  return `Бонусы · ${`${client.firstName} ${client.lastName}`.trim()}`;
}

function change(field: string, from: string | number, to: string | number): AuditFieldChange {
  return { field, from: String(from), to: String(to) };
}

/** BONUS_ADJUSTED: the balance before and after a grant or deduction by hand, and why. */
export function bonusAdjustedPayload(
  client: { firstName: string; lastName: string },
  before: number,
  after: number,
  reason: string,
): EntityAuditPayload {
  return {
    title: bonusAuditTitle(client),
    changes: [change('balance', before, after), change('reason', NONE, reason)],
  };
}

/** BONUS_EXPIRED: the balance that burnt and why. */
export function bonusExpiredPayload(
  client: { firstName: string; lastName: string },
  balance: number,
  reason: string,
): EntityAuditPayload {
  return {
    title: bonusAuditTitle(client),
    changes: [change('balance', balance, 0), change('reason', NONE, reason)],
  };
}

/** The reason of an expiry line: «Не было визитов 180 дней». */
export function bonusExpiryReason(expiryDays: number): string {
  return `Не было визитов ${expiryDays} ${daysNoun(expiryDays)}`;
}

const DAYS = new Intl.PluralRules('ru-RU');

function daysNoun(days: number): string {
  const rule = DAYS.select(days);
  return rule === 'one' ? 'день' : rule === 'few' ? 'дня' : 'дней';
}
