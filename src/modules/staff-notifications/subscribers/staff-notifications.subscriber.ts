import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import {
  STAFF_CHANGE_DELAY_MS,
  STAFF_NOTIFICATION_EVENTS_QUEUE,
} from '../constants/staff-notification-queue.constants.js';
import { StaffCoalescedNotificationDefinition } from '../interfaces/staff-coalesced-notification-definition.interface.js';
import { StaffInstantNotificationDefinition } from '../interfaces/staff-instant-notification-definition.interface.js';
import { StaffNoticeBaseline } from '../interfaces/staff-notice-baseline.interface.js';
import { StaffNotificationDefinitionBase } from '../interfaces/staff-notification-definition-base.interface.js';
import {
  bookingLink,
  staffUserIds,
} from '../rules/staff-notification-data.rules.js';
import { staffNotificationRecipients } from '../rules/staff-notification-recipients.rules.js';
import {
  assertStaffNotificationDefinitions,
  definitionsForEvent,
  staffNotificationEventTypes,
} from '../rules/staff-notification-registry.rules.js';
import { StaffNoticeReader } from '../services/staff-notice-reader.service.js';
import { StaffNotificationQueueService } from '../services/staff-notification-queue.service.js';
import { StaffNotificationSettingsService } from '../services/staff-notification-settings.service.js';
import { StaffNotificationService } from '../services/staff-notification.service.js';

/**
 * Turns domain events into staff notifications by the definitions (`definitions/`): event →
 * definitions with that `on` → recipients by audience, access and settings → rows and delivery
 * jobs. Delivered at least once: each definition claims the event in the transaction of its rows, so a
 * repeat creates nothing, even when a row is gone because the person's bell is off. A failure throws, and
 * pg-boss retries the event.
 */
@Injectable()
@DomainEventSubscriber(STAFF_NOTIFICATION_EVENTS_QUEUE, { skipsHistory: true })
export class StaffNotificationsSubscriber implements OnModuleInit {
  private readonly logger = new Logger(StaffNotificationsSubscriber.name);

  constructor(
    private readonly inbox: DomainEventInbox,
    private readonly rows: StaffNotificationService,
    private readonly settings: StaffNotificationSettingsService,
    private readonly reader: StaffNoticeReader,
    private readonly access: AccessService,
    private readonly queue: StaffNotificationQueueService,
    private readonly cards: TelegramCardsService,
  ) {}

  onModuleInit(): void {
    assertStaffNotificationDefinitions();
  }

  @OnDomainEvent(...staffNotificationEventTypes())
  async handle(event: DomainEventMessage): Promise<void> {
    for (const definition of definitionsForEvent(event)) {
      if (definition.coalesce) await this.fold(definition, event);
      else await this.notify(definition, event);
    }
  }

  /**
   * At once: a row per recipient with what they read, delivered by the queue now. A row of a
   * location, or of the whole brand for a brand-scope definition without a location. The author is
   * left out unless the definition says `notifyActor`.
   */
  private async notify(
    definition: StaffInstantNotificationDefinition,
    event: DomainEventMessage,
  ): Promise<void> {
    const draft = await definition.compose(event, this.reader);
    if (!draft) return;
    if (!draft.locationId && definition.scope !== 'brand') return;
    // The publisher sets the brand of every event with a location (F11).
    const brandId = event.brandId;
    if (!brandId) return;
    const extra = [...draft.ownUserIds, ...draft.namedUserIds];
    const readers = draft.locationId
      ? await this.access.staffNotificationReaders(draft.locationId, extra)
      : await this.access.staffNotificationBrandReaders(brandId, extra);
    const userIds = [...readers.keys()];
    const [settings, telegram] = await Promise.all([
      this.settings.findForTopic(
        userIds,
        draft.locationId,
        brandId,
        definition.spec.topic,
      ),
      this.cards.liveLinks(userIds),
    ]);
    const addressed = staffNotificationRecipients({
      reach: definition.reach,
      topic: definition.spec.topic,
      ownUserIds: draft.ownUserIds,
      namedUserIds: draft.namedUserIds,
      actorUserId: definition.notifyActor ? null : (event.actor.id ?? null),
      readers,
      settings,
      telegram,
    }).flatMap((viewer) => {
      const content = draft.content(viewer);
      return content ? [{ userId: viewer.userId, ...content }] : [];
    });
    if (!addressed.length) return;
    const now = new Date();
    const created = await this.rows.transaction(async (tx) => {
      if (!(await this.claim(tx, definition, event))) return 0;
      const rows = await this.rows.createRows(
        draft,
        {
          sourceEventId: event.id,
          brandId,
          kind: definition.spec.kind,
          byClient: definition.byClient,
        },
        addressed,
        now,
        tx,
      );
      await this.queue.send(
        rows.map((row) => ({ notificationId: row.id, startAfter: now })),
        tx,
      );
      return rows.length;
    });
    this.logger.log(
      `staff notification: kind=${definition.spec.kind} eventId=${event.id} locationId=${draft.locationId} bookingId=${draft.bookingId ?? '-'} recipients=${created}/${addressed.length}`,
    );
  }

  /**
   * A colleague's change: each master before and after gets one row that later changes fold into,
   * delivered 2 minutes after the last of them; the author is left out.
   */
  private async fold(
    definition: StaffCoalescedNotificationDefinition,
    event: DomainEventMessage,
  ): Promise<void> {
    const change = await definition.change(event, this.reader);
    if (!change) return;
    const { booking, before } = change;
    const beforeUserIds = before
      ? await this.reader.staffUserIds(booking.locationId, before.staffIds)
      : [];
    const actorUserId = event.actor.id ?? null;
    const affected = [
      ...new Set([...beforeUserIds, ...staffUserIds(booking.items)]),
    ].filter((userId) => userId !== actorUserId);
    if (!affected.length) return;
    const readers = await this.access.staffNotificationReaders(
      booking.locationId,
      affected,
    );
    const userIds = affected.filter(
      (userId) => (readers.get(userId)?.bookings ?? null) !== null,
    );
    if (!userIds.length) return;
    const brandId = event.brandId;
    if (!brandId) return;
    const baseline: StaffNoticeBaseline | null = before && {
      status: before.status,
      startAt: before.startAt.toISOString(),
      endAt: before.endAt.toISOString(),
      staffUserIds: beforeUserIds,
      serviceIds: before.serviceIds,
    };
    const baselineVersion = event.subject?.version ?? null;
    const deliverAt = new Date(Date.now() + STAFF_CHANGE_DELAY_MS);
    const touched = await this.rows.transaction(async (tx) => {
      await this.rows.lockBooking(booking.id, tx);
      if (!(await this.claim(tx, definition, event))) return 0;
      const waiting = await this.rows.findWaitingChanges(
        booking.id,
        userIds,
        tx,
      );
      await this.rows.postpone(
        waiting.map((row) => row.id),
        deliverAt,
        tx,
      );
      if (baseline && baselineVersion !== null)
        await this.rows.rebase(
          waiting.map((row) => row.id),
          baseline,
          baselineVersion,
          tx,
        );
      const waitingUsers = new Set(waiting.map((row) => row.userId));
      const created = await Promise.all(
        userIds
          .filter((userId) => !waitingUsers.has(userId))
          .map((userId) =>
            this.rows.createChange(
              {
                userId,
                brandId,
                locationId: booking.locationId,
                bookingId: booking.id,
                sourceEventId: event.id,
                baseline,
                baselineVersion,
                link: bookingLink(booking.locationId, booking.id),
              },
              deliverAt,
              tx,
            ),
          ),
      );
      await this.queue.send(
        [...waiting, ...created].map((row) => ({
          notificationId: row.id,
          startAfter: deliverAt,
        })),
        tx,
      );
      return waiting.length + created.length;
    });
    if (touched)
      this.logger.log(
        `staff change folded: eventId=${event.id} bookingId=${booking.id} rows=${touched}`,
      );
  }

  /** Definitions of one event commit apart, so each claims it for itself. */
  private claim(
    tx: Prisma.TransactionClient,
    { name }: StaffNotificationDefinitionBase,
    event: DomainEventMessage,
  ): Promise<boolean> {
    return this.inbox.claim(
      tx,
      event,
      `${STAFF_NOTIFICATION_EVENTS_QUEUE}:${name}`,
    );
  }
}
