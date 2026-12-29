/**
 * Fills the client activity read model (ClientActivity, ClientSpend) for every client of every
 * active brand:
 *
 *   DATABASE_URL=<url> yarn client-activity:backfill [brandId]
 *
 * Run once after the client_activity migration; afterwards the clients.activity subscriber and
 * the nightly reconcile keep it. Safe to repeat: each client is recomputed from its visits and
 * sales, under its subject lock, in batches of CLIENT_ACTIVITY_SYNC_BATCH.
 * DATABASE_URL is read from the environment only, never from .env.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { ACTIVE_BRAND_WHERE } from '../src/shared/database/fragments/active-business.where.js';
import { ClientBookingStatsService } from '../src/modules/bookings/aggregates/services/client-booking-stats.service.js';
import { ClientActivityService } from '../src/modules/clients/services/client-activity.service.js';
import { LocationService } from '../src/modules/location/services/location.service.js';
import { ambientClient } from '../src/shared/database/transactions/ambient-client.js';
import { ClientOrderStatsService } from '../src/modules/orders/aggregates/services/client-order-stats.service.js';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const onlyBrandId = process.argv[2];
  if (!url) {
    console.log('Usage: DATABASE_URL=<url> yarn client-activity:backfill [brandId]');
    process.exitCode = 1;
    return;
  }
  const db = ambientClient(
    new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  );
  // The sync reads only locales and currencies of locations: the other collaborators are never called.
  const locations = new LocationService(
    db as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const bookings = new ClientBookingStatsService(db as never, locations);
  const activity = new ClientActivityService(
    db as never,
    bookings,
    new ClientOrderStatsService(db as never, bookings, locations),
  );
  try {
    const brands = await db.brand.findMany({
      where: onlyBrandId
        ? { id: onlyBrandId, ...ACTIVE_BRAND_WHERE }
        : ACTIVE_BRAND_WHERE,
      select: { id: true, name: true },
      orderBy: { id: 'asc' },
    });
    const now = new Date();
    let total = 0;
    for (const brand of brands) {
      const synced = await activity.syncBrand(brand.id, now);
      total += synced;
      console.log(`${brand.name} (${brand.id}): ${synced} clients`);
    }
    console.log(`Done: ${brands.length} brands, ${total} clients`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
