import { LoggerService } from '@nestjs/common';
import { Client } from 'pg';

/** How `DomainEventListener` connects, wakes the relay and retries. */
export interface DomainEventListenerOptions {
  /** A fresh, not yet connected client; one per (re)connection. */
  createClient: () => Client;
  /** Called once per debounce window after NOTIFYs, and once after every (re)connection. */
  onWake: () => void;
  debounceMs: number;
  retryMs: number;
  retryMaxMs: number;
  logger: Pick<LoggerService, 'log' | 'warn'>;
}
