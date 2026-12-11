import { expect } from 'vitest';

/** What `expectOrderIndependent` needs to run one scenario of a subscriber. */
export interface OrderIndependentScenario<TEvent, TState> {
  /** 3-5 events of one subject, as the relay would hand them over. */
  events: readonly TEvent[];
  /**
   * Puts the world into the state the events lead to (the booking as it is after all of them)
   * with nothing handled yet. Called before every run, so a run never sees the one before.
   */
  arrange: () => Promise<void>;
  /** Hands one event to the subscriber, as its queue would. */
  deliver: (event: TEvent) => Promise<void>;
  /** What the subscriber keeps or has sent: rows of its tables, messages put on the queue. */
  read: () => Promise<TState>;
}

/**
 * The test every subscriber to which order matters must have. Events are delivered at least once
 * and not in order, so the result may not depend on either:
 *
 * - every order of the events (up to 5 events: 120 orders);
 * - every order with each event delivered twice in a row;
 * - every order with the whole sequence delivered again after the first pass.
 *
 * Every run must end in the state the first order ended in. Fails with the order that differs.
 */
export async function expectOrderIndependent<TEvent, TState>(
  scenario: OrderIndependentScenario<TEvent, TState>,
): Promise<void> {
  if (scenario.events.length > 5)
    throw new Error('expectOrderIndependent takes up to 5 events');
  const runs: { name: string; order: TEvent[] }[] = [];
  for (const order of permutations(scenario.events)) {
    const label = order.map((event) => scenario.events.indexOf(event)).join(',');
    runs.push({ name: `order ${label}`, order });
    runs.push({
      name: `order ${label}, each event twice`,
      order: order.flatMap((event) => [event, event]),
    });
    runs.push({
      name: `order ${label}, then all again`,
      order: [...order, ...order],
    });
  }
  let expected: TState | undefined;
  let expectedName = '';
  for (const run of runs) {
    await scenario.arrange();
    for (const event of run.order) await scenario.deliver(event);
    const state = await scenario.read();
    if (expectedName === '') {
      expected = state;
      expectedName = run.name;
      continue;
    }
    expect(state, `${run.name} differs from ${expectedName}`).toEqual(expected);
  }
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
      (rest) => [item, ...rest],
    ),
  );
}
