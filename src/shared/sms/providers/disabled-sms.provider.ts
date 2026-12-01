import { SmsSendStatus } from '../enums/sms-send-status.enum.js';
import { SmsProvider } from '../interfaces/sms-provider.interface.js';
import { SmsSendResult } from '../interfaces/sms-send-result.interface.js';

export class DisabledSmsProvider implements SmsProvider {
  async send(): Promise<SmsSendResult> {
    return {
      status: SmsSendStatus.REJECTED,
      providerId: null,
      error: 'SMS is disabled',
    };
  }

  async credits(): Promise<null> {
    return null;
  }
}
