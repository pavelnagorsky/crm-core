import { INotificationsConfig } from '../../config/interfaces/notifications-config.interface.js';
import { ISmsConfig } from './interfaces/sms-config.interface.js';
import { SmsProvider } from './interfaces/sms-provider.interface.js';
import { DisabledSmsProvider } from './providers/disabled-sms.provider.js';
import { LogSmsProvider } from './providers/log-sms.provider.js';
import { RocketSmsProvider } from './providers/rocket-sms.provider.js';

/** A real SMS only where a business's clients are notified at all (see INotificationsConfig). */
export function createSmsProvider(
  { clientNotificationsEnabled }: INotificationsConfig,
  { rocketApiUrl, rocketLogin, rocketPasswordMd5, rocketSender }: ISmsConfig,
): SmsProvider {
  if (!clientNotificationsEnabled) return new LogSmsProvider();
  if (!rocketLogin || !rocketPasswordMd5) return new DisabledSmsProvider();
  return new RocketSmsProvider(
    rocketApiUrl,
    rocketLogin,
    rocketPasswordMd5,
    rocketSender,
  );
}
