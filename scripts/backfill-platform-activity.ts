/**
 * Computes the platform activity and features of the whole history and the stage of every business
 * (docs/admin-panel-tech-plan.md in crm-frontend, 4.3):
 *
 *   DATABASE_URL=<url> yarn platform-activity:backfill
 *
 * Run once after the platform_admin migration, and again after the thresholds change: it derives
 * `everWorked` and `stageSince` anew. Safe to repeat. Days a source has already dropped (SMS, mailings,
 * bot messages and cards) stay as they were. DATABASE_URL is read from the environment only, never from .env.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { AssistantRequestUsageService } from '../src/modules/assistant-chat/services/assistant-request-usage.service.js';
import { AiToolUsageService } from '../src/modules/assistant-tools/services/ai-tool-usage.service.js';
import { BookingActivityService } from '../src/modules/bookings/aggregates/services/booking-activity.service.js';
import { ClientBotUsageService } from '../src/modules/client-bot/services/client-bot-usage.service.js';
import { SmsUsageService } from '../src/modules/client-notifications/services/sms-usage.service.js';
import { InventoryUsageService } from '../src/modules/inventory/services/inventory-usage.service.js';
import { LocationSetupFacade } from '../src/modules/location-setup/location-setup.facade.js';
import { LoyaltyUsageService } from '../src/modules/loyalty/services/loyalty-usage.service.js';
import { MailingUsageService } from '../src/modules/mailings/services/mailing-usage.service.js';
import { OrderActivityService } from '../src/modules/orders/aggregates/services/order-activity.service.js';
import { PayrollUsageService } from '../src/modules/payroll/periods/services/payroll-usage.service.js';
import { PlatformBrandsQuery } from '../src/modules/platform-activity/queries/platform-brands.query.js';
import { ActivityDaysService } from '../src/modules/platform-activity/services/activity-days.service.js';
import { BusinessStatesService } from '../src/modules/platform-activity/services/business-states.service.js';
import { FeatureDaysService } from '../src/modules/platform-activity/services/feature-days.service.js';
import { FeatureSourcesService } from '../src/modules/platform-activity/services/feature-sources.service.js';
import { PlatformActivityRefreshService } from '../src/modules/platform-activity/services/platform-activity-refresh.service.js';
import { ambientClient } from '../src/shared/database/transactions/ambient-client.js';
import { TelegramCardUsageService } from '../src/modules/telegram/services/telegram-card-usage.service.js';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log('Usage: DATABASE_URL=<url> yarn platform-activity:backfill');
    process.exitCode = 1;
    return;
  }
  const client = ambientClient(
    new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  );
  const db = client as never;
  const bookings = new BookingActivityService(db);
  const orders = new OrderActivityService(db);
  const brands = new PlatformBrandsQuery(db);
  const sources = new FeatureSourcesService(
    bookings,
    orders,
    new SmsUsageService(db),
    new LoyaltyUsageService(db),
    new MailingUsageService(db),
    new InventoryUsageService(db),
    new PayrollUsageService(db),
    new ClientBotUsageService(db),
    new TelegramCardUsageService(db),
    new AiToolUsageService(db),
    new AssistantRequestUsageService(db),
  );
  // Only the launch dates are read: the other collaborators of the facade are never called.
  const setup = new LocationSetupFacade(
    db,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const refresh = new PlatformActivityRefreshService(
    new ActivityDaysService(db, bookings, orders),
    new FeatureDaysService(db, sources),
    new BusinessStatesService(db, brands, setup),
    brands,
    bookings,
    orders,
  );
  try {
    await refresh.backfill(new Date(), undefined, (month) =>
      console.log(`${month} done`),
    );
    console.log('Done');
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
