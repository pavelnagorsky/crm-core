import {
  BookingStatus,
  SmsMessageKind,
  StaffNotificationKind,
  StaffNotificationTopic,
} from '@prisma/client';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { STAFF_NOTIFICATION_DEFINITIONS } from '../definitions/staff-notification.definitions.js';
import { defineStaffNotification } from '../definitions/define-staff-notification.js';
import { StockFell } from '../../inventory/events/inventory.events.js';
import { staffLowStockEmail } from '../emails/staff-low-stock.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNotificationSource } from '../interfaces/staff-notification-source.interface.js';
import {
  assertStaffNotificationDefinitions,
  availableTopics,
  brandTopics,
  definitionsForEvent,
  deliverySpec,
  staffNotificationEventTypes,
} from './staff-notification-registry.rules.js';

function event(
  type: string,
  data: unknown,
  role = AuditActorRole.CLIENT,
): DomainEventMessage {
  return {
    id: 'e1',
    type,
    version: 1,
    occurredAt: '2026-12-04T10:00:00.000Z',
    brandId: 'brand',
    locationId: 'loc',
    actor: {
      id: role === AuditActorRole.CLIENT ? undefined : 'maria',
      name: 'x',
      role,
    },
    subject: null,
    data,
  };
}

const names = (message: DomainEventMessage) =>
  definitionsForEvent(message).map((definition) => definition.name);

describe('staff notification registry', () => {
  it('the definitions are consistent', () => {
    expect(() => assertStaffNotificationDefinitions()).not.toThrow();
  });

  it('two definitions making one kind at once are refused', () => {
    expect(() =>
      assertStaffNotificationDefinitions([
        ...STAFF_NOTIFICATION_DEFINITIONS,
        defineStaffNotification({
          name: 'low-stock-again',
          on: [StockFell],
          kind: StaffNotificationKind.LOW_STOCK,
          topic: StaffNotificationTopic.LOW_STOCK,
          source: async (): Promise<StaffNotificationSource | null> => null,
          audience: {},
          data: () => ({ kind: StaffNotificationKind.LOW_STOCK, products: [] }),
          link: ({ locationId }) => ({
            type: StaffNotificationLinkType.INVENTORY_LOW_STOCK,
            locationId,
          }),
          email: staffLowStockEmail,
        }),
      ]),
    ).toThrow(/LOW_STOCK/);
  });

  it('brand notifications with an email are refused: an email names the location', () => {
    expect(() =>
      assertStaffNotificationDefinitions([
        defineStaffNotification({
          name: 'brand',
          scope: 'brand',
          on: [StockFell],
          kind: StaffNotificationKind.LOW_STOCK,
          topic: StaffNotificationTopic.LOW_STOCK,
          source: async (): Promise<StaffNotificationSource | null> => null,
          audience: {},
          data: () => ({ kind: StaffNotificationKind.LOW_STOCK, products: [] }),
          link: ({ locationId }) => ({
            type: StaffNotificationLinkType.INVENTORY_LOW_STOCK,
            locationId,
          }),
          email: staffLowStockEmail,
        }),
      ]),
    ).toThrow(/brand/);
  });

  it('a client booking: a request or a booking by its status; a colleague booking folds', () => {
    expect(
      names(
        event('booking.created', {
          bookingId: 'b1',
          status: BookingStatus.PENDING,
        }),
      ),
    ).toEqual(['client-booking-requested']);
    expect(
      names(
        event('booking.created', {
          bookingId: 'b1',
          status: BookingStatus.CONFIRMED,
        }),
      ),
    ).toEqual(['client-booking-created']);
    expect(
      names(
        event(
          'booking.created',
          { bookingId: 'b1', status: BookingStatus.CONFIRMED },
          AuditActorRole.STAFF,
        ),
      ),
    ).toEqual(['colleague-booking-change']);
  });

  it('a client move, cancel and confirm are at once; staff ones fold', () => {
    for (const [type, name] of [
      ['booking.rescheduled', 'client-booking-rescheduled'],
      ['booking.cancelled', 'client-booking-cancelled'],
      ['booking.confirmed', 'client-booking-confirmed'],
    ]) {
      expect(names(event(type, { bookingId: 'b1' }))).toEqual([name]);
      expect(
        names(event(type, { bookingId: 'b1' }, AuditActorRole.OWNER)),
      ).toEqual(['colleague-booking-change']);
    }
    for (const type of [
      'booking.updated',
      'booking.restored',
      'booking.deleted',
      'booking.status-changed',
    ])
      expect(
        names(event(type, { bookingId: 'b1' }, AuditActorRole.SYSTEM)),
      ).toEqual(['colleague-booking-change']);
  });

  it('completed and paid visits tell nobody', () => {
    expect(
      names(
        event('booking.completed', { bookingId: 'b1' }, AuditActorRole.STAFF),
      ),
    ).toEqual([]);
    expect(
      names(event('booking.paid', { bookingId: 'b1' }, AuditActorRole.STAFF)),
    ).toEqual([]);
    expect(
      staffNotificationEventTypes().map((type) => type.type),
    ).not.toContain('booking.completed');
  });

  it('a test SMS and an SMS without a booking tell nobody', () => {
    expect(
      names(
        event('sms.message-failed', {
          smsMessageId: 's',
          kind: SmsMessageKind.TEST,
          bookingId: 'b1',
        }),
      ),
    ).toEqual([]);
    expect(
      names(
        event('sms.message-failed', {
          smsMessageId: 's',
          kind: SmsMessageKind.REMINDER,
          bookingId: null,
        }),
      ),
    ).toEqual([]);
    expect(
      names(
        event('sms.message-failed', {
          smsMessageId: 's',
          kind: SmsMessageKind.REMINDER,
          bookingId: 'b1',
        }),
      ),
    ).toEqual(['sms-failed']);
  });

  it('a delivered row finds its definition by how it was made and its kind', () => {
    expect(
      deliverySpec(false, StaffNotificationKind.BOOKING_CREATED)?.definition
        .name,
    ).toBe('client-booking-created');
    expect(
      deliverySpec(true, StaffNotificationKind.BOOKING_CREATED)?.definition
        .name,
    ).toBe('colleague-booking-change');
    expect(
      deliverySpec(true, StaffNotificationKind.BOOKING_UNASSIGNED)?.spec.topic,
    ).toBe(StaffNotificationTopic.CANCELLED);
    expect(deliverySpec(true, StaffNotificationKind.LOW_STOCK)).toBeNull();
  });

  it('subscription and team are brand topics', () => {
    expect([...brandTopics()].sort()).toEqual([
      StaffNotificationTopic.SUBSCRIPTION,
      StaffNotificationTopic.TEAM,
    ]);
  });

  it('new events find their definitions', () => {
    expect(
      names(
        event('billing.subscription-notice-due', {}, AuditActorRole.SYSTEM),
      ),
    ).toEqual(['subscription-notice']);
    expect(
      names(
        event('booking.requests-unanswered', {
          day: '2026-12-04',
          requests: [],
        }),
      ),
    ).toEqual([]);
    expect(
      names(
        event('inventory.transfer-receipt-voided', {}, AuditActorRole.STAFF),
      ),
    ).toEqual(['transfer-cancelled']);
  });

  describe('availableTopics', () => {
    const access = (
      overrides: Partial<StaffNotificationAccess>,
    ): StaffNotificationAccess => ({
      bookings: null,
      manageSettings: false,
      inventory: false,
      loyalty: false,
      staffSchedule: false,
      manageTeam: false,
      owner: false,
      master: false,
      locationCount: 1,
      ...overrides,
    });
    const topics = (value: StaffNotificationAccess) =>
      availableTopics(value).map((item) => item.topic);

    it('the owner gets every topic; email only where there is one', () => {
      const owner = access({
        bookings: 'ALL',
        manageSettings: true,
        inventory: true,
        loyalty: true,
        staffSchedule: true,
        manageTeam: true,
        owner: true,
      });
      expect(topics(owner)).toEqual(Object.values(StaffNotificationTopic));
      expect(
        availableTopics(owner)
          .filter((item) => !item.email)
          .map((item) => item.topic),
      ).toEqual([
        StaffNotificationTopic.TRANSFERS,
        StaffNotificationTopic.TEAM,
        StaffNotificationTopic.SUBSCRIPTION,
      ]);
    });

    it('a master with own bookings only: their bookings, requests, schedule', () => {
      expect(topics(access({ bookings: 'OWN' }))).toEqual([
        StaffNotificationTopic.NEW,
        StaffNotificationTopic.REQUESTED,
        StaffNotificationTopic.REQUESTS_UNANSWERED,
        StaffNotificationTopic.CHANGED,
        StaffNotificationTopic.CANCELLED,
        StaffNotificationTopic.CLIENT_CONFIRMED,
        StaffNotificationTopic.REVIEW,
        StaffNotificationTopic.SCHEDULE_ENDING,
      ]);
    });

    it('without booking read: only what their access gives', () => {
      expect(topics(access({ inventory: true }))).toEqual([
        StaffNotificationTopic.LOW_STOCK,
        StaffNotificationTopic.TRANSFERS,
      ]);
      expect(topics(access({ manageSettings: true }))).toEqual([
        StaffNotificationTopic.SMS_SERVICE,
        StaffNotificationTopic.SMS_BALANCE,
      ]);
      expect(topics(access({ loyalty: true }))).toEqual([
        StaffNotificationTopic.CERTIFICATES,
      ]);
    });
  });
});
