import { HistoryStepOutcome } from '../../bookings/interfaces/history-step-outcome.interface.js';

/** What came of one step of a batch; `code` and `details` say why it was refused. */
export interface HistoryStepResult extends HistoryStepOutcome {
  key: string;
  code: string | null;
  details: unknown;
}
