import { beforeEach, describe, expect, it, vi } from 'vitest';
import { place } from '../testing/fixtures.js';
import { BotPerformers } from './bot-performers.service.js';

describe('BotPerformers', () => {
  const staff = { listOnlineWithServices: vi.fn() };
  const performers = new BotPerformers(staff as never);
  const olga = {
    id: 'olga',
    kind: 'PERSON',
  };
  const table = {
    id: 'table',
    kind: 'RESOURCE',
  };

  beforeEach(() =>
    staff.listOnlineWithServices.mockResolvedValue([olga, table]),
  );

  it('names only those the booking page shows', async () => {
    await expect(performers.find(place(), 'olga')).resolves.toBe(olga);
    await expect(performers.find(place(), 'table')).resolves.toBeNull();
    const resources = place({ showStaff: false, showResources: true });
    await expect(performers.find(resources, 'olga')).resolves.toBeNull();
    await expect(performers.find(resources, 'table')).resolves.toBe(table);
  });
});
