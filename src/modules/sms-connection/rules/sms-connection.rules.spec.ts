import { HttpStatus } from '@nestjs/common';
import { SmsProviderKind } from '@prisma/client';
import { SmsErrorCode } from '../../../shared/sms/enums/sms-error-code.enum.js';
import {
  canKeepSecret,
  checkFailure,
  isSenderAllowed,
} from './sms-connection.rules.js';

describe('sms connection rules', () => {
  const rocket = { provider: SmsProviderKind.ROCKET_SMS, login: '190000000' };

  it.each([
    [rocket, rocket, true],
    [rocket, { ...rocket, login: '190000001' }, false],
    [rocket, { ...rocket, provider: SmsProviderKind.SMS_ASSISTENT }, false],
    [null, rocket, false],
  ])('keeps the secret of %j for %j: %s', (existing, input, expected) => {
    expect(canKeepSecret(existing, input)).toBe(expected);
  });

  const senders = [
    { name: 'SALON', ready: true },
    { name: 'NEW', ready: false },
  ];

  it.each([
    [null, true],
    ['SALON', true],
    ['NEW', false],
    ['OTHER', false],
  ])('sender %j allowed: %s', (sender, expected) => {
    expect(isSenderAllowed(sender, senders)).toBe(expected);
  });

  it.each([
    [
      SmsErrorCode.UNAVAILABLE,
      'SMS_PROVIDER_UNAVAILABLE',
      HttpStatus.BAD_GATEWAY,
    ],
    [SmsErrorCode.AUTH_FAILED, 'SMS_AUTH_FAILED', HttpStatus.BAD_REQUEST],
    [SmsErrorCode.BLOCKED, 'SMS_AUTH_FAILED', HttpStatus.BAD_REQUEST],
  ])('a failed check for %s is %s', (reason, code, status) => {
    const error = checkFailure(reason);
    expect(error.errorCode).toBe(code);
    expect(error.getStatus()).toBe(status);
    expect(error.payload).toEqual({ reason });
  });
});
