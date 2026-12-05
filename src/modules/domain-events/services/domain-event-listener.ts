import { Client } from 'pg';
import { DOMAIN_EVENT_NOTIFY_CHANNEL } from '../constants/domain-events.constants.js';
import { DomainEventListenerOptions } from '../interfaces/domain-event-listener-options.interface.js';

/**
 * A dedicated long-lived connection, outside the Prisma pool, with `LISTEN domain_event`. The
 * `domain_event_notify` trigger sends a NOTIFY when an inserting transaction commits; NOTIFYs that
 * come within `debounceMs` wake the relay once. A lost connection is reopened with a doubling
 * delay, and every (re)connection wakes the relay too: events committed meanwhile wait for it.
 */
export class DomainEventListener {
  private client: Client | null = null;
  private wakeTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retryMs: number;
  private stopped = true;
  private connected = false;

  constructor(private readonly options: DomainEventListenerOptions) {
    this.retryMs = options.retryMs;
  }

  /** True while LISTEN is in place. */
  get listening(): boolean {
    return this.connected;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.connected = false;
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.wakeTimer = null;
    this.retryTimer = null;
    const client = this.client;
    this.client = null;
    if (client) await client.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    this.retryTimer = null;
    if (this.stopped) return;
    const client = this.options.createClient();
    this.client = client;
    client.on('notification', () => this.wake());
    // Stays attached after the client is dropped: an 'error' without a listener crashes the process.
    client.on('error', (error) => this.lost(client, error));
    client.on('end', () => this.lost(client, new Error('connection ended')));
    try {
      await client.connect();
      await client.query(`LISTEN ${DOMAIN_EVENT_NOTIFY_CHANNEL}`);
    } catch (error) {
      this.lost(client, error);
      return;
    }
    // Stopped or lost while connecting.
    if (this.client !== client) return;
    this.connected = true;
    this.retryMs = this.options.retryMs;
    this.options.logger.log('Domain event relay listens for new events');
    this.wake();
  }

  private wake(): void {
    if (this.wakeTimer || this.stopped) return;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      this.options.onWake();
    }, this.options.debounceMs);
  }

  private lost(client: Client, error: unknown): void {
    if (this.client !== client) return;
    this.client = null;
    this.connected = false;
    void client.end().catch(() => undefined);
    if (this.stopped) return;
    const delay = this.retryMs;
    this.retryMs = Math.min(this.retryMs * 2, this.options.retryMaxMs);
    this.options.logger.warn(
      `Domain event LISTEN connection lost, reconnecting in ${delay} ms: ${error instanceof Error ? error.message : String(error)}`,
    );
    this.retryTimer = setTimeout(() => void this.connect(), delay);
  }
}
