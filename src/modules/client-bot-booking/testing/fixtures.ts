import { StaffKind } from '@prisma/client';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import {
  PERSON_TERM_FORMS,
  RESOURCE_TERM_FORMS,
} from '../../location/terms/constants/term-forms.constants.js';
import { BotPlace } from '../interfaces/bot-place.interface.js';
import { DraftStep } from '../interfaces/draft-step.interface.js';
import { VisitCard } from '../interfaces/visit-card.interface.js';
import { VisitRequest } from '../interfaces/visit-request.interface.js';

export const NOW = new Date('2026-12-30T09:00:00Z');

export function place(over: Partial<BotPlace> = {}): BotPlace {
  return {
    id: 'loc',
    brandId: 'brand',
    name: 'Центр',
    city: 'Минск',
    address: 'ул. Немига, 5',
    phone: '+375 17 200-00-00',
    timezone: 'Europe/Minsk',
    currency: 'BYN',
    terms: {
      person: PERSON_TERM_FORMS.MASTER,
      resource: RESOURCE_TERM_FORMS.TABLE,
    },
    mapUrl: null,
    pageUrl: 'https://klendo.by/b/lokon',
    showStaff: true,
    showResources: false,
    ...over,
  };
}

export function visit(over: Partial<VisitRequest> = {}): VisitRequest {
  return {
    serviceIds: ['svc'],
    bundleId: null,
    durations: [],
    staffId: null,
    preferredStaffIds: ['olga'],
    sessionId: null,
    startAt: '2027-01-02T18:30:00',
    promoCode: null,
    certificateCode: null,
    withoutAbonement: false,
    forWhom: null,
    firstName: null,
    source: null,
    ...over,
  };
}

/** 2 January, 18:30 in Minsk. */
export function booking(
  over: Partial<BookingWithItems> = {},
): BookingWithItems {
  const startAt = over.startAt ?? new Date('2027-01-02T15:30:00Z');
  return {
    id: 'booking',
    locationId: 'loc',
    status: 'CONFIRMED',
    startAt,
    version: 3,
    groupSessionId: null,
    partySize: 1,
    items: [
      {
        startAt,
        serviceTitle: 'Маникюр',
        serviceDuration: 90,
        stage: 1,
        people: 1,
        staffName: 'Ольга',
        staffKind: StaffKind.PERSON,
        customPrice: null,
        chargedPrice: MoneyUtils.decimal(45),
        service: { durationMode: 'FIXED' },
      },
    ],
    ...over,
  } as unknown as BookingWithItems;
}

export function step(over: Partial<DraftStep> = {}): DraftStep {
  return {
    chat: {
      id: 'chat',
      botId: 'bot',
      name: 'Анна',
      telegramUserId: 7n,
      namesDraftId: null,
      locationId: null,
      bot: { id: 'bot', brandId: 'brand', status: 'ACTIVE', stoppedAt: null },
    } as unknown as ClientBotChatWithBot,
    isTest: false,
    now: NOW,
    ...over,
  };
}

export function card(over: Partial<VisitCard> = {}): VisitCard {
  const { timezone, terms, currency } = place();
  return {
    draftId: 'draft',
    startAt: booking().startAt,
    endAt: new Date('2027-01-02T17:00:00Z'),
    timezone,
    terms,
    items: [],
    address: null,
    total: '45.00',
    listTotal: null,
    currency,
    promoCode: null,
    refusedPromoCode: null,
    withCertificate: false,
    abonement: null,
    canSkipAbonement: true,
    name: 'Анна',
    phone: '375291234567',
    forWhom: null,
    isNew: true,
    oldTotal: null,
    ...over,
  };
}
