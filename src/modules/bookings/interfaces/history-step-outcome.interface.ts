import { HistoryStepStatus } from '../enums/history-step-status.enum.js';

export interface HistoryStepOutcome {
  status: HistoryStepStatus;
  bookingId: string | null;
}
