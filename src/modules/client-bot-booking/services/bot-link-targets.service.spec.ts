import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { place } from '../testing/fixtures.js';
import { BotLinkTargets } from './bot-link-targets.service.js';

describe('BotLinkTargets', () => {
  const links = { urlFor: vi.fn() };
  const locations = { listByBrand: vi.fn() };
  const catalog = { loadForBooking: vi.fn() };
  const places = { find: vi.fn() };
  const performers = { find: vi.fn() };
  const targets = new BotLinkTargets(
    links as never,
    locations as never,
    catalog as never,
    places as never,
    performers as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    links.urlFor.mockResolvedValue('url');
    locations.listByBrand.mockResolvedValue([{ id: 'loc' }]);
    catalog.loadForBooking.mockResolvedValue({ services: [{ id: 'svc' }] });
    places.find.mockResolvedValue(place());
    performers.find.mockResolvedValue({ id: 'olga' });
  });

  it('links to a service and a master of the location', async () => {
    const target = { locationId: 'loc', serviceId: 'svc', staffId: 'olga' };
    await expect(targets.urlFor('brand', target)).resolves.toBe('url');
  });

  it('does not link to a master the bot may not name', async () => {
    performers.find.mockResolvedValue(null);
    await expect(
      targets.urlFor('brand', { locationId: 'loc', staffId: 'olga' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(links.urlFor).not.toHaveBeenCalled();
  });

  it.each([
    { locationId: 'foreign' },
    { locationId: 'loc', serviceId: 'foreign' },
    { serviceId: 'svc' },
  ])('refuses a target that is not of the business: %o', async (target) => {
    await expect(targets.urlFor('brand', target)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
