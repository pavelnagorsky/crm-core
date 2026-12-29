import {
  BookingStatus,
  CalendarEventRepeatType,
  CalendarEventType,
} from '@prisma/client';
import { PaymentStatus } from '../../payments/enums/payment-status.enum.js';
import { CalendarEventItemDto } from './calendar-event-item.dto.js';
import { CalendarBookingView } from '../interfaces/calendar-booking-view.interface.js';

function booking(
  overrides: Partial<CalendarBookingView> = {},
): CalendarBookingView {
  return {
    id: 'booking-1',
    number: 1042,
    version: 0,
    entityId: 'booking-1',
    status: BookingStatus.CONFIRMED,
    paymentStatus: PaymentStatus.NOT_SPECIFIED,
    staffId: 'staff-1',
    staffName: 'Анна',
    clientName: 'Мария Иванова',
    clientPhone: '+375291112233',
    isNewClient: false,
    smsProblem: false,
    serviceLines: ['Стрижка'],
    partySize: 1,
    hourlyItemId: null,
    hasAbonement: false,
    hasClientComment: false,
    isOnline: false,
    price: '1500.50',
    startAt: new Date('2026-09-22T07:00:00.000Z'),
    endAt: new Date('2026-09-22T08:00:00.000Z'),
    ...overrides,
  };
}

describe('CalendarEventItemDto.booking', () => {
  it('keeps the name empty and puts the service on the second line', () => {
    const item = CalendarEventItemDto.booking(
      booking({ price: '90.00' }),
      'Europe/Moscow',
    );

    expect(item.title).toBeNull();
    expect(item.subtitle).toBe('Стрижка');
    expect(item.price).toBe('90.00');
    expect(item.staffName).toBe('Анна');
    expect(item.clientName).toBe('Мария Иванова');
    expect(item.clientPhone).toBe('+375291112233');
    expect(item.smsProblem).toBe(false);
    expect(item.status).toBe(BookingStatus.CONFIRMED);
    expect(item.isNewClient).toBe(false);
  });

  it('joins two services and counts three or more', () => {
    expect(
      CalendarEventItemDto.booking(
        booking({ serviceLines: ['Стрижка', 'Окрашивание'] }),
        'UTC',
      ).subtitle,
    ).toBe('Стрижка + Окрашивание');
    expect(
      CalendarEventItemDto.booking(
        booking({ serviceLines: ['Стрижка', 'Окрашивание', 'Укладка'] }),
        'UTC',
      ).subtitle,
    ).toBe('3 услуги');
    expect(
      CalendarEventItemDto.booking(
        booking({ serviceLines: ['1', '2', '3', '4', '5'] }),
        'UTC',
      ).subtitle,
    ).toBe('5 услуг');
    expect(
      CalendarEventItemDto.booking(
        booking({
          serviceLines: Array.from({ length: 21 }, (_, index) => `${index}`),
        }),
        'UTC',
      ).subtitle,
    ).toBe('21 услуга');
  });

  it('leaves the subtitle empty when every service title is blank', () => {
    const item = CalendarEventItemDto.booking(
      booking({ serviceLines: [' ', ''] }),
      'Europe/Moscow',
    );

    expect(item.title).toBeNull();
    expect(item.subtitle).toBeNull();
    expect(item.price).toBe('1500.50');
  });
});

describe('CalendarEventItemDto.block', () => {
  it('uses the title, then the reason, and leaves both empty when neither is set', () => {
    const named = CalendarEventItemDto.block(
      {
        id: 'event-1',
        staffId: null,
        title: '  ',
        reason: ' Обед ',
        repeatType: CalendarEventRepeatType.NONE,
        createdByUserId: null,
      },
      '2026-09-22',
      '13:00',
      '14:00',
      null,
    );
    const empty = CalendarEventItemDto.block(
      {
        id: 'event-2',
        staffId: null,
        title: null,
        reason: null,
        repeatType: CalendarEventRepeatType.NONE,
        createdByUserId: null,
      },
      '2026-09-22',
      '13:00',
      '14:00',
      null,
    );

    expect(named).toMatchObject({
      type: CalendarEventType.BLOCK,
      status: null,
      clientName: null,
      clientPhone: null,
      smsProblem: false,
      title: 'Обед',
      subtitle: null,
      price: null,
    });
    expect(empty.title).toBeNull();
  });
});

describe('CalendarEventItemDto.booking contact', () => {
  it('passes an SMS problem of the booking', () => {
    const item = CalendarEventItemDto.booking(
      booking({ smsProblem: true }),
      'Europe/Moscow',
    );

    expect(item.smsProblem).toBe(true);
  });

  it('passes the hourly line that ends the card', () => {
    const item = CalendarEventItemDto.booking(
      booking({ hourlyItemId: 'item-7' }),
      'Europe/Moscow',
    );

    expect(item.hourlyItemId).toBe('item-7');
  });
});

describe('CalendarEventItemDto.integration', () => {
  it('keeps only the external title', () => {
    const item = CalendarEventItemDto.integration(
      {
        id: 'event-1',
        staffId: 'staff-1',
        title: ' Созвон ',
        repeatType: CalendarEventRepeatType.NONE,
      },
      '2026-09-22',
      '13:00',
      '14:00',
      'Анна',
    );

    expect(item).toMatchObject({
      type: CalendarEventType.INTEGRATION,
      status: null,
      clientName: null,
      clientPhone: null,
      isNewClient: false,
      smsProblem: false,
      title: 'Созвон',
      subtitle: null,
      price: null,
      staffName: 'Анна',
    });
  });
});
