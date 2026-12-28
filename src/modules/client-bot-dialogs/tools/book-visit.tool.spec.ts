import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { VisitBooking } from '../../client-bot-booking/services/visit-booking.service.js';
import { context, facts } from '../testing/fixtures.js';
import { BookVisitTool } from './book-visit.tool.js';
import { ANSWER_IN_WORDS } from './tool-words.js';

const booking = { prepare: vi.fn(), offerTimes: vi.fn() };
const tool = new BookVisitTool(
  booking as unknown as VisitBooking,
  {
    sourceOf: () => Promise.resolve('INSTAGRAM'),
  } as unknown as ClientBotMessages,
);

async function run(input: object, asksInWords = false) {
  const result = await tool.run(
    tool.input.parse({ services: ['s1a2b'], ...input }),
    context({ asksInWords }),
  );
  if ('ending' in result) {
    await result.ending.act();
    return null;
  }
  return 'forModel' in result ? result.forModel : result.text;
}

describe('BookVisitTool', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows free times without a day', async () => {
    expect(await run({ master: 'm1a2b' })).toBeNull();
    expect(booking.offerTimes).toHaveBeenCalledWith(
      expect.anything(),
      facts().place,
      expect.objectContaining({
        serviceIds: ['manicure'],
        staffId: 'olga',
        startAt: null,
        source: 'INSTAGRAM',
      }),
      expect.anything(),
    );
  });

  it('leaves a question about a price to the words', async () => {
    expect(await run({}, true)).toBe(ANSWER_IN_WORDS);
    expect(booking.offerTimes).not.toHaveBeenCalled();
  });

  it('shows the card for an exact time, and only shows', async () => {
    await run({ day: '2026-12-30', time: '15:00' });
    expect(booking.prepare).toHaveBeenCalledWith(
      expect.anything(),
      'loc',
      expect.objectContaining({ startAt: '2026-12-30T15:00:00' }),
    );
  });

  it('shows the schedule of a class even with a time', async () => {
    await run({ services: ['s4a5b'], day: '2026-12-30', time: '15:00' });
    expect(booking.prepare).not.toHaveBeenCalled();
    expect(booking.offerTimes).toHaveBeenCalled();
  });

  it.each([
    [{ services: ['s9999'] }, 'ref услуги'],
    [{ master: 'm9999' }, 'ref мастера'],
    [{ services: ['s2c3d'], master: 'm1a2b' }, 'не делает'],
    [{ services: ['s1a2b', 's1a2b'] }, 'дважды'],
    [{ services: ['s1a2b', 's4a5b'] }, 'отдельно'],
    [{ services: ['s3e4f'] }, 'Уточните'],
    [{ services: ['s3e4f'], minutes: 100 }, 'Уточните'],
    [{ day: '2027-05-01' }, ''],
  ])('explains to the model: %j', async (input, words) => {
    const said = await run(input);
    expect(said).not.toBeNull();
    expect(said).toContain(words);
    expect(booking.offerTimes).not.toHaveBeenCalled();
    expect(booking.prepare).not.toHaveBeenCalled();
  });

  it('takes the length of an hourly service', async () => {
    await run({ services: ['s3e4f'], minutes: 90 });
    expect(booking.offerTimes.mock.lastCall![2]).toMatchObject({
      durations: [{ serviceId: 'hall', minutes: 90 }],
    });
  });
});
