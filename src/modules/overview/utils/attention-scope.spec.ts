import { BusinessRole } from '@prisma/client';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { attentionScope } from './attention-scope.js';

describe('attentionScope', () => {
  it('opens the location sections to a location owner; billing needs the brand', () => {
    const scope = attentionScope(
      tokenPayload(BusinessRole.OWNER, 'loc-1', 'brand-1'),
      'loc-1',
      'brand-1',
    );
    expect(scope).toEqual({
      booking: true,
      groupSession: true,
      locationSettings: true,
      review: true,
      inventory: true,
      staff: true,
      loyalty: true,
      billing: false,
    });
  });

  it('keeps the brand sections and settings from a master', () => {
    const scope = attentionScope(
      tokenPayload(BusinessRole.STAFF, 'loc-1', 'brand-1'),
      'loc-1',
      'brand-1',
    );
    expect(scope).toMatchObject({
      booking: false,
      locationSettings: false,
      staff: false,
      billing: false,
    });
  });

  it('opens nothing in another location', () => {
    const scope = attentionScope(
      tokenPayload(BusinessRole.OWNER, 'loc-1', 'brand-1'),
      'loc-2',
      'brand-2',
    );
    expect(Object.values(scope).some(Boolean)).toBe(false);
  });
});
