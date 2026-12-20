import { GroupParticipantsSubscriber } from './group-participants.subscriber.js';

describe('GroupParticipantsSubscriber', () => {
  it('a changed or cancelled session goes to the sync by its key only', async () => {
    const sync = { syncSession: vi.fn().mockResolvedValue(undefined) };
    const subscriber = new GroupParticipantsSubscriber(
      sync as never,
      { fill: vi.fn() } as never,
    );
    await subscriber.onSessionChanged({ data: { sessionId: 's1' } } as never);
    expect(sync.syncSession).toHaveBeenCalledExactlyOnceWith('s1');
  });

  it('new sessions of a series go to the member fill with the series and the sessions', async () => {
    const members = { fill: vi.fn().mockResolvedValue(undefined) };
    const subscriber = new GroupParticipantsSubscriber(
      { syncSession: vi.fn() } as never,
      members as never,
    );
    await subscriber.onSeriesExtended({
      data: { seriesId: 'sr1', sessionIds: ['s1', 's2'] },
    } as never);
    expect(members.fill).toHaveBeenCalledExactlyOnceWith('sr1', ['s1', 's2']);
  });
});
