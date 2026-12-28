import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BotGuestPage } from './bot-guest-page.service.js';

describe('BotGuestPage', () => {
  const links = { brandPageSlug: vi.fn() };
  const billing = { isOnlineBookingOpen: vi.fn() };
  const locations = { listByBrand: vi.fn() };
  const program = { isEnabled: vi.fn() };
  const abonements = { usableForClient: vi.fn() };
  const loyalty = { findUsableForClient: vi.fn() };
  const page = new BotGuestPage(
    links as never,
    billing as never,
    locations as never,
    program as never,
    abonements as never,
    loyalty as never,
    { get: () => ({ domain: 'https://klendo.by' }) } as never,
  );
  const phone = '+375291234567';
  const guest = (client: object | null = {}) =>
    ({
      phone,
      client: client && { id: 'client', brandId: 'brand', phone, ...client },
    }) as never;

  beforeEach(() => {
    vi.resetAllMocks();
    links.brandPageSlug.mockResolvedValue('lokon');
    billing.isOnlineBookingOpen.mockResolvedValue(true);
    locations.listByBrand.mockResolvedValue([{ id: 'l1' }, { id: 'l2' }]);
    program.isEnabled.mockResolvedValue(true);
    abonements.usableForClient.mockResolvedValue([]);
    loyalty.findUsableForClient.mockResolvedValue([]);
  });

  it('leads to the page of the business', async () => {
    await expect(page.urlFor(guest())).resolves.toBe(
      'https://klendo.by/b/lokon/my',
    );
  });

  it('is not offered to a card found by a link with another phone', async () => {
    await expect(
      page.urlFor(guest({ phone: '+375297654321' })),
    ).resolves.toBeNull();
  });

  it('is not offered to a person without a card', async () => {
    await expect(page.urlFor(guest(null))).resolves.toBeNull();
  });

  it('is not offered without a published page or while the business has not paid', async () => {
    links.brandPageSlug.mockResolvedValueOnce(null);
    await expect(page.urlFor(guest())).resolves.toBeNull();
    billing.isOnlineBookingOpen.mockResolvedValueOnce(false);
    await expect(page.urlFor(guest())).resolves.toBeNull();
  });

  it('without a bonus program needs an abonement or a certificate', async () => {
    program.isEnabled.mockResolvedValue(false);
    await expect(page.urlFor(guest())).resolves.toBeNull();
    loyalty.findUsableForClient.mockResolvedValue([{}]);
    await expect(page.urlFor(guest())).resolves.not.toBeNull();
    expect(loyalty.findUsableForClient).toHaveBeenCalledWith(
      'brand',
      'client',
      ['l1', 'l2'],
    );
  });
});
