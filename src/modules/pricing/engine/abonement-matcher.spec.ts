import { AbonementMatcher } from './abonement-matcher.js';
import { AbonementChoiceMode } from './enums/abonement-choice-mode.enum.js';
import { AbonementLineRequest } from './interfaces/abonement-line-request.interface.js';
import { PricingAbonementEntry } from './interfaces/pricing-abonement-entry.interface.js';

const entry: PricingAbonementEntry = {
  accountId: 'account-1',
  name: 'Стрижки ×10',
  issuedAtMs: Date.UTC(2026, 9, 1),
  validUntil: '2027-01-31',
  lastDay: '2027-01-31',
  freezes: [],
  levelIds: [],
  counters: [
    {
      counterId: 'counter-1',
      title: 'Стрижка',
      total: 10,
      balance: 10,
      reserved: 0,
      visitPrice: 4500,
      serviceIds: ['cut', 'pool'],
    },
  ],
};

const line = (over: Partial<AbonementLineRequest>): AbonementLineRequest => ({
  serviceId: 'cut',
  levelId: null,
  date: '2026-12-10',
  choice: undefined,
  hasCustomPrice: false,
  clientShare: true,
  hourly: false,
  ...over,
});

describe('AbonementMatcher', () => {
  it('pays an ordinary line by the abonement', () => {
    const match = new AbonementMatcher([entry], new Map()).match(line({}));
    expect(match.abonement?.accountId).toBe('account-1');
  });

  it('skips an hourly line: no abonement and no options', () => {
    const match = new AbonementMatcher([entry], new Map()).match(
      line({ serviceId: 'pool', hourly: true }),
    );
    expect(match.abonement).toBeNull();
    expect(match.options).toEqual([]);
    expect(match.rejected).toBeNull();
    expect(match.choice).toBe(AbonementChoiceMode.AUTO);
  });

  it('does not take a visit of the counter for an hourly line', () => {
    const matcher = new AbonementMatcher([entry], new Map());
    matcher.match(line({ serviceId: 'pool', hourly: true }));
    const match = matcher.match(line({}));
    expect(match.abonement?.remaining).toBe(9);
  });
});
