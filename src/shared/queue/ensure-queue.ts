import { PgBoss, Queue } from 'pg-boss';

/**
 * createQueue leaves an existing queue as it was; updateQueue applies changed options. The policy is set once, on
 * creation: pg-boss refuses to change it.
 */
export async function ensureQueue(
  boss: PgBoss,
  name: string,
  options: Omit<Queue, 'name'>,
): Promise<void> {
  await boss.createQueue(name, options);
  const { policy: _policy, ...changeable } = options;
  await boss.updateQueue(name, changeable);
}
