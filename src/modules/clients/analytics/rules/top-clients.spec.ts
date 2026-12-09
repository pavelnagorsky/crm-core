import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { topClients } from './top-clients.js';

const money = (v: string) => MoneyUtils.decimal(v);
const visit = (clientId: string, visits: number, revenue: string) => ({
  clientId,
  firstName: clientId,
  lastName: '',
  visits,
  revenue: money(revenue),
  lastVisitAt: new Date(Date.UTC(2026, 11, 1)),
});

describe('topClients', () => {
  it('adds product purchases to the visits and sorts by the total', () => {
    const top = topClients(
      [visit('a', 3, '90'), visit('b', 1, '60')],
      [{ clientId: 'b', revenue: money('50') }],
      5,
    );
    expect(top.map((c) => [c.clientId, c.amount.toFixed(2)])).toEqual([
      ['b', '110.00'],
      ['a', '90.00'],
    ]);
  });

  it('breaks a tie by visits and cuts to the limit', () => {
    const top = topClients(
      [visit('a', 1, '50'), visit('b', 4, '50'), visit('c', 2, '10')],
      [],
      2,
    );
    expect(top.map((c) => c.clientId)).toEqual(['b', 'a']);
  });

  it('leaves out a client who only bought products', () => {
    expect(topClients([], [{ clientId: 'x', revenue: money('20') }], 5)).toEqual([]);
  });
});
