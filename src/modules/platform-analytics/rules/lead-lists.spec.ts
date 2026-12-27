import { PlatformFeature } from '@prisma/client';
import { ago, businessRow, subscriptionOf } from '../testing/business-row.js';
import { leadLists } from './lead-lists.js';

const monthly = (over: object = {}) =>
  subscriptionOf({ isPaying: true, billingPeriod: 'MONTH', ...over });
const lists = (
  rows: Parameters<typeof leadLists>[0],
  used: [PlatformFeature, string[]][] = [],
  payments: [string, number][] = [],
) => leadLists(rows, new Map(used), new Map(payments));

describe('leadLists', () => {
  it('finds who works and does not pay, the end of access first', () => {
    const rows = [
      businessRow('later', subscriptionOf()),
      businessRow('sooner', subscriptionOf({ accessEndsAt: ago(-2) })),
      businessRow('pays', monthly()),
      businessRow('quiet', { ...subscriptionOf(), stage: 'QUIET' }),
    ];
    expect(lists(rows).WORKING_NOT_PAYING).toEqual(['sooner', 'later']);
  });

  it('finds who outgrew the plan', () => {
    const rows = [
      businessRow('over', subscriptionOf({ overLimit: true })),
      businessRow('fits', subscriptionOf()),
      businessRow('none'),
    ];
    expect(lists(rows).OVER_LIMIT).toEqual(['over']);
  });

  it('finds who works without the online booking and a team without SMS', () => {
    const rows = [
      businessRow('small', { staff: { people: 2 } }),
      businessRow('team', { staff: { people: 3 } }),
      businessRow('texts', { staff: { people: 9 } }),
      businessRow('quiet', { staff: { people: 9 }, stage: 'QUIET' }),
    ];
    const found = lists(rows, [
      ['ONLINE_BOOKING', ['team', 'quiet']],
      ['SMS', ['texts']],
    ]);
    expect(found.NO_ONLINE_BOOKING).toEqual(['small', 'texts']);
    expect(found.TEAM_WITHOUT_SMS).toEqual(['team']);
  });

  it('finds who has paid by the month for more than 6 months', () => {
    const rows = [
      businessRow('six', monthly()),
      businessRow('seven', monthly()),
      businessRow('year', monthly({ billingPeriod: 'YEAR' })),
      businessRow('left', monthly({ isPaying: false })),
    ];
    expect(
      lists(
        rows,
        [],
        [
          ['six', 6],
          ['seven', 7],
          ['year', 7],
          ['left', 7],
        ],
      ).MONTHLY_FOR_LONG,
    ).toEqual(['seven']);
  });

  it('puts the most active first', () => {
    const active = (bookings30: number) => ({ activity: { bookings30 } });
    const rows = [
      businessRow('b'),
      businessRow('a'),
      businessRow('busy', active(9)),
    ];
    expect(lists(rows).NO_ONLINE_BOOKING).toEqual(['busy', 'a', 'b']);
  });
});
