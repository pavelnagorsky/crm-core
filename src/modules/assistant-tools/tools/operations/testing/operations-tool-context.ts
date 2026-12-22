import {
  AiAccessLevel,
  AiConnectionKind,
  BusinessRole,
  Location,
} from '@prisma/client';
import { tokenPayload } from '../../../../auth/testing/factories/token-payload.factory.js';
import { ToolRunContext } from '../../../interfaces/tool-run-context.interface.js';

export const LOCATION_ID = '00000000-0000-4000-8000-000000000001';
export const BRAND_ID = 'brand-1';

/** Tuesday 22 December 2026, 15:00 in Minsk. */
export const NOW = new Date('2026-12-22T12:00:00Z');

export const LOCATION = {
  id: LOCATION_ID,
  brandId: BRAND_ID,
  name: 'Локон',
  city: 'Минск',
  addressLine: 'ул. Ленина, 1',
  timezone: 'Europe/Minsk',
  currency: 'BYN',
} as Location;

/** The cabinet domain every answer links to. */
export const configStub = {
  get: () => ({ domain: 'https://klendo.by' }),
} as never;

/** A call in the only location of a connection, by a person with the role there. */
export function runContext(
  role: BusinessRole = BusinessRole.OWNER,
  overrides: Partial<ToolRunContext> = {},
): ToolRunContext {
  return {
    user: tokenPayload(role, LOCATION_ID, BRAND_ID),
    connectionId: 'conn-1',
    kind: AiConnectionKind.BRAND,
    level: AiAccessLevel.READ,
    clientName: 'Claude',
    brandId: BRAND_ID,
    locationIds: [LOCATION_ID],
    now: NOW,
    location: LOCATION,
    ...overrides,
  };
}
