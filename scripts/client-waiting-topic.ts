/**
 * Switches the topic «Клиент ждёт ответа» on for people who have saved their notification settings before it appeared:
 *
 *   DATABASE_URL=<url> yarn client-waiting-topic:add
 *
 * Run once, right after the release with the bots of salons: the code before it cannot read the new value. A second run
 * would switch the topic on again for whoever has switched it off everywhere.
 * DATABASE_URL is read from the environment only, never from .env.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log('Usage: DATABASE_URL=<url> yarn client-waiting-topic:add');
    process.exitCode = 1;
    return;
  }
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  try {
    const count = await db.$executeRaw`
      UPDATE "StaffNotificationSettings"
      SET "inApp" = "inApp" || 'CLIENT_WAITING'::"StaffNotificationTopic",
          "email" = "email" || 'CLIENT_WAITING'::"StaffNotificationTopic",
          "telegram" = "telegram" || 'CLIENT_WAITING'::"StaffNotificationTopic"
      WHERE NOT 'CLIENT_WAITING' = ANY("inApp" || "email" || "telegram")`;
    console.log(`settings updated: ${count}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
