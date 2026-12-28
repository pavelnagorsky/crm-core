import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientBotLinks } from '../../client-bot/services/client-bot-links.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { place } from '../testing/fixtures.js';
import { BotPlaces } from './bot-places.service.js';
import { PublicBots } from './public-bots.service.js';

const urlFor = vi.fn();
const open = vi.fn();
const bots = new PublicBots(
  {
    getBookingSettings: () => Promise.resolve({ brandId: 'brand' }),
  } as unknown as LocationService,
  { open } as unknown as BotPlaces,
  { urlFor } as unknown as ClientBotLinks,
);

describe('PublicBots', () => {
  beforeEach(() => {
    urlFor.mockResolvedValue('https://t.me/bot?start=x');
    open.mockResolvedValue([place()]);
  });

  it('shows the bot of an open location', async () => {
    expect(await bots.urlOf('loc')).toBe('https://t.me/bot?start=x');
  });

  it('shows none without a bot or in a location it does not book', async () => {
    expect(await bots.urlOf('other')).toBeNull();
    urlFor.mockResolvedValue(null);
    expect(await bots.urlOf('loc')).toBeNull();
  });
});
