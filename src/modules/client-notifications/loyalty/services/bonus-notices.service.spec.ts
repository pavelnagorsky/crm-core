import { describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { LevelChangeReason } from '../../../loyalty-bonuses/enums/level-change-reason.enum.js';
import { BonusNoticesService } from './bonus-notices.service.js';

function setup(locales: Map<string, { timezone: string; currency: string }>) {
  const tx = {};
  const db = { $transaction: vi.fn((run: (t: unknown) => unknown) => run(tx)) };
  const inbox = { claim: vi.fn(async () => true) };
  const ledger = { bonusNoticeAccount: vi.fn(async () => null) };
  const locations = { getLocalesByIds: vi.fn(async () => locales) };
  const config = { get: () => ({ domain: 'https://klendo.test' }) };
  const service = new BonusNoticesService(
    testDb(db),
    ledger as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    locations as never,
    {} as never,
    inbox as never,
    config as never,
  );
  return { service, inbox };
}

function levelUp(locationId: string | null) {
  return {
    id: 'event-1',
    type: 'loyalty.level-changed',
    brandId: 'brand-1',
    locationId,
    data: {
      accountId: 'account-1',
      fromLevelId: null,
      toLevelId: 'level-2',
      reason: LevelChangeReason.PROGRAM,
      notify: true,
    },
  } as never;
}

describe('BonusNoticesService', () => {
  it('leaves the claim free for an event without a location', async () => {
    const { service, inbox } = setup(new Map());
    await service.onLevelChanged(levelUp(null));
    expect(inbox.claim).not.toHaveBeenCalled();
  });

  it('leaves the claim free when the location is no longer active', async () => {
    const { service, inbox } = setup(new Map());
    await service.onLevelChanged(levelUp('location-1'));
    expect(inbox.claim).not.toHaveBeenCalled();
  });

  it('claims an event of an active location', async () => {
    const { service, inbox } = setup(
      new Map([['location-1', { timezone: 'Europe/Minsk', currency: 'BYN' }]]),
    );
    await service.onLevelChanged(levelUp('location-1'));
    expect(inbox.claim).toHaveBeenCalledTimes(1);
  });
});
