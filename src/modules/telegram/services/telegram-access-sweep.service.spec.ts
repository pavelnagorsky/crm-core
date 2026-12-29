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
    linksWithOpened: vi.fn(async () => [link]),
    refreshOpened: vi.fn(async (_id: string, accessHash: string) => {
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

  it('draws the opened cards again once per change, whatever the order of rows', async () => {
    const { sweep, cards, access, staff } = setup();
    await expect(sweep.run()).resolves.toBe(1);
    access.freshUserAccess.mockResolvedValue(rights(['b', 'a']));
    staff.accessProfilesForUser.mockResolvedValue([{ id: 's2' }, { id: 's1' }]);
    await expect(sweep.run()).resolves.toBe(0);
    access.freshUserAccess.mockResolvedValue(rights(['a']));
    await expect(sweep.run()).resolves.toBe(1);
    staff.accessProfilesForUser.mockResolvedValue([{ id: 's1' }]);
    await expect(sweep.run()).resolves.toBe(1);
    expect(cards.refreshOpened).toHaveBeenCalledTimes(3);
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
    cards.linksWithOpened.mockResolvedValue([linkRow({ id: 'bad' }), link]);
    access.freshUserAccess.mockRejectedValueOnce(new Error('down'));
    await expect(sweep.run()).resolves.toBe(1);
    expect(cards.refreshOpened).toHaveBeenCalledExactlyOnceWith(
      link.id,
      expect.any(String),
    );
    expect(error).toHaveBeenCalledOnce();
  });
});
