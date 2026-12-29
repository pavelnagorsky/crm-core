import { TelegramCard, TelegramCardStatus, TelegramLink } from '@prisma/client';
import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';

export const NOW = new Date('2026-12-24T12:00:00.500Z');

export function linkRow(overrides: Partial<TelegramLink> = {}): TelegramLink {
  return {
    id: 'link-1',
    userId: 'user-1',
    telegramUserId: 100n,
    chatId: 100n,
    username: 'olga',
    name: 'Ольга',
    currentBrandId: null,
    currentLocationId: null,
    recentBrandIds: [],
    connectedAt: new Date('2026-12-20T10:00:00Z'),
    lastUsedAt: null,
    screenOpenedAt: null,
    awaitedText: null,
    askedText: null,
    openedCardId: null,
    openedDay: null,
    menuVersion: 0,
    accessHash: null,
    ...overrides,
  };
}

export function cardRow(overrides: Partial<TelegramCard> = {}): TelegramCard {
  return {
    id: 'card-1',
    linkId: 'link-1',
    kind: TelegramCardKind.NOTICE,
    dedupeKey: null,
    brandId: 'brand-1',
    locationId: 'location-1',
    bookingId: 'booking-1',
    sourceId: null,
    payload: {},
    messageId: null,
    sentHash: null,
    silent: false,
    status: TelegramCardStatus.PENDING,
    sendAt: new Date('2026-12-24T11:59:00Z'),
    expiresAt: null,
    createdAt: new Date('2026-12-24T11:59:00Z'),
    ...overrides,
  };
}
