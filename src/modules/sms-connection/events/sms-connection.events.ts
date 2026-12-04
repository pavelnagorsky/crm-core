import { SmsProviderKind } from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** The location's SMS service started refusing every message; once per breakdown. */
export const SmsServiceFailed = defineDomainEvent<{
  provider: SmsProviderKind;
  error: SmsServiceError;
}>('sms.service-failed');

/**
 * The location's SMS balance will last fewer than 7 days at the average use of the last 30 days.
 * Once per drop below the threshold (`SmsConnection.lowBalanceNotifiedAt`). Actor SYSTEM.
 */
export const SmsBalanceLow = defineDomainEvent<{
  /** Messages left, when the service counts them. */
  smsLeft: number | null;
  /** Money left, decimal string, when the service reports it. */
  moneyLeft: string | null;
  /** Whole days left at the average use, at least 0. */
  daysLeft: number;
}>('sms.balance-low');
