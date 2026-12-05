import { EventEmitter } from 'node:events';
import { DomainEventListener } from './domain-event-listener.js';

/** A pg Client stand-in: connects as told, emits what the server would. */
class FakeClient extends EventEmitter {
  connect = vi.fn(() => Promise.resolve());
  query = vi.fn((sql: string) => {
    void sql;
    return Promise.resolve();
  });
  end = vi.fn(() => Promise.resolve());
}

function setup(failures = 0) {
  const clients: FakeClient[] = [];
  let left = failures;
  const onWake = vi.fn();
  const logger = { log: vi.fn(), warn: vi.fn() };
  const listener = new DomainEventListener({
    createClient: () => {
      const client = new FakeClient();
      if (left > 0) {
        left--;
        client.connect.mockRejectedValue(new Error('refused'));
      }
      clients.push(client);
      return client as never;
    },
    onWake,
    debounceMs: 20,
    retryMs: 1_000,
    retryMaxMs: 4_000,
    logger,
  });
  return { listener, clients, onWake, logger };
}

describe('DomainEventListener', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('listens on the channel and wakes once after connecting', async () => {
    const { listener, clients, onWake } = setup();
    listener.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(clients[0].query).toHaveBeenCalledWith('LISTEN domain_event');
    expect(listener.listening).toBe(true);
    await vi.advanceTimersByTimeAsync(20);
    expect(onWake).toHaveBeenCalledTimes(1);
    await listener.stop();
  });

  it('folds NOTIFYs within the debounce window into one wake-up', async () => {
    const { listener, clients, onWake } = setup();
    listener.start();
    await vi.advanceTimersByTimeAsync(20);
    onWake.mockClear();

    for (let i = 0; i < 5; i++) {
      clients[0].emit('notification', { channel: 'domain_event' });
      await vi.advanceTimersByTimeAsync(3);
    }
    expect(onWake).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(onWake).toHaveBeenCalledTimes(1);

    clients[0].emit('notification', { channel: 'domain_event' });
    await vi.advanceTimersByTimeAsync(20);
    expect(onWake).toHaveBeenCalledTimes(2);
    await listener.stop();
  });

  it('reconnects with a doubling delay up to the limit, then resets it', async () => {
    const { listener, clients, logger } = setup(4);
    listener.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(clients).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(clients).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(clients).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(clients).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(clients).toHaveLength(4);
    // Capped at 4 s.
    await vi.advanceTimersByTimeAsync(4_000);
    expect(clients).toHaveLength(5);
    expect(listener.listening).toBe(true);
    expect(logger.warn).toHaveBeenCalledTimes(4);

    // A drop after a good connection starts from the first delay again.
    clients[4].emit('error', new Error('reset'));
    expect(listener.listening).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(clients).toHaveLength(6);
    expect(listener.listening).toBe(true);
    await listener.stop();
  });

  it('wakes after a reconnection: events committed meanwhile wait', async () => {
    const { listener, clients, onWake } = setup();
    listener.start();
    await vi.advanceTimersByTimeAsync(20);
    onWake.mockClear();
    clients[0].emit('end');
    await vi.advanceTimersByTimeAsync(1_000 + 20);
    expect(clients).toHaveLength(2);
    expect(onWake).toHaveBeenCalledTimes(1);
    await listener.stop();
  });

  it('an error and the end of the same connection reconnect once', async () => {
    const { listener, clients } = setup();
    listener.start();
    await vi.advanceTimersByTimeAsync(0);
    clients[0].emit('error', new Error('reset'));
    clients[0].emit('end');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(clients).toHaveLength(2);
    await listener.stop();
  });

  it('stop closes the connection and nothing comes back', async () => {
    const { listener, clients, onWake } = setup();
    listener.start();
    await vi.advanceTimersByTimeAsync(0);
    clients[0].emit('notification', {});
    await listener.stop();
    expect(clients[0].end).toHaveBeenCalled();
    clients[0].emit('end');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clients).toHaveLength(1);
    expect(onWake).not.toHaveBeenCalled();
  });
});
