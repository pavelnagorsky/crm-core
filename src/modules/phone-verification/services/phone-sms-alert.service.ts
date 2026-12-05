import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IMailerConfig } from '../../../config/interfaces/mailer-config.interface.js';
import { PhoneSmsAlert } from '../../notifications/enums/phone-sms-alert.enum.js';
import { PhoneSmsAlertNotification } from '../../notifications/messages/phone-sms-alert.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';

/**
 * Emails about SMS codes to Klendo support, through the email queue. An alert never fails the
 * verification: a failure to queue it is only logged.
 */
@Injectable()
export class PhoneSmsAlertService {
  private readonly logger = new Logger(PhoneSmsAlertService.name);
  private readonly supportEmail: string;

  constructor(
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.supportEmail =
      config.getOrThrow<IMailerConfig>('emailConfig').supportEmail;
  }

  async send(kind: PhoneSmsAlert, details: string): Promise<void> {
    try {
      await this.notifications.enqueue(
        new PhoneSmsAlertNotification(this.supportEmail, kind, details),
      );
    } catch (e) {
      this.logger.error(
        `Phone SMS alert ${kind} not queued: ${(e as Error).message}`,
        (e as Error).stack,
      );
    }
  }
}
