import { Injectable } from '@nestjs/common';
import { PlatformFeature } from '@prisma/client';
import { subDays, subMonths } from 'date-fns';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AssistantRequestUsageService } from '../../assistant-chat/services/assistant-request-usage.service.js';
import { AiToolUsageService } from '../../assistant-tools/services/ai-tool-usage.service.js';
import { BookingActivityService } from '../../bookings/aggregates/services/booking-activity.service.js';
import { MESSAGE_RETENTION_DAYS } from '../../client-bot/constants/client-bot.constants.js';
import { ClientBotUsageService } from '../../client-bot/services/client-bot-usage.service.js';
import { SMS_LOG_RETENTION_MONTHS } from '../../client-notifications/constants/sms-queue.constants.js';
import { SmsUsageService } from '../../client-notifications/services/sms-usage.service.js';
import { InventoryUsageService } from '../../inventory/services/inventory-usage.service.js';
import { LoyaltyUsageService } from '../../loyalty/services/loyalty-usage.service.js';
import { MAILING_RETENTION_MONTHS } from '../../mailings/constants/mailing.constants.js';
import { MailingUsageService } from '../../mailings/services/mailing-usage.service.js';
import { OrderActivityService } from '../../orders/aggregates/services/order-activity.service.js';
import { PayrollUsageService } from '../../payroll/periods/services/payroll-usage.service.js';
import { CARD_RETENTION_DAYS } from '../../telegram/constants/telegram.constants.js';
import { TelegramCardUsageService } from '../../telegram/services/telegram-card-usage.service.js';
import { FeatureSource } from '../interfaces/feature-source.interface.js';

/** The day of the cut itself is partly gone, and a zone may be a day off it. */
const retainedAfter = (cut: Date) =>
  TimeUtils.addDaysStr(TimeUtils.dateOnlyStr(cut), 2);

/** Where the use of each feature is read from. A feature may have two sources. */
@Injectable()
export class FeatureSourcesService {
  constructor(
    private readonly bookings: BookingActivityService,
    private readonly orders: OrderActivityService,
    private readonly sms: SmsUsageService,
    private readonly loyalty: LoyaltyUsageService,
    private readonly mailings: MailingUsageService,
    private readonly inventory: InventoryUsageService,
    private readonly payroll: PayrollUsageService,
    private readonly clientBot: ClientBotUsageService,
    private readonly cards: TelegramCardUsageService,
    private readonly aiCalls: AiToolUsageService,
    private readonly aiQuestions: AssistantRequestUsageService,
  ) {}

  list(): FeatureSource[] {
    return [
      {
        feature: PlatformFeature.ONLINE_BOOKING,
        load: (from, to) => this.bookings.onlineUsageByDay(from, to),
      },
      {
        feature: PlatformFeature.SMS,
        load: (from, to) => this.sms.usageByDay(from, to),
        retainedFrom: (now) =>
          retainedAfter(subMonths(now, SMS_LOG_RETENTION_MONTHS)),
      },
      {
        feature: PlatformFeature.BONUSES,
        load: (from, to) => this.loyalty.bonusUsageByDay(from, to),
      },
      {
        feature: PlatformFeature.CERTIFICATES,
        load: (from, to) => this.loyalty.soldAccountsUsageByDay(from, to),
      },
      {
        feature: PlatformFeature.MAILINGS,
        load: (from, to) => this.mailings.usageByDay(from, to),
        retainedFrom: (now) =>
          retainedAfter(subMonths(now, MAILING_RETENTION_MONTHS)),
      },
      {
        feature: PlatformFeature.SALES,
        load: (from, to) => this.orders.usageByDay(from, to),
      },
      {
        feature: PlatformFeature.INVENTORY,
        load: (from, to) => this.inventory.usageByDay(from, to),
      },
      {
        feature: PlatformFeature.PAYROLL,
        load: (from, to) => this.payroll.usageByDay(from, to),
      },
      {
        feature: PlatformFeature.GROUP_CLASSES,
        load: (from, to) => this.bookings.groupClassUsageByDay(from, to),
      },
      {
        feature: PlatformFeature.RENTAL,
        load: (from, to) => this.bookings.rentalUsageByDay(from, to),
      },
      {
        feature: PlatformFeature.CLIENT_BOT,
        load: (from, to) => this.clientBot.usageByDay(from, to),
        retainedFrom: (now) =>
          retainedAfter(subDays(now, MESSAGE_RETENTION_DAYS)),
      },
      {
        feature: PlatformFeature.STAFF_BOT,
        load: (from, to) => this.cards.usageByDay(from, to),
        retainedFrom: (now) => retainedAfter(subDays(now, CARD_RETENTION_DAYS)),
      },
      {
        feature: PlatformFeature.AI_AGENT,
        load: (from, to) => this.aiCalls.usageByDay(from, to),
      },
      {
        feature: PlatformFeature.AI_AGENT,
        load: (from, to) => this.aiQuestions.usageByDay(from, to),
      },
    ];
  }
}
