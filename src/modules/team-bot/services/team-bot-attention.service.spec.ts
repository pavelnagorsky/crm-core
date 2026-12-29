import { Claim } from '../../access/enums/claim.enum.js';
import { TeamBotAttentionKind } from '../enums/team-bot-attention-kind.enum.js';
import { personWith } from '../testing/team-bot-person.js';
import { TeamBotAttentionService } from './team-bot-attention.service.js';

const NOW = new Date('2026-12-04T09:41:00Z');

function setup() {
  const requests = {
    count: vi.fn(async () => new Map([['loc-1', 2]])),
    send: vi.fn(async () => 2),
  };
  const questions = {
    count: vi.fn(
      async (ids: string[]) => new Map(ids.length ? [['loc-2', 1]] : []),
    ),
    send: vi.fn(async () => 1),
  };
  const service = new TeamBotAttentionService(
    {
      listByBrand: async () =>
        ['loc-1', 'loc-2', 'other'].map((id) => ({ id })),
      findById: async () => ({ brandId: 'brand' }),
    } as never,
    requests as never,
    questions as never,
    { assertOpen: async () => {}, linkId: async () => 'link' } as never,
  );
  return { service, requests, questions };
}

describe('TeamBotAttentionService', () => {
  it('counts by locations where something waits', async () => {
    const { service, questions } = setup();
    await expect(
      service.read('brand', personWith(Claim.BOOKING), NOW),
    ).resolves.toEqual([
      { locationId: 'loc-1', requests: 2, questions: 0 },
      { locationId: 'loc-2', requests: 0, questions: 1 },
    ]);
    expect(questions.count).toHaveBeenCalledWith(['loc-1', 'loc-2'], 'olga');
  });

  it('a master has their own requests and no questions', async () => {
    const { service } = setup();
    const master = personWith(Claim.BOOKING_OWN);
    await expect(service.read('brand', master, NOW)).resolves.toEqual([
      { locationId: 'loc-1', requests: 2, questions: 0 },
    ]);
    await expect(
      service.send('loc-1', TeamBotAttentionKind.QUESTIONS, master, NOW),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('sends what was counted', async () => {
    const { service, requests, questions } = setup();
    const person = personWith(Claim.BOOKING);
    await expect(
      service.send('loc-1', TeamBotAttentionKind.REQUESTS, person, NOW),
    ).resolves.toBe(2);
    expect(requests.send).toHaveBeenCalledWith('loc-1', null, person, NOW);
    await expect(
      service.send('loc-1', TeamBotAttentionKind.QUESTIONS, person, NOW),
    ).resolves.toBe(1);
    expect(questions.send).toHaveBeenCalledWith(
      { brandId: 'brand', locationId: 'loc-1' },
      { userId: 'olga', linkId: 'link' },
      NOW,
    );
  });
});
