import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { BookingReminderDue } from '../events/client-notifications.events.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { SmsReminderDue } from '../interfaces/sms-reminder-due.interface.js';
import {
  SMS_REMINDED_STATUSES,
  dueReminders,
  nextReminder,
} from '../rules/sms-reminder.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

type Db = Prisma.TransactionClient;

const RESYNC_BATCH = 200;

/**
 * Owns `BookingReminder`: the next SMS reminder of a booking, one row per booking. `sync` reads
 * the booking and the location's reminders as they are now and writes the difference; a new send
 * time publishes a delayed `BookingReminderDue`, an event whose time is no longer the row's sends
 * nothing. Reminders already sent are the `reminderKey`s of the SMS log.
 */
@Injectable()
export class BookingReminderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: DomainEventPublisher,
    private readonly bookings: SmsBookingReader,
    private readonly settings: ClientNotificationSettingsService,
    private readonly locations: SmsLocationService,
    private readonly messages: SmsMessageService,
  ) {}

  find(bookingId: string, db: Db = this.db) {
    return db.bookingReminder.findUnique({ where: { bookingId } });
  }

  /**
   * Under the booking's lock, in `tx`: the row follows the booking now. `skip` holds keys given up
   * in this run (their SMS is not in the log).
   */
  async sync(
    tx: Db,
    bookingId: string,
    now = new Date(),
    skip: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    const [current, booking] = await Promise.all([
      this.find(bookingId, tx),
      this.bookings.findForReminder(bookingId),
    ]);
    const next = booking ? await this.next(booking, now, skip) : null;
    if (!next) {
      if (current) await tx.bookingReminder.deleteMany({ where: { bookingId } });
      return;
    }
    if (current?.sendAt.getTime() === next.sendAt.getTime()) return;
    await this.schedule(tx, booking!.locationId, bookingId, next.sendAt);
  }

  /** Tries the reminders of the booking again at `sendAt`: the row moves there and a delayed event follows. */
  async retryAt(
    tx: Db,
    booking: { id: string; locationId: string },
    sendAt: Date,
  ): Promise<void> {
    await this.schedule(tx, booking.locationId, booking.id, sendAt);
  }

  private async schedule(
    tx: Db,
    locationId: string,
    bookingId: string,
    sendAt: Date,
  ): Promise<void> {
    await tx.bookingReminder.upsert({
      where: { bookingId },
      create: { bookingId, sendAt },
      update: { sendAt },
    });
    await this.events.publish(tx, BookingReminderDue, {
      locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: AuditEntity.BOOKING, id: bookingId },
      data: { bookingId, sendAt: sendAt.toISOString() },
      deliverAt: sendAt,
    });
  }

  /** The reminders of the booking whose moment has come and that were not sent yet. */
  async dueNow(booking: SmsBooking, now: Date): Promise<SmsReminderDue[]> {
    if (!this.reminded(booking)) return [];
    const [rules, { timezone }, used] = await Promise.all([
      this.settings.enabledRules(booking.locationId),
      this.locations.profile(booking.locationId),
      this.usedKeys(booking.id),
    ]);
    return dueReminders(booking, rules, timezone, now).filter(
      (reminder) => !used.has(reminder.reminderKey),
    );
  }

  /** Brings the rows of a location in step with its reminders after they were changed. */
  async resyncLocation(locationId: string, now = new Date()): Promise<void> {
    let after: string | undefined;
    for (;;) {
      const ids = await this.bookings.reminderCandidateIds(
        locationId,
        now,
        after,
        RESYNC_BATCH,
      );
      for (const id of ids) await this.syncLocked(id, now);
      if (ids.length < RESYNC_BATCH) return;
      after = ids[ids.length - 1];
    }
  }

  /** Future bookings of locations with reminders that have no row yet (on start). */
  async backfill(
    now = new Date(),
    shouldStop: () => boolean = () => false,
  ): Promise<number> {
    let after: string | undefined;
    let count = 0;
    for (;;) {
      const ids = await this.bookings.unremindedIds(now, after, RESYNC_BATCH);
      for (const id of ids) {
        if (shouldStop()) return count;
        await this.syncLocked(id, now);
        count += 1;
      }
      if (ids.length < RESYNC_BATCH) return count;
      after = ids[ids.length - 1];
    }
  }

  private syncLocked(bookingId: string, now: Date): Promise<void> {
    return this.db.$transaction(async (tx) => {
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      await this.sync(tx, bookingId, now);
    });
  }

  private async next(
    booking: SmsBooking,
    now: Date,
    skip: ReadonlySet<string>,
  ): Promise<SmsReminderDue | null> {
    if (!this.reminded(booking)) return null;
    const [rules, { timezone }, used] = await Promise.all([
      this.settings.enabledRules(booking.locationId),
      this.locations.profile(booking.locationId),
      this.usedKeys(booking.id),
    ]);
    if (!rules.length) return null;
    return nextReminder(
      booking,
      rules,
      timezone,
      new Set([...used, ...skip]),
      now,
    );
  }

  /** Requests and confirmed visits with a phone get reminders. */
  private reminded(booking: SmsBooking): boolean {
    return (
      SMS_REMINDED_STATUSES.includes(booking.status) &&
      Boolean(booking.clientPhone?.trim())
    );
  }

  private async usedKeys(bookingId: string): Promise<Set<string>> {
    const prefix = `${bookingId}|`;
    const used = await this.messages.reminderKeys([bookingId]);
    return new Set(
      [...used].filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length)),
    );
  }
}
