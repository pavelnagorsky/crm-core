import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SmsMessageKind } from '@prisma/client';
import { IFrontendConfig } from '../../../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { BookingPageLinksService } from '../../../booking-channels/services/booking-page-links.service.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../../domain-events/services/domain-event-inbox.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { BonusLedgerFacade } from '../../../loyalty/bonus-ledger.facade.js';
import { BonusNoticeAccount } from '../../../loyalty/interfaces/bonus-notice-account.interface.js';
import { BonusAdjustmentKind } from '../../../loyalty-bonuses/enums/bonus-adjustment-kind.enum.js';
import {
  BonusesAdjusted,
  BonusesEarned,
  BonusesExpiring,
  LevelChanged,
  LevelExpiring,
  ReferralRewarded,
} from '../../../loyalty-bonuses/events/bonus.events.js';
import { BonusProgramFacade } from '../../../loyalty-bonuses/program/bonus-program.facade.js';
import { bonusBurnDay } from '../../../loyalty-bonuses/program/rules/bonus-burn.rules.js';
import { brandBonusLocale } from '../../../loyalty-bonuses/program/rules/brand-bonus-locale.rules.js';
import {
  certificateDayLabel,
  certificateEmailDayLabel,
} from '../../../loyalty-certificates/rules/certificate-notice.rules.js';
import { EmailTemplate } from '../../../notifications/enums/email-template.enum.js';
import { BonusNotification } from '../../../notifications/messages/bonus.notification.js';
import { NotificationsService } from '../../../notifications/services/notifications.service.js';
import { ClientNotificationsFacade } from '../../client-notifications.facade.js';
import { SmsBonusKind } from '../../interfaces/sms-bonus-kind.interface.js';
import { shortLinkHost, shortLinkOrigin } from '../../rules/sms-link.rules.js';
import { BOOKING_PAGE_PATH, BONUS_NOTICES_QUEUE } from '../constants/loyalty-notices.constants.js';
import { BonusNoticeContent } from '../interfaces/bonus-notice-content.interface.js';
import { bookingPageLink } from '../rules/abonement-notice.rules.js';
import {
  bonusCountLabel,
  bonusNumberLabel,
  levelRewardLabel,
} from '../rules/bonus-notice.rules.js';

const EMAIL_TEMPLATES = {
  [SmsMessageKind.BONUS_EARNED]: EmailTemplate.BONUS_EARNED,
  [SmsMessageKind.BONUS_REFERRAL]: EmailTemplate.BONUS_REFERRAL,
  [SmsMessageKind.BONUS_EXPIRING]: EmailTemplate.BONUS_EXPIRING,
  [SmsMessageKind.LEVEL_UP]: EmailTemplate.LEVEL_UP,
  [SmsMessageKind.LEVEL_EXPIRING]: EmailTemplate.LEVEL_EXPIRING,
} as const satisfies Record<SmsBonusKind, EmailTemplate>;

/**
 * SMS and emails to the client about bonuses and levels (docs/loyalty-stage2-api.md, section 12),
 * from the location of the event (`message.locationId`: the purchase, the referred visit, the
 * manual operation or the notice location of the daily job). Each channel goes only if its switch
 * is on; a manual grant with `notify` sends only the SMS, whatever its switch. The inbox mark and
 * the messages commit together, so a redelivered event sends nothing twice.
 */
@Injectable()
@DomainEventSubscriber(BONUS_NOTICES_QUEUE, { skipsHistory: true })
export class BonusNoticesService {
  private readonly logger = new Logger(BonusNoticesService.name);
  private readonly host: string;
  private readonly origin: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: BonusLedgerFacade,
    private readonly program: BonusProgramFacade,
    private readonly clients: ClientsService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly notifications: NotificationsService,
    private readonly locations: LocationService,
    private readonly bookingLinks: BookingPageLinksService,
    private readonly inbox: DomainEventInbox,
    config: ConfigService,
  ) {
    const domain = config.get<IFrontendConfig>('frontend')!.domain;
    this.host = shortLinkHost(domain);
    this.origin = shortLinkOrigin(domain);
  }

  @OnDomainEvent(BonusesEarned)
  onEarned(
    message: DomainEventMessage<DomainEventData<typeof BonusesEarned>>,
  ): Promise<void> {
    return this.handle(message, (_account, currency) =>
      Promise.resolve(
        this.earned(
          SmsMessageKind.BONUS_EARNED,
          message.data.amount,
          message.data.balance,
          currency,
        ),
      ),
    );
  }

  @OnDomainEvent(BonusesAdjusted)
  onAdjusted(
    message: DomainEventMessage<DomainEventData<typeof BonusesAdjusted>>,
  ): Promise<void> {
    const { data } = message;
    if (
      !data.notify ||
      data.kind !== BonusAdjustmentKind.GRANT ||
      data.amount <= 0
    )
      return Promise.resolve();
    return this.handle(message, (_account, currency) =>
      Promise.resolve({
        ...this.earned(
          SmsMessageKind.BONUS_EARNED,
          data.amount,
          data.balance,
          currency,
        ),
        manual: true,
      }),
    );
  }

  @OnDomainEvent(ReferralRewarded)
  onReferral(
    message: DomainEventMessage<DomainEventData<typeof ReferralRewarded>>,
  ): Promise<void> {
    const { data } = message;
    return this.handle(message, async (account, currency) => {
      const friend = (
        await this.clients.contactsInBrand(account.brandId, [
          data.referredClientId,
        ])
      )
        .get(data.referredClientId)
        ?.firstName.trim();
      if (!friend) return null;
      const content = this.earned(
        SmsMessageKind.BONUS_REFERRAL,
        data.amount,
        data.balance,
        currency,
      );
      return {
        ...content,
        sms: { ...content.sms, friend },
        email: { ...content.email, friend },
      };
    });
  }

  @OnDomainEvent(BonusesExpiring)
  onExpiring(
    message: DomainEventMessage<DomainEventData<typeof BonusesExpiring>>,
  ): Promise<void> {
    const { data } = message;
    return this.handle(message, async (account, currency) => {
      if (
        !sameDay(account.expiringNoticeFor, data.burnOn) ||
        account.balance <= 0
      )
        return null;
      const program = await this.program.find(account.brandId);
      const locale = brandBonusLocale(
        await this.locations.listByBrand(account.brandId),
      );
      if (bonusBurnDay(account, program, locale.timezone) !== data.burnOn)
        return null;
      return {
        kind: SmsMessageKind.BONUS_EXPIRING,
        sms: {
          balance: bonusNumberLabel(account.balance),
          balanceText: bonusCountLabel(account.balance),
          date: certificateDayLabel(data.burnOn),
        },
        email: {
          balance: bonusCountLabel(account.balance),
          balanceMoney: money(account.balance, currency),
          date: certificateEmailDayLabel(data.burnOn),
        },
      };
    });
  }

  @OnDomainEvent(LevelChanged)
  onLevelChanged(
    message: DomainEventMessage<DomainEventData<typeof LevelChanged>>,
  ): Promise<void> {
    const { data } = message;
    const toLevelId = data.toLevelId;
    if (!data.notify || !toLevelId) return Promise.resolve();
    return this.handle(message, async (account, _currency) => {
      if (account.levelId !== toLevelId || !account.levelReviewOn) return null;
      const level = await this.level(account, toLevelId);
      if (!level) return null;
      return {
        kind: SmsMessageKind.LEVEL_UP,
        sms: { level: level.name, reward: levelRewardLabel(level) },
        email: {
          level: level.name,
          reward: levelRewardLabel(level),
          date: certificateEmailDayLabel(account.levelReviewOn),
        },
      };
    });
  }

  @OnDomainEvent(LevelExpiring)
  onLevelExpiring(
    message: DomainEventMessage<DomainEventData<typeof LevelExpiring>>,
  ): Promise<void> {
    const { data } = message;
    return this.handle(message, async (account, currency) => {
      if (
        account.levelId !== data.levelId ||
        !sameDay(account.levelReviewOn, data.reviewOn) ||
        !sameDay(account.levelNoticeFor, data.reviewOn)
      )
        return null;
      const level = await this.level(account, data.levelId);
      if (!level) return null;
      const remaining = MoneyUtils.formatCurrencyShort(
        data.keepRemaining,
        currency,
      );
      return {
        kind: SmsMessageKind.LEVEL_EXPIRING,
        sms: {
          level: level.name,
          reward: levelRewardLabel(level),
          amount: remaining,
          date: certificateDayLabel(data.reviewOn),
        },
        email: {
          level: level.name,
          reward: levelRewardLabel(level),
          remaining,
          date: certificateEmailDayLabel(data.reviewOn),
        },
      };
    });
  }

  /**
   * Claims the event and queues its notice in one transaction. `build` returns null when the
   * account moved on since the event (a visit, a new level): nothing goes, the next event tells.
   */
  private async handle(
    message: DomainEventMessage<{ accountId: string }>,
    build: (
      account: BonusNoticeAccount,
      currency: string,
    ) => Promise<BonusNoticeContent | null>,
  ): Promise<void> {
    const { accountId } = message.data;
    const locationId = message.locationId;
    const locale = locationId
      ? (await this.locations.getLocalesByIds([locationId])).get(locationId)
      : undefined;
    if (!locationId || !locale) {
      // Every bonus event names an active location; without one the claim stays free.
      this.logger.warn(
        `bonus notice without a location: accountId=${accountId} eventId=${message.id}`,
      );
      return;
    }
    const sent = await this.db.$transaction(async () => {
      if (!(await this.inbox.claim(message, BONUS_NOTICES_QUEUE))) return null;
      const account = await this.ledger.bonusNoticeAccount(accountId);
      if (!account) return { sms: false, email: false };
      const content = await build(account, locale.currency);
      if (!content) return { sms: false, email: false };
      return this.send(locationId, account, content);
    });
    if (!sent) {
      this.logger.log(
        `bonus notice already handled: accountId=${accountId} eventId=${message.id}`,
      );
      return;
    }
    this.logger.log(
      `bonus notice ${message.type}: accountId=${accountId} sms=${sent.sms} email=${sent.email}`,
    );
  }

  private async send(
    locationId: string,
    account: BonusNoticeAccount,
    content: BonusNoticeContent,
  ): Promise<{ sms: boolean; email: boolean }> {
    const { client } = account;
    const path = (await this.bookingLinks.pathsByLocation([locationId])).get(
      locationId,
    )?.path;
    const sms = client.phone
      ? await this.clientNotifications.queueBonusSms({
          kind: content.kind,
          accountId: account.id,
          locationId,
          phone: client.phone,
          clientName: `${client.firstName} ${client.lastName}`.trim(),
          values: {
            ...content.sms,
            link: bookingPageLink(this.host, BOOKING_PAGE_PATH, path) ?? '',
          },
          ignoreSwitch: content.manual,
        })
      : null;
    let email = false;
    if (
      !content.manual &&
      client.email &&
      (await this.clientNotifications.bonusEmailEnabled(
        locationId,
        content.kind,
      ))
    ) {
      await this.notifications.enqueue(
        new BonusNotification(EMAIL_TEMPLATES[content.kind], client.email, {
          ...content.email,
          locationId,
          accountId: account.id,
          recipientFirstName: client.firstName,
          link: bookingPageLink(this.origin, BOOKING_PAGE_PATH, path),
        }),
      );
      email = true;
    }
    return { sms: sms !== null, email };
  }

  private earned(
    kind:
      typeof SmsMessageKind.BONUS_EARNED | typeof SmsMessageKind.BONUS_REFERRAL,
    amount: number,
    balance: number,
    currency: string,
  ): BonusNoticeContent {
    return {
      kind,
      sms: {
        amount: bonusCountLabel(amount),
        balance: bonusNumberLabel(balance),
      },
      email: {
        amount: bonusCountLabel(amount),
        balance: bonusCountLabel(balance),
        balanceMoney: money(balance, currency),
      },
    };
  }

  private async level(account: BonusNoticeAccount, levelId: string) {
    const program = await this.program.find(account.brandId);
    return program?.enabled
      ? program.levels.find((level) => level.id === levelId)
      : undefined;
  }
}

function sameDay(value: Date | null, day: string): boolean {
  return value !== null && TimeUtils.dateOnlyStr(value) === day;
}

/** `120 BYN`: bonuses are units of the currency. */
function money(count: number, currency: string): string | null {
  return currency ? MoneyUtils.formatCurrencyShort(String(count), currency) : null;
}
