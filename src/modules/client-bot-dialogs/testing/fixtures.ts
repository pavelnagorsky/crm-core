import { lineText } from '../../client-bot/rules/client-screen.js';
import { ClientScreen } from '../../client-bot/interfaces/client-screen.interface.js';
import { NOW, place, step } from '../../client-bot-booking/testing/fixtures.js';
import { DialogContext } from '../interfaces/dialog-context.interface.js';
import { SalonFacts } from '../interfaces/salon-facts.interface.js';
import { SalonService } from '../interfaces/salon-service.interface.js';

export { NOW, place, step };

export function service(over: Partial<SalonService> = {}): SalonService {
  return {
    ref: 's1a2b',
    id: 'manicure',
    isBundle: false,
    isGroup: false,
    title: 'Маникюр',
    category: 'Ногти',
    description: null,
    price: '45\u00a0BYN',
    minutes: 60,
    hourly: null,
    ...over,
  };
}

export function facts(over: Partial<SalonFacts> = {}): SalonFacts {
  return {
    salon: 'STUDIO 12',
    place: place(),
    others: [],
    services: [
      service(),
      service({
        ref: 's2c3d',
        id: 'pedicure',
        title: 'Педикюр',
        price: 'от 60 BYN до 80 BYN',
      }),
      service({
        ref: 's3e4f',
        id: 'hall',
        title: 'Аренда зала',
        minutes: null,
        hourly: { min: 60, max: 180, step: 30 },
      }),
      service({
        ref: 's4a5b',
        id: 'yoga',
        title: 'Йога',
        isGroup: true,
      }),
    ],
    masters: [
      {
        ref: 'm1a2b',
        id: 'olga',
        name: 'Ольга',
        role: 'мастер',
        about: null,
        serviceIds: new Set(['manicure']),
      },
    ],
    promotions: [],
    days: [
      { day: '2026-12-30', hours: '09:00-21:00' },
      { day: '2026-12-31', hours: null },
    ],
    hasHours: true,
    today: '2026-12-30',
    lastDay: '2027-01-28',
    changeRule: 'Перенести или отменить запись можно до её начала.',
    about: 'Кофе бесплатно, парковка во дворе.',
    ...over,
  };
}

export function context(over: Partial<DialogContext> = {}): DialogContext {
  return {
    step: step({ dialogId: 'dialog' }),
    guest: {
      phone: '375291234567',
      client: null,
      isLinked: false,
      isBanned: false,
      visits: { brandId: 'brand', clientId: null },
    } as unknown as DialogContext['guest'],
    facts: facts(),
    bookings: [],
    isPhoneAsked: false,
    asksInWords: false,
    isForPerson: false,
    isForSeveral: false,
    hasLookedUp: false,
    ...over,
  };
}

export const linesOf = ({ screen }: { screen: ClientScreen }) =>
  screen.lines.map(lineText).join('\n');
