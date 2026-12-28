import {
  ago,
  businessRow,
  NOW,
  subscriptionOf,
} from '../testing/business-row.js';
import { newcomerJourney, onTheWaySince } from './newcomer-journey.js';

const launched = { activity: { launchedAt: ago(10), everWorked: false } };
const worked = { activity: { launchedAt: ago(10), everWorked: true } };
const paid = subscriptionOf({ moneyPaidUntil: ago(-20) });

describe('newcomerJourney', () => {
  it('counts the steps ever reached and who stopped at each', () => {
    const journey = newcomerJourney(
      [
        businessRow('created'),
        businessRow('set-up', launched),
        businessRow('worked', worked),
        businessRow('expired', { ...worked, subscriptionMark: 'EXPIRED' }),
        businessRow('paid', { ...worked, ...paid, stage: 'QUIET' }),
        businessRow('gone', { ...launched, deletedAt: ago(1) }),
      ],
      { withoutBusiness: 4, young: 2 },
      NOW,
    );
    expect(journey).toEqual({
      reached: {
        REGISTERED: 10,
        CREATED_BUSINESS: 6,
        SET_UP: 5,
        WORKED: 3,
        PAID: 1,
      },
      // The one who paid is not on the way any more.
      onTheWay: 7,
      withoutBusiness: 4,
      notSetUp: ['created'],
      notWorked: ['set-up', 'gone'],
      notPaid: ['worked', 'expired'],
      notPaidOnTrial: 1,
    });
  });

  it('counts a person with several businesses once, by the one that got the furthest', () => {
    const owner = { id: 'person', createdAt: ago(20) };
    const journey = newcomerJourney(
      [
        businessRow('empty', { owner }),
        businessRow('gone', { ...worked, owner, deletedAt: ago(1) }),
        businessRow('live', { ...worked, owner, createdAt: ago(2) }),
      ],
      { withoutBusiness: 0, young: 0 },
      NOW,
    );
    expect(journey.reached.CREATED_BUSINESS).toBe(1);
    expect(journey.notSetUp).toEqual([]);
    expect(journey.notPaid).toEqual(['live']);
  });

  it('does not take off the way who registered long ago and paid', () => {
    const owner = { id: 'old', createdAt: ago(45.1) };
    expect(
      newcomerJourney(
        [businessRow('old', { ...worked, ...paid, owner })],
        { withoutBusiness: 2, young: 2 },
        NOW,
      ).onTheWay,
    ).toBe(2);
    expect(onTheWaySince(NOW)).toEqual(ago(45));
  });
});
