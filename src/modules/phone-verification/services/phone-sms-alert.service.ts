import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IMailerConfig } from '../../../config/interfaces/mailer-config.interface.js';
import { PhoneSmsAlert } from '../../notifications/enums/phone-sms-alert.enum.js';
import { PhoneSmsAlertNotification } from '../../notifications/messages/phone-sms-alert.notification.js';
import { NOTIFICATION_EVENT } from '../../notifications/services/notifications.service.js';

/** Emails about SMS codes to Klendo support. */
@Injectable()
export class PhoneSmsAlertService {
  private readonly supportEmail: string;

  constructor(
    private readonly emitter: EventEmitter2,
    config: ConfigService,
  ) {
    this.supportEmail =
      config.getOrThrow<IMailerConfig>('emailConfig').supportEmail;
  }

  send(kind: PhoneSmsAlert, details: string): void {
    this.emitter.emit(
      NOTIFICATION_EVENT,
      new PhoneSmsAlertNotification(this.supportEmail, kind, details),
    );
  }
}
