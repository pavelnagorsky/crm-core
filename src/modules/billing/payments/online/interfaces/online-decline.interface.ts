import { OnlineDeclineReason } from '../enums/online-decline-reason.enum.js';

export interface OnlineDecline {
  reason: OnlineDeclineReason;
  /** The same card may be charged again later. */
  canRetry: boolean;
  /** Of the provider, for support only: people never see it. */
  code: string | null;
}
