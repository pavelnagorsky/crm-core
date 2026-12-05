import { mapLimit } from './map-limit.js';

type TaskResults<T extends readonly (() => Promise<unknown>)[]> = {
  -readonly [K in keyof T]: Awaited<ReturnType<T[K]>>;
};

/** Like `Promise.all` for a tuple of lazy tasks, with at most `limit` running at once. */
export async function allLimited<
  T extends readonly (() => Promise<unknown>)[],
>(tasks: readonly [...T], limit: number): Promise<TaskResults<T>> {
  const results = await mapLimit(tasks, limit, (task) => task());
  return results as TaskResults<T>;
}
