import { OnlineOutcome } from '../../../online/enums/online-outcome.enum.js';
import { BepaidMapper } from './bepaid.mapper.js';

const raw = (over: object) => ({
  uid: 'u-1',
  type: 'payment',
  status: 'successful',
  amount: 5900,
  currency: 'BYN',
  test: false,
  ...over,
});

describe('BepaidMapper', () => {
  it.each([
    ['successful', OnlineOutcome.SUCCEEDED],
    ['failed', OnlineOutcome.DECLINED],
    ['incomplete', OnlineOutcome.PENDING],
    ['pending', OnlineOutcome.PENDING],
    ['expired', OnlineOutcome.EXPIRED],
    ['deleted', OnlineOutcome.EXPIRED],
    ['error', OnlineOutcome.UNKNOWN],
    ['something new', OnlineOutcome.UNKNOWN],
    [undefined, OnlineOutcome.UNKNOWN],
  ])('reads the status %s', (status, outcome) => {
    expect(BepaidMapper.transaction(raw({ status }))?.outcome).toBe(outcome);
  });

  it('wants the cardholder when the bank does', () => {
    expect(
      BepaidMapper.transaction(
        raw({ status: 'incomplete', redirect_url: 'https://bank.test' }),
      )?.outcome,
    ).toBe(OnlineOutcome.ACTION_REQUIRED);
  });

  it.each(['F.0108', 'F.1002', 'E.1018'])(
    'does not take the duplicate %s for a refusal',
    (code) => {
      expect(
        BepaidMapper.transaction(raw({ status: 'failed', code }))?.outcome,
      ).toBe(OnlineOutcome.UNKNOWN);
    },
  );

  it('never repeats a refusal it does not know', () => {
    expect(BepaidMapper.decline('F.9999')).toMatchObject({ canRetry: false });
    expect(BepaidMapper.decline(null)).toMatchObject({ canRetry: false });
  });

  it.each([
    ['no uid', { uid: null }],
    ['a broken amount', { amount: 59.5 }],
    ['held money', { type: 'authorization' }],
  ])('is nothing with %s', (_, over) => {
    expect(BepaidMapper.transaction(raw(over))).toBeNull();
  });
});
