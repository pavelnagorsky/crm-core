import { RefundLine } from './refund-line.interface.js';

/** A month of a payment that has begun by the day of the letter. */
export type StartedMonth = Omit<RefundLine, 'months'>;
