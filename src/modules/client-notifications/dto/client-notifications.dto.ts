import { ApiProperty } from '@nestjs/swagger';
import { SmsMessageKind } from '@prisma/client';
import { SmsConnectionDto } from '../../sms-connection/dto/sms-connection.dto.js';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { SMS_EVENT_SETTINGS } from '../constants/sms-event-settings.constants.js';
import { ClientNotificationsView } from '../interfaces/client-notifications-view.interface.js';
import { ClientEmailNotificationsDto } from './client-email-notifications.dto.js';
import { NoticeBotDto } from './notice-bot.dto.js';
import { SmsDefaultTextsDto } from './sms-default-texts.dto.js';
import { SmsEventNotificationsDto } from './sms-event-notifications.dto.js';
import { SmsLengthContextDto } from './sms-length-context.dto.js';
import { SmsReminderTextDto } from './sms-reminder-text.dto.js';
import { SmsReminderDto } from './sms-reminder.dto.js';

/** The «Клиентам» tab: what clients hear about their bookings, by event and channel. */
export class ClientNotificationsDto {
  @ApiProperty({
    type: () => SmsConnectionDto,
    nullable: true,
    description: 'Null: no SMS service connected, the SMS column is inactive',
  })
  connection: SmsConnectionDto | null;

  @ApiProperty({
    type: Boolean,
    description:
      'The location collects reviews (location setting). False: the review request row is inactive and nothing is sent',
  })
  reviewsEnabled: boolean;

  @ApiProperty({
    type: () => NoticeBotDto,
    nullable: true,
    description:
      'The Telegram bot of the business, for anyone who may read these settings. Null: no bot is open to clients, there is no Telegram column',
  })
  clientBot: NoticeBotDto | null;

  @ApiProperty({ type: () => ClientEmailNotificationsDto })
  email: ClientEmailNotificationsDto;

  @ApiProperty({ type: () => SmsEventNotificationsDto })
  sms: SmsEventNotificationsDto;

  @ApiProperty({ type: () => SmsReminderDto, isArray: true })
  reminders: SmsReminderDto[];

  @ApiProperty({ type: () => SmsReminderTextDto })
  reminderText: SmsReminderTextDto;

  @ApiProperty({
    type: () => SmsReminderTextDto,
    description:
      'Text of the SMS with a link to a certificate, sent by hand from the certificate card; it has no switch',
  })
  certificateLinkText: SmsReminderTextDto;

  @ApiProperty({ type: () => SmsDefaultTextsDto })
  defaults: SmsDefaultTextsDto;

  @ApiProperty({ type: () => SmsLengthContextDto })
  lengthContext: SmsLengthContextDto;

  static fromView(
    this: void,
    view: ClientNotificationsView,
  ): ClientNotificationsDto {
    const { row } = view;
    const sms = Object.fromEntries(
      SMS_EVENT_SETTINGS.map((setting) => [
        setting.key,
        {
          enabled: row[setting.toggle],
          telegram: setting.telegram && row[setting.telegram],
          text: row[setting.text] ?? SMS_DEFAULT_TEXTS[setting.kind],
          isDefault: row[setting.text] === null,
        },
      ]),
    ) as unknown as SmsEventNotificationsDto;
    return {
      connection: view.connection,
      reviewsEnabled: view.reviewsEnabled,
      clientBot: view.clientBot,
      email: {
        staffCreated: row.emailStaffCreated,
        staffRescheduled: row.emailStaffRescheduled,
        staffCancelled: row.emailStaffCancelled,
        certificateRedeemed: row.emailCertificateRedeemed,
        certificateExpiring: row.emailCertificateExpiring,
        abonementExpiring: row.emailAbonementExpiring,
        bonusEarned: row.emailBonusEarned,
        bonusReferral: row.emailBonusReferral,
        bonusExpiring: row.emailBonusExpiring,
        levelUp: row.emailLevelUp,
        levelExpiring: row.emailLevelExpiring,
      },
      sms,
      reminders: view.reminders.map(SmsReminderDto.fromEntity),
      reminderText: {
        text: row.textReminder ?? SMS_DEFAULT_TEXTS[SmsMessageKind.REMINDER],
        isDefault: row.textReminder === null,
      },
      certificateLinkText: {
        text:
          row.textCertificateLink ??
          SMS_DEFAULT_TEXTS[SmsMessageKind.CERTIFICATE_LINK],
        isDefault: row.textCertificateLink === null,
      },
      defaults: { ...SMS_DEFAULT_TEXTS },
      lengthContext: SmsLengthContextDto.fromContext(view.lengthContext),
    };
  }
}
