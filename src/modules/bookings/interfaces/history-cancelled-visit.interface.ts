import { CancellationInitiator } from '../enums/cancellation-initiator.enum.js';

export interface HistoryCancelledVisit {
  key: string;
  /** Cancelled by the client with their link; otherwise by the salon in the cabinet. */
  online: boolean;
  /** Who decided it, when the salon cancelled. */
  initiator: CancellationInitiator;
  reason: string | null;
}
