import { ReceivedTotal } from './received-total.interface.js';

export interface ReceivedMonthTotal extends ReceivedTotal {
  /** `yyyy-MM`. */
  month: string;
}
