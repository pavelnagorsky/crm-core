import { createSmsProvider } from './create-sms-provider.js';
import { DisabledSmsProvider } from './providers/disabled-sms.provider.js';
import { LogSmsProvider } from './providers/log-sms.provider.js';
import { RocketSmsProvider } from './providers/rocket-sms.provider.js';

describe('createSmsProvider', () => {
  const account = {
    rocketApiUrl: 'https://sms.test',
    rocketLogin: 'login',
    rocketPasswordMd5: 'hash',
  };

  it.each([
    [false, account, LogSmsProvider],
    [true, account, RocketSmsProvider],
    [true, { ...account, rocketLogin: undefined }, DisabledSmsProvider],
    [true, { ...account, rocketPasswordMd5: '' }, DisabledSmsProvider],
  ])('client notifications %s', (enabled, config, expected) => {
    expect(
      createSmsProvider({ clientNotificationsEnabled: enabled }, config),
    ).toBeInstanceOf(expected);
  });
});
