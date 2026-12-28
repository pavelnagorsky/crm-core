import { ClientAiStatus } from '../enums/client-ai-status.enum.js';
import { ClientAiSource } from './client-ai-source.interface.js';

interface Counter {
  used: number;
  limit: number;
}

/** What a business has used of the AI for clients. */
export interface ClientAiUsage {
  status: ClientAiStatus;
  /** What is counted now; null: nothing is left to count in. */
  current:
    | (ClientAiSource & {
        used: number;
        /** People without a phone: a part of the day and of the period. */
        guests: { day: Counter; period: Counter };
      })
    | null;
}
