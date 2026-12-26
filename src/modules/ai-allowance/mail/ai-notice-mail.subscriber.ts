import { Injectable } from '@nestjs/common';
import { AiFeature, AiNoticeKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BillingLinkService } from '../../billing/mail/services/billing-link.service.js';
import { BillingMailSender } from '../../billing/mail/services/billing-mail-sender.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { AiStoppedVariant } from '../../notifications/enums/ai-stopped-variant.enum.js';
import { AiPausedNotification } from '../../notifications/messages/ai-paused.notification.js';
import { AiStoppedNotification } from '../../notifications/messages/ai-stopped.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { AI_NOTICE_MAIL_QUEUE } from '../constants/ai-notice-mail.constants.js';
import { AiNoticeDue, AiPaused } from '../events/ai-allowance.events.js';

/**
 * To the owners when their requests or dialogues ran out; that they are about to goes to the bell and Telegram. To Klendo
 * when the ceiling of a day is near or reached.
 */
@Injectable()
@DomainEventSubscriber(AI_NOTICE_MAIL_QUEUE)
export class AiNoticeMailSubscriber {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly notifications: NotificationsService,
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly brands: BrandService,
  ) {}

  @OnDomainEvent(AiNoticeDue)
  async onNoticeDue(
    message: DomainEventMessage<DomainEventData<typeof AiNoticeDue>>,
  ): Promise<void> {
    const {
      brandId,
      data: { feature, kind, requests },
    } = message;
    if (!brandId || kind !== AiNoticeKind.REQUESTS_OVER) return;
    const [recipients, brandName] = await Promise.all([
      this.sender.owners(brandId),
      this.brands.findName(brandId),
    ]);
    if (!brandName) return;
    const isTrial = !requests.renewsOn;
    const stopped =
      feature === AiFeature.CLIENT_BOOKING
        ? {
            variant: isTrial
              ? AiStoppedVariant.CLIENT_TRIAL
              : AiStoppedVariant.CLIENT_PACK,
            actionLink: this.links.clientBot(brandId),
          }
        : {
            variant: isTrial
              ? AiStoppedVariant.TRIAL
              : AiStoppedVariant.REQUESTS,
            actionLink: this.links.billing(brandId),
          };
    await this.enqueueOnce(
      message,
      recipients.map(
        ({ email, firstName }) =>
          new AiStoppedNotification({
            recipientEmail: email,
            recipientFirstName: firstName,
            brandId,
            brandName,
            ...stopped,
          }),
      ),
    );
  }

  @OnDomainEvent(AiPaused)
  async onPaused(
    message: DomainEventMessage<DomainEventData<typeof AiPaused>>,
  ): Promise<void> {
    const { feature, step, limit } = message.data;
    await this.enqueueOnce(
      message,
      this.sender.admins().map(
        ({ email }) =>
          new AiPausedNotification({
            recipientEmail: email,
            feature,
            variant: step,
            limit,
            actionLink: this.links.adminSettings(),
          }),
      ),
    );
  }

  private async enqueueOnce(
    message: DomainEventMessage<unknown>,
    emails: (AiStoppedNotification | AiPausedNotification)[],
  ): Promise<void> {
    await this.db.$transaction(async (tx) => {
      if (!(await this.inbox.claim(tx, message, AI_NOTICE_MAIL_QUEUE))) return;
      for (const email of emails) await this.notifications.enqueue(email, tx);
    });
  }
}
