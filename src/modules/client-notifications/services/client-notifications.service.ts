import { HttpStatus, Injectable } from '@nestjs/common';
import { SmsMessageKind, SmsReminderKind } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { sendsNews } from '../../client-bot/rules/client-bot-state.js';
import { ClientBots } from '../../client-bot/services/client-bots.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import {
  SMS_ABONEMENT_KINDS,
  SMS_BONUS_KINDS,
  SMS_CERTIFICATE_KINDS,
  SMS_DEFAULT_TEXTS,
  SMS_SERIES_KINDS,
  SMS_SESSION_KINDS,
  SmsTextKind,
} from '../constants/sms-default-texts.js';
import { SMS_EVENT_SETTINGS } from '../constants/sms-event-settings.constants.js';
import { UpdateClientNotificationsDto } from '../dto/update-client-notifications.dto.js';
import { SmsTextFamily } from '../enums/sms-text-family.enum.js';
import { SmsTextProblem } from '../enums/sms-text-problem.enum.js';
import { ClientNotificationsFormRow } from '../interfaces/client-notifications-form-row.interface.js';
import { ClientNotificationsView } from '../interfaces/client-notifications-view.interface.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';
import { smsTextProblem } from '../rules/sms-length.rules.js';
import {
  hasDuplicateReminders,
  sameReminder,
} from '../rules/sms-reminder.rules.js';
import { BookingReminderService } from './booking-reminder.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsLocationService } from './sms-location.service.js';

const TEXT_ERRORS = {
  [SmsTextProblem.EMPTY]: ErrorCode.SMS_TEXT_EMPTY,
  [SmsTextProblem.UNKNOWN_VARIABLE]: ErrorCode.SMS_TEXT_UNKNOWN_VARIABLE,
  [SmsTextProblem.TOO_LONG]: ErrorCode.SMS_TEXT_TOO_LONG,
};

/** The «Клиентам» tab: reads and saves the settings of a location. */
@Injectable()
export class ClientNotificationsService {
  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsConnectionFacade,
    private readonly locations: SmsLocationService,
    private readonly reminders: BookingReminderService,
    private readonly brands: LocationService,
    private readonly bots: ClientBots,
  ) {}

  async view(locationId: string): Promise<ClientNotificationsView> {
    const lengthContext = await this.locations.lengthContext(locationId);
    const { brandId } = await this.brands.getBookingSettings(locationId);
    const [connection, row, reminders, reviewsEnabled, bot] = await Promise.all(
      [
        this.connections.view(locationId),
        this.settings.get(locationId),
        this.settings.reminders(locationId),
        this.locations.reviewsEnabled(locationId),
        this.bots.opened(brandId),
      ],
    );
    return {
      connection,
      row,
      reminders,
      lengthContext,
      reviewsEnabled,
      clientBot: bot && { sendsNow: sendsNews(bot) },
    };
  }

  /**
   * Replaces the settings. A text equal to the default is kept as null, so it follows the
   * default. Errors carry `{ field }`: `sms.<event>` or `reminderText`.
   */
  async update(
    locationId: string,
    dto: UpdateClientNotificationsDto,
  ): Promise<ClientNotificationsView> {
    const [context, current, currentReminders] = await Promise.all([
      this.locations.lengthContext(locationId),
      this.settings.get(locationId),
      this.settings.reminders(locationId),
    ]);
    if (hasDuplicateReminders(dto.reminders.map(toRule)))
      throw new AppException(ErrorCode.SMS_REMINDER_DUPLICATE);

    const row: ClientNotificationsFormRow = {
      emailStaffCreated: dto.email.staffCreated,
      emailStaffRescheduled: dto.email.staffRescheduled,
      emailStaffCancelled: dto.email.staffCancelled,
      smsSelfBooked: false,
      smsSelfRescheduled: false,
      smsRequestConfirmed: false,
      smsStaffCreated: false,
      smsStaffRescheduled: false,
      smsStaffCancelled: false,
      smsReviewRequest: false,
      textSelfBooked: null,
      textSelfRescheduled: null,
      textRequestConfirmed: null,
      textStaffCreated: null,
      textStaffRescheduled: null,
      textStaffCancelled: null,
      textReviewRequest: null,
      smsCertificateRedeemed: false,
      smsCertificateExpiring: false,
      emailCertificateRedeemed: dto.email.certificateRedeemed,
      emailCertificateExpiring: dto.email.certificateExpiring,
      textCertificateLink: storedText(
        dto.certificateLinkText,
        SmsMessageKind.CERTIFICATE_LINK,
        context,
        'certificateLinkText',
      ),
      textCertificateRedeemed: null,
      textCertificateExpiring: null,
      smsAbonementExpiring: false,
      emailAbonementExpiring: dto.email.abonementExpiring,
      textAbonementExpiring: null,
      smsBonusEarned: false,
      smsBonusReferral: false,
      smsBonusExpiring: false,
      smsLevelUp: false,
      smsLevelExpiring: false,
      emailBonusEarned: dto.email.bonusEarned,
      emailBonusReferral: dto.email.bonusReferral,
      emailBonusExpiring: dto.email.bonusExpiring,
      emailLevelUp: dto.email.levelUp,
      emailLevelExpiring: dto.email.levelExpiring,
      textBonusEarned: null,
      textBonusReferral: null,
      textBonusExpiring: null,
      textLevelUp: null,
      textLevelExpiring: null,
      smsSessionStaffChanged: false,
      textSessionStaffChanged: null,
      smsSessionCancelled: false,
      textSessionCancelled: null,
      smsSeriesEnrolled: false,
      textSeriesEnrolled: null,
      smsSeriesChanged: false,
      textSeriesChanged: null,
      smsSeriesEnded: false,
      textSeriesEnded: null,
      smsSeriesLeft: false,
      textSeriesLeft: null,
      smsWaitlistEnrolled: false,
      textWaitlistEnrolled: null,
      telegramSelfBooked: current.telegramSelfBooked,
      telegramSelfRescheduled: current.telegramSelfRescheduled,
      telegramStaffCreated: current.telegramStaffCreated,
      telegramStaffRescheduled: current.telegramStaffRescheduled,
      telegramStaffCancelled: current.telegramStaffCancelled,
      telegramSessionStaffChanged: current.telegramSessionStaffChanged,
      telegramSessionCancelled: current.telegramSessionCancelled,
      telegramSeriesEnrolled: current.telegramSeriesEnrolled,
      telegramSeriesChanged: current.telegramSeriesChanged,
      telegramSeriesEnded: current.telegramSeriesEnded,
      telegramSeriesLeft: current.telegramSeriesLeft,
      telegramWaitlistEnrolled: current.telegramWaitlistEnrolled,
      textReminder: storedText(
        dto.reminderText,
        SmsMessageKind.REMINDER,
        context,
        'reminderText',
      ),
    };
    for (const setting of SMS_EVENT_SETTINGS) {
      const event = dto.sms[setting.key];
      row[setting.toggle] = event.enabled;
      if (setting.telegram)
        row[setting.telegram] = event.telegram ?? row[setting.telegram];
      row[setting.text] = storedText(
        event.text,
        setting.kind,
        context,
        `sms.${setting.key}`,
      );
    }
    await this.settings.save(
      locationId,
      row,
      dto.reminders.map((reminder) => {
        const rule = toRule(reminder);
        return {
          ...rule,
          telegram:
            reminder.telegram ??
            currentReminders.some(
              (old) => old.telegram && sameReminder(old, rule),
            ),
        };
      }),
    );
    await this.reminders.resyncLocation(locationId);
    return this.view(locationId);
  }
}

function toRule(reminder: UpdateClientNotificationsDto['reminders'][number]) {
  const days = reminder.kind === SmsReminderKind.DAYS_AT_TIME;
  return {
    enabled: reminder.enabled,
    kind: reminder.kind,
    days: days ? (reminder.days ?? null) : null,
    time: days ? (reminder.time ?? null) : null,
    hours: days ? null : (reminder.hours ?? null),
  };
}

/** Null for the default text; throws when the text cannot be saved. */
function storedText(
  text: string | null | undefined,
  kind: SmsTextKind,
  context: SmsLengthContext,
  field: string,
): string | null {
  if (text === null || text === undefined) return null;
  const trimmed = text.trim();
  if (trimmed === SMS_DEFAULT_TEXTS[kind]) return null;
  const problem = smsTextProblem(trimmed, context, textFamily(kind));
  if (problem)
    throw new AppException(TEXT_ERRORS[problem], HttpStatus.BAD_REQUEST, {
      field,
    });
  return trimmed;
}

function textFamily(kind: SmsTextKind): SmsTextFamily {
  if (SMS_CERTIFICATE_KINDS.includes(kind)) return SmsTextFamily.CERTIFICATE;
  if (SMS_ABONEMENT_KINDS.includes(kind)) return SmsTextFamily.ABONEMENT;
  if (SMS_BONUS_KINDS.includes(kind)) return SmsTextFamily.BONUS;
  if (SMS_SESSION_KINDS.includes(kind)) return SmsTextFamily.SESSION;
  if (SMS_SERIES_KINDS.includes(kind)) return SmsTextFamily.SERIES;
  return SmsTextFamily.BOOKING;
}
