/**
 * Plans the reminders of every future booking anew (BookingReminder) for every active location:
 *
 *   DATABASE_URL=<url> yarn booking-reminders:resync [brandId]
 *
 * Run once after the release with the bots of salons, when the new crm-core works: the migration switches
 * reminders on for Telegram, and the bookings made before it get their rows here. Afterwards the
 * client-notifications subscribers keep them. Sends nothing by itself and plans nothing in the past. Safe to repeat
 * and to stop halfway: a booking in step with its location is left as it is. One booking is one short transaction
 * under its subject lock, bookings are read in batches.
 * DATABASE_URL is read from the environment only, never from .env.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { ClientBotMessages } from '../src/modules/client-bot/services/client-bot-messages.service.js';
import { BookingReminderService } from '../src/modules/client-notifications/services/booking-reminder.service.js';
import { ClientNotificationSettingsService } from '../src/modules/client-notifications/services/client-notification-settings.service.js';
import { SmsBookingReader } from '../src/modules/client-notifications/services/sms-booking-reader.service.js';
import { SmsMessageService } from '../src/modules/client-notifications/services/sms-message.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { ambientClient } from '../src/shared/database/transactions/ambient-client.js';
import { ACTIVE_LOCATION_WHERE } from '../src/shared/database/fragments/active-business.where.js';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const onlyBrandId = process.argv[2];
  if (!url) {
    console.log(
      'Usage: DATABASE_URL=<url> yarn booking-reminders:resync [brandId]',
    );
    process.exitCode = 1;
    return;
  }
  const db = ambientClient(
    new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  );
  try {
    const locations = await db.location.findMany({
      where: {
        ...ACTIVE_LOCATION_WHERE,
        ...(onlyBrandId && { brandId: onlyBrandId }),
      },
      select: { id: true, name: true, timezone: true },
      orderBy: { id: 'asc' },
    });
    const reminders = remindersOf(
      db,
      new Map(locations.map(({ id, timezone }) => [id, timezone])),
    );
    const planned = (locationId?: string) =>
      db.bookingReminder.count({ where: { booking: { locationId } } });
    for (const { id, name } of locations) {
      const before = await planned(id);
      await reminders.resyncLocation(id);
      console.log(`${name} (${id}): planned ${before} -> ${await planned(id)}`);
    }
    console.log(`Done: ${locations.length} locations`);
  } finally {
    await db.$disconnect();
  }
}

/** Without a Nest container: the collaborators left empty are never called by the resync. */
function remindersOf(
  db: PrismaClient,
  timezones: ReadonlyMap<string, string>,
): BookingReminderService {
  return new BookingReminderService(
    db as never,
    new DomainEventPublisher({} as never, db as never),
    new SmsBookingReader(db as never),
    new ClientNotificationSettingsService(db as never),
    {
      profile: async (id: string) => ({ timezone: timezones.get(id) }),
    } as never,
    new SmsMessageService(db as never),
    new ClientBotMessages(db as never, {} as never, {} as never, {} as never),
  );
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
