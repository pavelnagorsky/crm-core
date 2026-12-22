import { Injectable } from '@nestjs/common';
import { MailingSendStatus, MailingSkipReason, Prisma } from '@prisma/client';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { ClientVisitReadService } from '../../bookings/aggregates/services/client-visit-read.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { shortLinkCode } from '../../client-notifications/rules/sms-link.rules.js';
import { ClientMailingReadService } from '../../clients/services/client-mailing-read.service.js';
import { MAILING_CLIENT_LOCK, MAILING_LINK_TTL_DAYS } from '../constants/mailing.constants.js';
import { MailingDispatchOutcome } from '../enums/mailing-dispatch-outcome.enum.js';
import { MailingDispatchInput } from '../interfaces/mailing-dispatch-input.interface.js';
import { frequencySince, mailingSkipReason } from '../rules/mailing-skip.rules.js';

type Tx = Prisma.TransactionClient;

const DAY_MS = 86_400_000;
/** A random code repeats about once in 62^7 tries; a few retries are plenty. */
const LINK_ATTEMPTS = 5;

/**
 * One mailing message, inside the caller's transaction (docs/mailings-plan.md, section 4): the
 * client is locked (advisory `mailing-client`), an occasion handled before is left alone, then
 * the message is queued with its link or a skip is recorded with the reason. The checks run under
 * the lock, so two passes or a pass and a mailing never write to one client twice in its
 * frequency.
 */
@Injectable()
export class MailingDispatchService {
  constructor(
    private readonly clients: ClientMailingReadService,
    private readonly visits: ClientVisitReadService,
    private readonly notifications: ClientNotificationsFacade,
  ) {}

  async dispatch(tx: Tx, input: MailingDispatchInput): Promise<MailingDispatchOutcome> {
    await AdvisoryLock.xact(tx, MAILING_CLIENT_LOCK, input.clientId);
    if (await this.handledBefore(tx, input)) return MailingDispatchOutcome.NONE;
    const target = (await this.clients.targets([input.clientId], tx)).get(input.clientId);
    if (!target) return MailingDispatchOutcome.NONE;

    const location = input.location;
    const sendAt = location
      ? await this.notifications.eventSendAt(location.id, input.now)
      : input.now;
    const futureBooking =
      input.scenario !== null &&
      (await this.visits.hasFutureBooking(input.clientId, input.brandLocationIds, input.now, tx));
    const recent = await tx.mailingSend.findFirst({
      where: {
        brandId: input.brandId,
        clientId: input.clientId,
        status: MailingSendStatus.QUEUED,
        smsMessageId: { not: null },
        sendAt: { gt: frequencySince(sendAt, input.frequencyDays) },
      },
      select: { id: true },
    });
    const reason = mailingSkipReason({
      optedOut: target.optedOut,
      banned: target.banned,
      futureBooking,
      recentlyMessaged: recent !== null,
      smsReady: location?.smsReady ?? false,
      bookingPage: location?.page != null,
    });
    if (reason || !location?.page) {
      await this.skip(tx, input, reason ?? MailingSkipReason.NO_BOOKING_PAGE, sendAt);
      return MailingDispatchOutcome.SKIPPED;
    }

    const code = await this.freeLinkCode(tx);
    const sms = await this.notifications.queueMailingSms(tx, {
      kind: input.kind,
      locationId: location.id,
      clientId: input.clientId,
      phone: target.phone,
      clientName: `${target.firstName} ${target.lastName}`.trim(),
      template: input.template,
      values: { clientName: target.firstName, service: input.service, staff: input.staff },
      linkCode: code,
      sendAt,
    });
    if (!sms) {
      await this.skip(tx, input, MailingSkipReason.NO_SMS_SERVICE, sendAt);
      return MailingDispatchOutcome.SKIPPED;
    }
    await tx.mailingLink.create({
      data: {
        code,
        locationId: location.id,
        bookingPageId: location.page.pageId,
        serviceId: input.serviceId,
        staffId: input.staffId,
        priceRuleId: input.priceRuleId,
        utmCampaign: input.utmCampaign,
        expiresAt: new Date(input.now.getTime() + MAILING_LINK_TTL_DAYS * DAY_MS),
      },
    });
    await tx.mailingSend.create({
      data: {
        ...this.sendKey(input),
        locationId: location.id,
        smsMessageId: sms.id,
        linkCode: code,
        serviceId: input.serviceId,
        status: MailingSendStatus.QUEUED,
        sendAt: sms.sendAt,
      },
    });
    return MailingDispatchOutcome.QUEUED;
  }

  private async handledBefore(tx: Tx, input: MailingDispatchInput): Promise<boolean> {
    const row = await tx.mailingSend.findFirst({
      where:
        input.campaignId !== null
          ? { clientId: input.clientId, campaignId: input.campaignId }
          : { clientId: input.clientId, scenario: input.scenario, occasionKey: input.occasionKey },
      select: { id: true },
    });
    return row !== null;
  }

  private skip(
    tx: Tx,
    input: MailingDispatchInput,
    reason: MailingSkipReason,
    sendAt: Date,
  ): Promise<unknown> {
    return tx.mailingSend.create({
      data: {
        ...this.sendKey(input),
        locationId: input.location?.id ?? null,
        serviceId: input.serviceId,
        status: MailingSendStatus.SKIPPED,
        skipReason: reason,
        sendAt,
      },
    });
  }

  private sendKey(input: MailingDispatchInput) {
    return {
      brandId: input.brandId,
      clientId: input.clientId,
      scenario: input.scenario,
      campaignId: input.campaignId,
      occasionKey: input.occasionKey,
    };
  }

  /** A link code no link has yet; the row is written after the SMS, in the same transaction. */
  private async freeLinkCode(tx: Tx): Promise<string> {
    for (let attempt = 1; attempt <= LINK_ATTEMPTS; attempt++) {
      const code = shortLinkCode();
      const taken = await tx.mailingLink.findUnique({ where: { code }, select: { code: true } });
      if (!taken) return code;
    }
    throw new Error('No free mailing link code');
  }
}
