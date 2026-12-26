import { Injectable } from '@nestjs/common';
import { Prisma, SmsReminderKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { BookingReminderMoment } from '../interfaces/booking-reminder-moment.interface.js';
import { BookingReminderDue } from '../events/client-notifications.events.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { SmsReminderDue } from '../interfaces/sms-reminder-due.interface.js';
import {
  SMS_REMINDED_STATUSES,
  dueReminders,
  fromPlanned,
  nextReminder,
  reminderSchedule,
  withChannels,
} from '../rules/sms-reminder.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

type Db = Prisma.TransactionClient;

const RESYNC_BATCH = 200;

/**
 * Owns `BookingReminder`: the next reminder of a booking, one row per booking. `sync` reads
 * the booking and the location's reminders as they are now and writes the difference; a new send
 * time publishes a delayed `BookingReminderDue`, an event whose time is no longer the row's sends
 * nothing. Only a planned reminder is ever sent late: `reminderKey` of the row says which one it waits for.
 * Reminders already sent are the `reminderKey`s of the SMS log and of the messages of the bot.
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
    private readonly bot: ClientBotMessages,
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
      this.bookings.findForReminder(bookingId, tx),
    ]);
    // Its turn has come: its event is on the way, or it waits for the SMS connection.
    if (
      current &&
      booking &&
      (await this.dueNow(booking, current.reminderKey, now, tx)).some(
        ({ reminderKey }) => !skip.has(reminderKey),
      )
    )
      return;
    const next = booking ? await this.next(booking, now, skip, tx) : null;
    if (!next) {
      if (current)
        await tx.bookingReminder.deleteMany({ where: { bookingId } });
      return;
    }
    if (
      current?.reminderKey === next.reminderKey &&
      current.sendAt.getTime() === next.sendAt.getTime()
    )
      return;
    await this.schedule(tx, booking!.locationId, bookingId, next);
  }

  /** Tries the planned reminder again at `planned.sendAt`: the row moves there and a delayed event follows. */
  async retryAt(
    tx: Db,
    booking: { id: string; locationId: string },
    planned: SmsReminderDue,
  ): Promise<void> {
    await this.schedule(tx, booking.locationId, booking.id, planned);
  }

  private async schedule(
    tx: Db,
    locationId: string,
    bookingId: string,
    { sendAt, reminderKey }: SmsReminderDue,
  ): Promise<void> {
    await tx.bookingReminder.upsert({
      where: { bookingId },
      create: { bookingId, sendAt, reminderKey },
      update: { sendAt, reminderKey },
    });
    await this.events.publish(tx, BookingReminderDue, {
      locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: AuditEntity.BOOKING, id: bookingId },
      data: { bookingId, sendAt: sendAt.toISOString() },
      deliverAt: sendAt,
    });
  }

  /** The reminders whose moment has come, from the planned one on, that were not sent yet, with their channels. */
  async dueNow(
    booking: SmsBooking,
    plannedKey: string,
    now: Date,
    db: Db,
  ): Promise<BookingReminderMoment[]> {
    if (!this.reminded(booking)) return [];
    const [rules, { timezone }, used] = await Promise.all([
      this.settings.enabledRules(booking.locationId, db),
      this.locations.profile(booking.locationId, db),
      this.usedKeys(booking.id, db),
    ]);
    return fromPlanned(dueReminders(booking, rules, timezone, now), plannedKey)
      .filter((reminder) => !used.has(reminder.reminderKey))
      .map((reminder) => withChannels(reminder, booking, rules, timezone));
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

  private syncLocked(bookingId: string, now: Date): Promise<void> {
    return this.db.$transaction(async (tx) => {
      await withSubjectLock(tx, { type: AuditEntity.BOOKING, id: bookingId });
      await this.sync(tx, bookingId, now);
    });
  }

  /**
   * The next reminder the booking gets by the channels that reach its client, sent ones skipped; null when none.
   * `sms`, `telegram` of the answer: the switches of that reminder.
   */
  async upcoming(
    booking: SmsBooking,
    now: Date,
    reach: { sms: boolean; telegram: boolean },
  ): Promise<BookingReminderMoment | null> {
    if (!this.reminded(booking)) return null;
    const [rules, { timezone }, used] = await Promise.all([
      this.settings.enabledRules(booking.locationId),
      this.locations.profile(booking.locationId),
      this.usedKeys(booking.id, this.db),
    ]);
    const reaching = rules.filter(
      (rule) =>
        (reach.sms && rule.enabled) || (reach.telegram && rule.telegram),
    );
    const next = nextReminder(booking, reaching, timezone, used, now);
    return next && withChannels(next, booking, reaching, timezone);
  }

  /** The reminder with this key is on for SMS. */
  async goesBySms(
    booking: SmsBooking,
    reminderKey: string,
    db: Db,
  ): Promise<boolean> {
    const [rules, { timezone }] = await Promise.all([
      this.settings.enabledRules(booking.locationId, db),
      this.locations.profile(booking.locationId, db),
    ]);
    return reminderSchedule(
      booking,
      rules.filter(({ enabled }) => enabled),
      timezone,
    ).some((reminder) => reminder.reminderKey === reminderKey);
  }

  /** The bot will remind of the visit the day before it. */
  async remindsDayBefore(booking: SmsBooking, now: Date): Promise<boolean> {
    if (!this.reminded(booking)) return false;
    const [rules, { timezone }, used] = await Promise.all([
      this.settings.enabledRules(booking.locationId),
      this.locations.profile(booking.locationId),
      this.usedKeys(booking.id, this.db),
    ]);
    const dayBefore = rules.filter(
      ({ telegram, kind, days }) =>
        telegram && kind === SmsReminderKind.DAYS_AT_TIME && days === 1,
    );
    return nextReminder(booking, dayBefore, timezone, used, now) !== null;
  }

  private async next(
    booking: SmsBooking,
    now: Date,
    skip: ReadonlySet<string>,
    db: Db,
  ): Promise<SmsReminderDue | null> {
    if (!this.reminded(booking)) return null;
    const [rules, { timezone }, used] = await Promise.all([
      this.settings.enabledRules(booking.locationId, db),
      this.locations.profile(booking.locationId, db),
      this.usedKeys(booking.id, db),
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

  /** Requests and confirmed visits. Without a phone too: the client may read the bot. */
  private reminded(booking: SmsBooking): boolean {
    return SMS_REMINDED_STATUSES.includes(booking.status);
  }

  /** Reminders already made, by SMS or by the bot. */
  private async usedKeys(bookingId: string, db: Db): Promise<Set<string>> {
    const prefix = `${bookingId}|`;
    const [bySms, byBot] = await Promise.all([
      this.messages.reminderKeys([bookingId], db),
      this.bot.reminderKeys(bookingId, db),
    ]);
    return new Set([
      ...byBot,
      ...[...bySms]
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length)),
    ]);
  }
}
