import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TelegramChatAccess } from './telegram-chat-access.service.js';

const token = { sub: 'olga' } as TokenPayloadDto;
const NOW = new Date('2026-12-04T09:41:00Z');

function setup({ blocked = false, connected = true } = {}) {
  const links = new Map(
    connected ? [['olga', { linkId: 'link', userId: 'olga' }]] : [],
  );
  return new TelegramChatAccess(
    { liveLinks: async () => links } as never,
    { isBrandBlocked: async () => blocked } as never,
  );
}

describe('TelegramChatAccess', () => {
  it('gives the chat of the person', async () => {
    await expect(setup().linkId(token, 'brand', NOW)).resolves.toBe('link');
  });

  it('409 for a closed business, but not for an administrator of Klendo', async () => {
    const access = setup({ blocked: true });
    await expect(access.linkId(token, 'brand', NOW)).rejects.toMatchObject({
      status: 409,
      errorCode: 'TELEGRAM_BRAND_CLOSED',
      payload: expect.objectContaining({ brandId: 'brand' }),
    });
    const admin: TokenPayloadDto = { ...token, permissions: { '*': ['*'] } };
    await expect(access.linkId(admin, 'brand', NOW)).resolves.toBe('link');
  });

  it('404 without a connected Telegram', async () => {
    await expect(
      setup({ connected: false }).linkId(token, 'brand', NOW),
    ).rejects.toMatchObject({
      status: 404,
      errorCode: 'TELEGRAM_NOT_CONNECTED',
    });
  });
});
