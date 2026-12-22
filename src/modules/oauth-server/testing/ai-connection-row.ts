import { AiAccessLevel, AiConnectionKind } from '@prisma/client';

/** A stored connection row for the fake database: a working read connection to brand-1 unless overridden. */
export function aiConnectionRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'connection-1',
    userId: 'user-1',
    kind: AiConnectionKind.BRAND,
    brandId: 'brand-1',
    level: AiAccessLevel.READ,
    clientId: 'https://chatgpt.com/client.json',
    clientName: 'ChatGPT',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
    ...overrides,
  };
}
