import { EmailHealth } from './email-health.interface.js';

export interface EmailHealthSnapshot {
  health: EmailHealth;
  sent: number;
  failed: number;
  /** Of any time. */
  lastSentAt: Date | null;
}
