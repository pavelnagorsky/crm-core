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

  it.each([
    ['https://backoffice.bepaid.by/receipts/1', true],
    ['http://backoffice.bepaid.by/receipts/1', false],
    ['https://bepaid.by.example.test/receipts/1', false],
    ['https://notbepaid.by/receipts/1', false],
    ['receipts/1', false],
  ])('the receipt %s is taken: %s', (receipt_url, isTaken) => {
    expect(BepaidMapper.transaction(raw({ receipt_url }))?.receiptUrl).toBe(
      isTaken ? receipt_url : null,
    );
  });

  it('wants the cardholder when the bank does', () => {
    expect(
      BepaidMapper.transaction(
        raw({
          status: 'incomplete',
          three_d_secure_verification: { status: 'incomplete' },
        }),
      )?.outcome,
    ).toBe(OnlineOutcome.ACTION_REQUIRED);
  });

  it('does not call the cardholder because of a link alone', () => {
    expect(
      BepaidMapper.transaction(
        raw({
          status: 'incomplete',
          code: 'P.0001',
          redirect_url: 'https://gateway.bepaid.by/process/u-1',
        }),
      )?.outcome,
    ).toBe(OnlineOutcome.PENDING);
  });

  it.each(['F.0108', 'F.1002', 'E.1018', 'F.1003', 'E.1036'])(
    'does not take the code %s for a refusal',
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
    ['a negative amount', { amount: -5900 }],
    ['an amount in another form', { amount: '5e3' }],
    ['held money', { type: 'authorization' }],
    ['a type of the prototype', { type: 'constructor' }],
    ['no mark of a test', { test: undefined }],
  ])('is nothing with %s', (_, over) => {
    expect(BepaidMapper.transaction(raw(over))).toBeNull();
  });
});
