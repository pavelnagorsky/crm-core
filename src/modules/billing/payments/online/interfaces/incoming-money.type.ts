import { OnlineTransaction } from './online-transaction.interface.js';

/** What decides whether money may buy what its payment is for. */
export type IncomingMoney = Pick<
  OnlineTransaction,
  'amount' | 'currency' | 'isTest'
>;
