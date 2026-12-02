import { SmsProviderKind } from '@prisma/client';
import { createSmsGateway } from './create-sms-gateway.js';
import { RocketSmsGateway } from './gateways/rocket-sms.gateway.js';
import { SmsAssistentGateway } from './gateways/sms-assistent.gateway.js';

describe('createSmsGateway', () => {
  it.each([
    [SmsProviderKind.ROCKET_SMS, RocketSmsGateway],
    [SmsProviderKind.SMS_ASSISTENT, SmsAssistentGateway],
  ])('%s', (provider, expected) => {
    expect(
      createSmsGateway(provider, { login: 'l', secret: 's' }),
    ).toBeInstanceOf(expected);
  });
});
