import { SmsProviderKind } from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** The location's SMS service started refusing every message; once per breakdown. */
export const SmsServiceFailed = defineDomainEvent<{
  provider: SmsProviderKind;
  error: SmsServiceError;
}>('sms.service-failed');
