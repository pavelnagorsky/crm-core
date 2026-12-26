import { AiRunUsage } from './ai-run-usage.interface.js';

/** What an answer has cost, and whose. */
export interface AiRunCost extends AiRunUsage {
  model: string;
}
