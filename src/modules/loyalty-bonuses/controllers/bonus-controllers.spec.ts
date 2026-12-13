import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { PERMISSIONS_KEY } from '../../auth/guards/permission.guard.js';
import { LoyaltyAnalyticsController } from '../../dashboard/controllers/loyalty-analytics.controller.js';
import { BonusAdjustmentsController } from './bonus-adjustments.controller.js';
import { BonusesController } from './bonuses.controller.js';
import { ClientBonusController } from './client-bonus.controller.js';

const required = (proto: object, handler: string): unknown =>
  Reflect.getMetadata(PERMISSIONS_KEY, (proto as Record<string, object>)[handler]);

describe('bonus endpoint permissions (docs/loyalty-stage2-api.md, sections 8, 10, 12, 13)', () => {
  it.each(['summary', 'accounts', 'export', 'reach'])('the tab %s needs loyalty:read', (handler) => {
    expect(required(BonusesController.prototype, handler)).toEqual([Read(Claim.LOYALTY)]);
  });

  it('a manual grant or deduction needs loyalty.manage:write', () => {
    expect(required(BonusAdjustmentsController.prototype, 'adjust')).toEqual([
      Write(Claim.LOYALTY_MANAGE),
    ]);
  });

  it.each(['get', 'entries'])('the client %s needs client:read', (handler) => {
    expect(required(ClientBonusController.prototype, handler)).toEqual([Read(Claim.CLIENT)]);
  });

  it('the analytics block needs analytics.location:read', () => {
    expect(required(LoyaltyAnalyticsController.prototype, 'bonuses')).toEqual([
      Read(Claim.ANALYTICS_LOCATION),
    ]);
  });
});
