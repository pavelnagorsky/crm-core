import { PgBoss, Queue } from 'pg-boss';

/** createQueue leaves an existing queue as it was; updateQueue applies changed options. */
export async function ensureQueue(
  boss: PgBoss,
  name: string,
  options: Omit<Queue, 'name'>,
): Promise<void> {
  await boss.createQueue(name, options);
  await boss.updateQueue(name, options);
}
