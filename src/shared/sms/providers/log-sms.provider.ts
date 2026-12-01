import { Logger } from '@nestjs/common';
import { SmsSendStatus } from '../enums/sms-send-status.enum.js';
import { SmsMessage } from '../interfaces/sms-message.interface.js';
import { SmsProvider } from '../interfaces/sms-provider.interface.js';
import { SmsSendResult } from '../interfaces/sms-send-result.interface.js';

/** Dev and stage: the text goes to the log instead of a phone. */
export class LogSmsProvider implements SmsProvider {
  private readonly logger = new Logger(LogSmsProvider.name);

  async send({ phone, text }: SmsMessage): Promise<SmsSendResult> {
    this.logger.log(`SMS to ${phone}: ${text}`);
    return { status: SmsSendStatus.SENT, providerId: null };
  }

  async credits(): Promise<null> {
    return null;
  }
}
