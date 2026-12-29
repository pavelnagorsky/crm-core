import { TroubledPayment } from '../../billing/interfaces/troubled-payment.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import { moneySignals } from './money-signals.js';

const CAME = new Date('2026-12-20T09:00:00Z');
const DECLINED = new Date('2026-12-21T09:00:00Z');
const BUSINESS = { id: 'a' } as PlatformBusinessRow;

it('each money and the last declined refund are cases of their own', () => {
  const troubled = {
    payment: { id: 'p' },
    unresolved: [{ id: 'm', occurredAt: CAME }],
    declinedRefund: { id: 'r', finishedAt: DECLINED, createdAt: CAME },
    lostCharge: { id: 'c', createdAt: CAME },
  } as TroubledPayment;
  expect(moneySignals(BUSINESS, [troubled])).toMatchObject([
    { reason: 'MONEY_UNRESOLVED', marker: 'm', dueAt: CAME, subjectId: 'a' },
    { reason: 'REFUND_DECLINED', marker: 'r', dueAt: DECLINED },
    { reason: 'CHARGE_UNKNOWN', marker: 'c', dueAt: CAME },
  ]);
  expect(
    moneySignals(BUSINESS, [
      { ...troubled, unresolved: [], declinedRefund: null, lostCharge: null },
    ]),
  ).toEqual([]);
});
