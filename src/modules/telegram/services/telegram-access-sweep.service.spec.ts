import { Logger } from '@nestjs/common';
import { linkRow } from '../testing/telegram-rows.js';
import { TelegramAccessSweep } from './telegram-access-sweep.service.js';

const rights = (
  permissions: string[],
  sessionsRevokedAt: number | null = null,
) => ({
  sessionsRevokedAt,
  brands: [{ id: 'brand-1', permissions }],
});

function setup() {
  const link = linkRow();
  const cards = {
    linksWithClients: vi.fn(async () => [link]),
    refreshClients: vi.fn(async (_id: string, accessHash: string) => {
      link.accessHash = accessHash;
    }),
  };
  const access = { freshUserAccess: vi.fn(async () => rights(['a', 'b'])) };
  const staff = {
    accessProfilesForUser: vi.fn(async () => [{ id: 's1' }, { id: 's2' }]),
  };
  const sweep = new TelegramAccessSweep(
    cards as never,
    access as never,
    staff as never,
  );
  return { sweep, cards, access, staff, link };
}

describe('TelegramAccessSweep', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws the cards with clients again once per change, whatever the order of rows', async () => {
    const { sweep, cards, access, staff } = setup();
    await expect(sweep.run()).resolves.toBe(1);
    access.freshUserAccess.mockResolvedValue(rights(['b', 'a']));
    staff.accessProfilesForUser.mockResolvedValue([{ id: 's2' }, { id: 's1' }]);
    await expect(sweep.run()).resolves.toBe(0);
    access.freshUserAccess.mockResolvedValue(rights(['a']));
    await expect(sweep.run()).resolves.toBe(1);
    staff.accessProfilesForUser.mockResolvedValue([{ id: 's1' }]);
    await expect(sweep.run()).resolves.toBe(1);
    expect(cards.refreshClients).toHaveBeenCalledTimes(3);
  });

  it('a person who is gone and a link ended by a password reset count as a change', async () => {
    const { sweep, access, link } = setup();
    await sweep.run();
    access.freshUserAccess.mockResolvedValue(
      rights(['a', 'b'], link.connectedAt.getTime() + 60_000),
    );
    await expect(sweep.run()).resolves.toBe(1);
    access.freshUserAccess.mockResolvedValue(null as never);
    await expect(sweep.run()).resolves.toBe(1);
  });

  it('one failure does not stop the others', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { sweep, cards, access, link } = setup();
    cards.linksWithClients.mockResolvedValue([linkRow({ id: 'bad' }), link]);
    access.freshUserAccess.mockRejectedValueOnce(new Error('down'));
    await expect(sweep.run()).resolves.toBe(1);
    expect(cards.refreshClients).toHaveBeenCalledExactlyOnceWith(
      link.id,
      expect.any(String),
    );
    expect(error).toHaveBeenCalledOnce();
  });
});
