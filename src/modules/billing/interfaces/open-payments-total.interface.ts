import { Money } from './money.interface.js';

/** Requests that wait for the money. */
export interface OpenPaymentsTotal extends Money {
  count: number;
}
