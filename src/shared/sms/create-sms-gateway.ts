import { SmsProviderKind } from '@prisma/client';
import { RocketSmsGateway } from './gateways/rocket-sms.gateway.js';
import { SmsAssistentGateway } from './gateways/sms-assistent.gateway.js';
import { SmsCredentials } from './interfaces/sms-credentials.interface.js';
import { SmsGateway } from './interfaces/sms-gateway.interface.js';

/** A gateway to a location's own account; one per connection, not one for the platform. */
export function createSmsGateway(
  provider: SmsProviderKind,
  credentials: SmsCredentials,
): SmsGateway {
  switch (provider) {
    case SmsProviderKind.ROCKET_SMS:
      return new RocketSmsGateway(credentials);
    case SmsProviderKind.SMS_ASSISTENT:
      return new SmsAssistentGateway(credentials);
  }
}
