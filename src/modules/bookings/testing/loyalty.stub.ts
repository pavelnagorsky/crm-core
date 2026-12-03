import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';

/**
 * Loyalty for booking tests: every typed code is a usable certificate stored as its
 * normalized form (upper case, no spaces or hyphens), unless the test overrides a method.
 */
export function loyaltyStub(
  overrides: Partial<
    Record<'assertCodeForBooking' | 'normalizeCode', ReturnType<typeof vi.fn>>
  > = {},
): LoyaltyFacade {
  const normalize = (code: string) => code.toUpperCase().replace(/[\s-]+/g, '');
  return {
    assertCodeForBooking: vi.fn(async (_locationId: string, code: string) =>
      normalize(code),
    ),
    normalizeCode: vi.fn((code: string) => normalize(code)),
    ...overrides,
  } as unknown as LoyaltyFacade;
}
