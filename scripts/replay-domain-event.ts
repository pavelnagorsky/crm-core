/**
 * Hands one kept domain event to its subscribers again (docs/refactoring-plan.md, D7):
 *
 *   DATABASE_URL=<url> yarn events:replay <eventId>           every subscriber of the type
 *   DATABASE_URL=<url> yarn events:replay <eventId> <queue>   one subscriber queue
 *
 * The usual case: a job in `<queue>.dead-letter` (metric `klendo_domain_events_dead_letter`), its
 * cause fixed, is sent once more to `<queue>`. DATABASE_URL is read from the environment only, never
 * from .env, so the target database is always named explicitly.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { PgBoss } from 'pg-boss';
import { replayDomainEvent } from '../src/modules/domain-events/replay-domain-event.js';

async function main(): Promise<void> {
  const [eventId, queue] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!eventId || !url) {
    console.log(
      'Usage: DATABASE_URL=<url> yarn events:replay <eventId> [queue]',
    );
    process.exitCode = 1;
    return;
  }
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const boss = new PgBoss({
    connectionString: url,
    application_name: 'klendo-core-replay',
    max: 1,
    schedule: false,
    supervise: false,
    migrate: false,
  });
  boss.on('error', (error) => console.log(error));
  try {
    await boss.start();
    const result = await replayDomainEvent(db, boss, eventId, queue);
    console.log(
      `replayed ${result.type}:${result.eventId} to ${result.queue ?? 'every subscriber'}`,
    );
  } finally {
    await boss.stop({ graceful: false });
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
