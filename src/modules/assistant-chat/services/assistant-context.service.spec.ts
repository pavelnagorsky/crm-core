import { AiAccessLevel } from '@prisma/client';
import { AssistantContextService } from './assistant-context.service.js';

const NOW = new Date('2026-12-24T10:00:00Z');
const membership = { brandId: 'b', locationId: 'l1' };

function setup(
  options: {
    access?: object | null;
    blocked?: boolean;
    admin?: boolean;
    brandExists?: boolean;
  } = {},
) {
  const access =
    options.access === undefined
      ? {
          role: options.admin ? 'ADMIN' : 'USER',
          brandMemberships: [],
          locationMemberships: options.admin ? [] : [membership],
          permissions: options.admin ? { GLOBAL: {} } : {},
        }
      : options.access;
  return new AssistantContextService(
    { userAccess: async () => access } as never,
    { findById: async () => ({ firstName: 'Ольга', lastName: null }) } as never,
    {
      findActiveIds: async () =>
        new Set(options.brandExists === false ? [] : ['b']),
    } as never,
    { listByBrand: async () => [{ id: 'l1' }, { id: 'l2' }] } as never,
    { isBrandBlocked: async () => options.blocked ?? false } as never,
  );
}

vi.mock('../../access/utils/has-global-permission.js', () => ({
  hasGlobalPermission: (permissions: object) => 'GLOBAL' in permissions,
}));

describe('AssistantContextService', () => {
  it('acts as the person in their own locations', async () => {
    const { ctx, personName } = await setup().build('u', 'b', NOW);
    expect(personName).toBe('Ольга');
    expect(ctx).toMatchObject({
      user: { sub: 'u' },
      callerId: 'chat:u',
      audiences: ['salon'],
      level: AiAccessLevel.WRITE,
      brandId: 'b',
      locationIds: ['l1'],
      now: NOW,
    });
  });

  it('an administrator of Klendo works in any business, also a closed one', async () => {
    const { ctx } = await setup({ admin: true, blocked: true }).build(
      'u',
      'b',
      NOW,
    );
    expect(ctx.locationIds).toEqual(['l1', 'l2']);
    expect(ctx.audiences).toEqual(['salon', 'platform']);
  });

  it.each([
    ['a person without rights any more', { access: null }, 403],
    ['a closed business', { blocked: true }, 409],
    ['a business that is gone', { admin: true, brandExists: false }, 403],
  ])('refuses %s', async (_, options, status) => {
    await expect(setup(options).build('u', 'b', NOW)).rejects.toMatchObject({
      status,
    });
  });

  it('tells which business is closed: the button need not be of the chosen one', async () => {
    const user = {
      brandMemberships: [],
      locationMemberships: [membership],
      permissions: {},
    } as never;
    await expect(
      setup({ blocked: true }).assertOpenBrand(user, 'b', NOW),
    ).rejects.toMatchObject({
      errorCode: 'TELEGRAM_BRAND_CLOSED',
      payload: { brandId: 'b' },
    });
  });

  it('refuses a business of others', async () => {
    await expect(setup().build('u', 'other', NOW)).rejects.toMatchObject({
      status: 403,
    });
  });
});
