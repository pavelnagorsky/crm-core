import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import {
  aiAddon,
  aiMonth,
  aiTerms,
} from '../../billing/testing/ai-addon.fixtures.js';
import { minsk } from '../../billing/testing/payment.fixtures.js';
import { ClientAiStatus } from '../enums/client-ai-status.enum.js';
import { clientAiSource } from './client-ai-source.js';
import { clientAiStatus } from './client-ai-status.js';

const NOW = new Date('2027-01-05T14:00:00+03:00');
const trial = (endsOn: string) =>
  aiAddon({
    trialStartedAt: minsk('2026-12-20'),
    trialEndsAt: minsk(endsOn),
  });
const current = aiMonth('2026-12-10', '2027-01-10', { extra: 20 });
const next = aiMonth('2027-01-10', '2027-02-10', { dialogs: 500 });
const grace = aiMonth('2026-12-03', '2027-01-03');

it.each<
  [
    string,
    Partial<AiAddonTerms>,
    number,
    [string, number] | null,
    ClientAiStatus,
  ]
>([
  ['nothing', {}, 0, null, ClientAiStatus.NEW],
  [
    'a trial',
    { addon: trial('2027-01-12') },
    49,
    ['trial', 50],
    ClientAiStatus.TRIAL,
  ],
  [
    'a trial before the paid months',
    { addon: trial('2027-01-10'), months: [next] },
    0,
    ['trial', 50],
    ClientAiStatus.TRIAL,
  ],
  [
    'a spent trial',
    { addon: trial('2027-01-12') },
    50,
    null,
    ClientAiStatus.ENDED,
  ],
  [
    'a trial that is over',
    { addon: trial('2027-01-05') },
    0,
    null,
    ClientAiStatus.ENDED,
  ],
  [
    'the month that goes on with what was given',
    { months: [current, next] },
    0,
    [current.id, 170],
    ClientAiStatus.PAID,
  ],
  [
    'the rest of the last month in its grace days',
    { months: [grace] },
    0,
    [grace.id, 150],
    ClientAiStatus.GRACE,
  ],
  [
    'grace days are over',
    { months: [aiMonth('2026-12-02', '2027-01-02')] },
    0,
    null,
    ClientAiStatus.ENDED,
  ],
])('%s', (_, overrides, trialUsed, expected, status) => {
  const terms = aiTerms(overrides);
  const source = clientAiSource(terms, trialUsed, NOW);
  expect(source && [source.period, source.limit]).toEqual(expected);
  expect(clientAiStatus(terms, source, NOW)).toBe(status);
});
